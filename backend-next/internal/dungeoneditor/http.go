package dungeoneditor

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// AuthFunc authenticates an admin console request (including session, CSRF, and platform.admin permission).
// On failure, it writes the error response itself and returns ("", false).
type AuthFunc func(w http.ResponseWriter, r *http.Request) (actorID string, ok bool)

func (r *Runtime) Register(mux *http.ServeMux, requireAdmin AuthFunc) {
	if r == nil {
		return
	}
	admin := func(next func(w http.ResponseWriter, req *http.Request, actor string)) http.HandlerFunc {
		return func(w http.ResponseWriter, req *http.Request) {
			w.Header().Set("Cache-Control", "no-store")
			actor, ok := requireAdmin(w, req)
			if !ok {
				return
			}
			next(w, req, actor)
		}
	}

	// Authority node event WebSocket (authenticated via dedicated AuthorityToken + X-Deuterium-Node, never browser cookies)
	mux.HandleFunc("GET /api/pve/editor/v1/events", r.handleAuthorityEvents)

	// Admin console dungeon editor endpoints (all require platform.admin + CSRF on mutations)
	const root = "/api/v1/admin/dungeon-editor"
	mux.HandleFunc("GET "+root+"/connection", admin(r.handleConnection))
	mux.HandleFunc("GET "+root+"/prefabs", admin(r.handleCatalog("prefabs")))
	mux.HandleFunc("GET "+root+"/entities", admin(r.handleCatalog("entities")))
	mux.HandleFunc("GET "+root+"/entities/status", admin(r.handleCatalog("entities/status")))
	mux.HandleFunc("GET "+root+"/entities/lookup", admin(r.handleCatalog("entities/lookup")))
	mux.HandleFunc("GET "+root+"/entities/names", admin(r.handleCatalog("entities/names")))
	mux.HandleFunc("GET "+root+"/item-catalog", admin(r.handleCatalog("item-catalog")))
	mux.HandleFunc("GET "+root+"/item-compatible-guns", admin(r.handleCatalog("item-compatible-guns")))
	mux.HandleFunc("POST "+root+"/item-previews", admin(r.handleCatalog("item-previews")))
	mux.HandleFunc("POST "+root+"/images", admin(r.handleUploadImage))
	mux.HandleFunc("GET "+root+"/images/{hash}", admin(r.handleImage))

	const base = root + "/dungeons"
	mux.HandleFunc("GET "+base, admin(r.handleList))
	mux.HandleFunc("POST "+base+"/import", admin(r.handleImport))
	mux.HandleFunc("GET "+base+"/{id}", admin(r.withDungeon(r.handleDraft)))
	mux.HandleFunc("PUT "+base+"/{id}", admin(r.withDungeon(r.handleSaveDraft)))
	mux.HandleFunc("POST "+base+"/{id}/reviews", admin(r.withDungeon(r.handleStartReview)))
	mux.HandleFunc("GET "+base+"/{id}/reviews/{token}", admin(r.withDungeon(r.handleReviewStatus)))
	mux.HandleFunc("POST "+base+"/{id}/publish", admin(r.withDungeon(r.handlePublish)))
	mux.HandleFunc("GET "+base+"/{id}/revisions", admin(r.withDungeon(r.handleRevisions)))
	mux.HandleFunc("GET "+base+"/{id}/revisions/{revision}", admin(r.withDungeon(r.handleRevision)))
	mux.HandleFunc("GET "+base+"/{id}/applications", admin(r.withDungeon(r.handleApplications)))
	mux.HandleFunc("GET "+base+"/{id}/scene", admin(r.withDungeon(r.handleScene)))
	mux.HandleFunc("GET "+base+"/{id}/assets", admin(r.withDungeon(r.handleSceneAsset(false))))
	mux.HandleFunc("GET "+base+"/{id}/assets/atlas", admin(r.withDungeon(r.handleSceneAsset(true))))
	mux.HandleFunc("GET "+base+"/{id}/loot", admin(r.withDungeon(r.handleLoot)))
	mux.HandleFunc("PUT "+base+"/{id}/loot", admin(r.withDungeon(r.handleLoot)))
	mux.HandleFunc("PUT "+base+"/{id}/loot/base", admin(r.withDungeon(r.handleLiveTable("loot/base"))))
	mux.HandleFunc("GET "+base+"/{id}/encounters", admin(r.withDungeon(r.handleLiveTable("encounters"))))
	mux.HandleFunc("PUT "+base+"/{id}/encounters", admin(r.withDungeon(r.handleLiveTable("encounters"))))
	mux.HandleFunc("GET "+base+"/{id}/dialogue-library", admin(r.withDungeon(r.handleDialogue)))
}

func (r *Runtime) withDungeon(next func(w http.ResponseWriter, req *http.Request, actor, id string)) func(http.ResponseWriter, *http.Request, string) {
	return func(w http.ResponseWriter, req *http.Request, actor string) {
		id := req.PathValue("id")
		if !ValidID(id) {
			writeFail(w, http.StatusBadRequest, "BAD_REQUEST", "副本 ID 无效")
			return
		}
		next(w, req, actor, id)
	}
}

func extendDeadlines(w http.ResponseWriter, d time.Duration) {
	rc := http.NewResponseController(w)
	deadline := time.Now().Add(d)
	_ = rc.SetReadDeadline(deadline)
	_ = rc.SetWriteDeadline(deadline)
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func writeFail(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]any{"code": code, "message": msg})
}

func writeError(w http.ResponseWriter, req *http.Request, err error) {
	var tooLarge *http.MaxBytesError
	switch {
	case errors.As(err, &tooLarge):
		writeFail(w, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "请求体超过大小上限")
	case errors.Is(err, ErrNotFound):
		writeFail(w, http.StatusNotFound, "NOT_FOUND", err.Error())
	case errors.Is(err, ErrConflict):
		writeFail(w, http.StatusConflict, "VERSION_CONFLICT", err.Error())
	case errors.Is(err, ErrReview):
		writeFail(w, http.StatusConflict, "REVIEW_REQUIRED", err.Error())
	case errors.Is(err, ErrInvalid):
		writeFail(w, http.StatusBadRequest, "BAD_REQUEST", err.Error())
	case errors.Is(err, ErrUnavailable):
		writeFail(w, http.StatusServiceUnavailable, "NODE_UNAVAILABLE", "PVE 权威节点不可用")
	default:
		slog.Error("dungeon editor request failed", "method", req.Method, "path", req.URL.Path, "error", err)
		writeFail(w, http.StatusInternalServerError, "INTERNAL_ERROR", "后端处理失败")
	}
}

func readJSONBody(w http.ResponseWriter, req *http.Request, maxBytes int64, dst any) bool {
	data, err := io.ReadAll(http.MaxBytesReader(w, req.Body, maxBytes))
	if err != nil {
		writeError(w, req, err)
		return false
	}
	if err := json.Unmarshal(data, dst); err != nil {
		writeFail(w, http.StatusBadRequest, "BAD_REQUEST", "请求体不是有效的 JSON")
		return false
	}
	return true
}

func writeRawJSON(w http.ResponseWriter, req *http.Request, data []byte) {
	if !json.Valid(data) {
		writeError(w, req, ErrUnavailable)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (r *Runtime) handleAuthorityEvents(w http.ResponseWriter, req *http.Request) {
	if r.Events == nil {
		writeFail(w, http.StatusNotFound, "NOT_FOUND", "权威节点事件通道未启用")
		return
	}
	auth := req.Header.Get("Authorization")
	token, ok := strings.CutPrefix(auth, "Bearer ")
	if !ok {
		writeFail(w, http.StatusUnauthorized, "UNAUTHORIZED", "权威节点认证失败")
		return
	}
	nodeID := req.Header.Get("X-Deuterium-Node")
	if !r.VerifyAuthority(strings.TrimSpace(token), nodeID) {
		writeFail(w, http.StatusUnauthorized, "UNAUTHORIZED", "权威节点认证失败")
		return
	}
	r.Events.Serve(w, req)
}

func (r *Runtime) handleConnection(w http.ResponseWriter, req *http.Request, _ string) {
	type nodeView struct {
		ID     string `json:"nodeId"`
		State  string `json:"state"`
		Seen   int64  `json:"lastSeenEpochMillis"`
		Review bool   `json:"reviewSupported"`
	}
	nodes := []nodeView{}
	if r.Authority != nil {
		state := nodeView{ID: r.nodeID, State: "OFFLINE", Review: true}
		if seen := r.Events.LastSeen(); !seen.IsZero() && time.Since(seen) < 45*time.Second {
			state.State = "ONLINE"
			state.Seen = seen.UnixMilli()
		} else {
			probeCtx, cancel := context.WithTimeout(req.Context(), 5*time.Second)
			healthy := r.Authority.Healthy(probeCtx)
			cancel()
			if healthy {
				state.State = "ONLINE"
				state.Seen = time.Now().UnixMilli()
			}
		}
		nodes = append(nodes, state)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"dungeonId":          req.URL.Query().Get("dungeonId"),
		"heartbeatTtlMillis": 45000,
		"nodes":              nodes,
	})
}

func (r *Runtime) handleList(w http.ResponseWriter, req *http.Request, _ string) {
	items, err := r.Service.List(req.Context())
	if err != nil {
		writeError(w, req, err)
		return
	}
	for i := range items {
		items[i].SceneSHA = r.Scenes.CachedSHA(items[i].ID)
	}
	writeJSON(w, http.StatusOK, map[string]any{"dungeons": items})
}

func (r *Runtime) handleDraft(w http.ResponseWriter, req *http.Request, _, id string) {
	item, err := r.Service.Draft(req.Context(), id)
	if err != nil {
		writeError(w, req, err)
		return
	}
	item.SceneSHA = r.Scenes.CachedSHA(item.ID)
	writeJSON(w, http.StatusOK, item)
}

func (r *Runtime) handleSaveDraft(w http.ResponseWriter, req *http.Request, actor, id string) {
	extendDeadlines(w, 60*time.Second)
	var input SaveDraft
	if !readJSONBody(w, req, 8<<20, &input) {
		return
	}
	item, err := r.Service.SaveDraft(req.Context(), id, actor, input)
	if err != nil {
		writeError(w, req, err)
		return
	}
	item.SceneSHA = r.Scenes.CachedSHA(item.ID)
	writeJSON(w, http.StatusOK, item)
}

func (r *Runtime) handleImport(w http.ResponseWriter, req *http.Request, actor string) {
	extendDeadlines(w, 90*time.Second)
	var input struct {
		Seed
		Scene json.RawMessage `json:"scene"`
	}
	if !readJSONBody(w, req, 96<<20, &input) {
		return
	}
	if len(input.Scene) > 0 && (!json.Valid(input.Scene) || input.Scene[0] != '{') {
		writeError(w, req, ErrInvalid)
		return
	}
	source := "web-import"
	if actor != "" {
		source = actor
	}
	summary, err := r.Service.Seed(req.Context(), input.Seed, source)
	if err == nil && len(input.Scene) > 0 && r.Authority == nil {
		err = r.Scenes.Import(summary.ID, input.Scene)
	}
	if err != nil {
		writeError(w, req, err)
		return
	}
	summary.SceneSHA = r.Scenes.CachedSHA(summary.ID)
	writeJSON(w, http.StatusOK, summary)
}

func (r *Runtime) handleStartReview(w http.ResponseWriter, req *http.Request, _, id string) {
	extendDeadlines(w, 90*time.Second)
	var input ReviewRequest
	if !readJSONBody(w, req, 8<<20, &input) {
		return
	}
	item, err := r.Service.StartReview(req.Context(), id, input)
	if err != nil {
		writeError(w, req, err)
		return
	}
	writeJSON(w, http.StatusOK, item)
}

func (r *Runtime) handleReviewStatus(w http.ResponseWriter, req *http.Request, _, id string) {
	item, err := r.Service.Review(req.Context(), id, req.PathValue("token"))
	if err != nil {
		writeError(w, req, err)
		return
	}
	writeJSON(w, http.StatusOK, item)
}

func (r *Runtime) handlePublish(w http.ResponseWriter, req *http.Request, actor, id string) {
	extendDeadlines(w, 90*time.Second)
	var input PublishRequest
	if !readJSONBody(w, req, 1<<20, &input) {
		return
	}
	item, err := r.Service.Publish(req.Context(), id, actor, input)
	if err != nil {
		writeError(w, req, err)
		return
	}
	writeJSON(w, http.StatusOK, item)
}

func (r *Runtime) handleRevisions(w http.ResponseWriter, req *http.Request, _, id string) {
	items, err := r.Service.Revisions(req.Context(), id)
	if err != nil {
		writeError(w, req, err)
		return
	}
	writeJSON(w, http.StatusOK, items)
}

func (r *Runtime) handleRevision(w http.ResponseWriter, req *http.Request, _, id string) {
	rev, err := strconv.ParseInt(req.PathValue("revision"), 10, 64)
	if err != nil || rev < 1 {
		writeError(w, req, ErrInvalid)
		return
	}
	item, err := r.Service.Revision(req.Context(), id, rev)
	if err != nil {
		writeError(w, req, err)
		return
	}
	writeJSON(w, http.StatusOK, item)
}

func (r *Runtime) handleApplications(w http.ResponseWriter, req *http.Request, _, id string) {
	raw := req.URL.Query().Get("revision")
	var rev int64
	if raw != "" {
		parsed, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || parsed < 0 {
			writeError(w, req, ErrInvalid)
			return
		}
		rev = parsed
	}
	items, err := r.Service.Applications(req.Context(), id, rev)
	if err != nil {
		writeError(w, req, err)
		return
	}
	writeJSON(w, http.StatusOK, items)
}

func (r *Runtime) handleScene(w http.ResponseWriter, req *http.Request, _, id string) {
	extendDeadlines(w, 90*time.Second)
	value, err := r.Scenes.Read(req.Context(), id)
	if err != nil {
		writeError(w, req, err)
		return
	}
	writeJSON(w, http.StatusOK, value)
}

func (r *Runtime) handleSceneAsset(image bool) func(http.ResponseWriter, *http.Request, string, string) {
	return func(w http.ResponseWriter, req *http.Request, _, id string) {
		extendDeadlines(w, 90*time.Second)
		if r.Atlas == nil {
			writeError(w, req, ErrUnavailable)
			return
		}
		value, err := r.Scenes.Read(req.Context(), id)
		if err != nil {
			writeError(w, req, err)
			return
		}
		if sha := req.URL.Query().Get("sceneSha256"); sha != "" && sha != value.SHA {
			writeError(w, req, ErrConflict)
			return
		}
		info, pngBytes, err := r.Atlas.Build(value.SHA, value.Data)
		if err != nil {
			writeError(w, req, err)
			return
		}
		if image {
			w.Header().Set("Content-Type", "image/png")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(pngBytes)
			return
		}
		writeJSON(w, http.StatusOK, info)
	}
}

// The published scene and independent drop file both belong to the game authority.
// Never serialize live loot into a working draft or the publication queue.
func (r *Runtime) handleLoot(w http.ResponseWriter, req *http.Request, actor, id string) {
	if r.Authority == nil {
		writeError(w, req, ErrUnavailable)
		return
	}
	var body json.RawMessage
	if req.Method == http.MethodPut {
		if !readJSONBody(w, req, 64<<10, &body) {
			return
		}
		var edit struct {
			Version string `json:"version"`
			Inherit *bool  `json:"inherit"`
			Rule    struct {
				Scope struct {
					Template string `json:"template"`
				} `json:"scope"`
			} `json:"rule"`
		}
		if json.Unmarshal(body, &edit) != nil || !validSHA256Hex(edit.Version) || edit.Inherit == nil || edit.Rule.Scope.Template != id {
			writeFail(w, http.StatusBadRequest, "BAD_REQUEST", "缺少掉落版本或副本不匹配")
			return
		}
	}
	data, err := r.Authority.request(req.Context(), req.Method, authorityDungeonPath(id)+"/loot", nil, body, 6<<20)
	if errors.Is(err, ErrConflict) {
		writeFail(w, http.StatusConflict, "VERSION_CONFLICT", "掉落已被修改或文件校验失败。未覆盖现有配置，请检查后重新读取。")
		return
	}
	if errors.Is(err, ErrNotFound) {
		writeFail(w, http.StatusNotFound, "NOT_FOUND", "游戏节点上未找到已发布的副本或独立掉落接口")
		return
	}
	if err != nil {
		writeError(w, req, err)
		return
	}
	if req.Method == http.MethodPut {
		slog.Info("dungeon loot saved", "actor", actor, "dungeon", id)
	}
	writeRawJSON(w, req, data)
}

func (r *Runtime) handleDialogue(w http.ResponseWriter, req *http.Request, _, id string) {
	if _, err := r.Service.Draft(req.Context(), id); err != nil {
		writeError(w, req, err)
		return
	}
	if r.Authority != nil {
		body, err := r.Authority.Dialogue(req.Context(), id)
		if err != nil {
			writeError(w, req, err)
			return
		}
		writeRawJSON(w, req, body)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"node": nil, "scripts": map[string]any{}, "external": map[string]any{}})
}

func (r *Runtime) handleUploadImage(w http.ResponseWriter, req *http.Request, _ string) {
	extendDeadlines(w, 60*time.Second)
	var input struct {
		Data string `json:"data"`
	}
	if !readJSONBody(w, req, 9<<20, &input) {
		return
	}
	image, err := r.Images.Put(input.Data)
	if err != nil {
		writeError(w, req, err)
		return
	}
	writeJSON(w, http.StatusOK, image)
}

func (r *Runtime) handleImage(w http.ResponseWriter, req *http.Request, _ string) {
	hash := req.PathValue("hash")
	value, err := r.Images.Read(hash)
	if r.Authority != nil && errors.Is(err, ErrNotFound) {
		value, err = r.Authority.Image(req.Context(), hash)
	}
	if err != nil {
		writeError(w, req, err)
		return
	}
	w.Header().Set("Content-Type", "image/png")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(value)
}

func (r *Runtime) handleCatalog(resource string) func(http.ResponseWriter, *http.Request, string) {
	return func(w http.ResponseWriter, req *http.Request, _ string) {
		if r.Catalog != nil && r.serveClientCatalog(w, req, resource) {
			return
		}
		if r.Authority == nil {
			writeError(w, req, ErrUnavailable)
			return
		}
		var body json.RawMessage
		if req.Method == http.MethodPost && !readJSONBody(w, req, 384<<10, &body) {
			return
		}
		data, err := r.Authority.Catalog(req.Context(), req.Method, resource, req.URL.Query(), body)
		if err != nil {
			writeError(w, req, err)
			return
		}
		writeRawJSON(w, req, data)
	}
}

func (r *Runtime) serveClientCatalog(w http.ResponseWriter, req *http.Request, resource string) bool {
	q := req.URL.Query()
	switch resource {
	case "entities/status":
		writeJSON(w, http.StatusOK, map[string]any{"revision": r.Catalog.EntityRevision()})
	case "entities/lookup":
		if value, ok := r.Catalog.Entity(q.Get("id")); ok {
			writeJSON(w, http.StatusOK, value)
		} else {
			writeFail(w, http.StatusNotFound, "NOT_FOUND", "实体不存在")
		}
	case "entities/names":
		ids := q["id"]
		if len(ids) > 32 {
			writeFail(w, http.StatusBadRequest, "BAD_REQUEST", "实体名称查询过多")
			return true
		}
		for _, id := range ids {
			if len(id) > 256 {
				writeFail(w, http.StatusBadRequest, "BAD_REQUEST", "实体 ID 过长")
				return true
			}
		}
		writeJSON(w, http.StatusOK, r.Catalog.EntityNames(ids))
	case "entities", "item-catalog":
		queryText, category := q.Get("query"), q.Get("category")
		pageText := q.Get("page")
		page := 0
		if pageText != "" {
			parsed, err := strconv.Atoi(pageText)
			if err != nil || parsed < 0 {
				writeFail(w, http.StatusBadRequest, "BAD_REQUEST", "无效的目录查询")
				return true
			}
			page = parsed
		}
		if len([]rune(queryText)) > 120 || len(category) > 100 {
			writeFail(w, http.StatusBadRequest, "BAD_REQUEST", "无效的目录查询")
			return true
		}
		if resource == "entities" {
			source := q.Get("source")
			if source != "" && source != "vanilla" && source != "mods" {
				writeFail(w, http.StatusBadRequest, "BAD_REQUEST", "无效的实体来源")
				return true
			}
			writeJSON(w, http.StatusOK, r.Catalog.Entities(queryText, source, category, page))
		} else {
			writeJSON(w, http.StatusOK, r.Catalog.Items(queryText, category, page))
		}
	case "item-compatible-guns":
		writeJSON(w, http.StatusOK, r.Catalog.CompatibleGuns(q.Get("attachment")))
	case "item-previews":
		var stacks []ItemStack
		if readJSONBody(w, req, 384<<10, &stacks) {
			if len(stacks) > 12 {
				writeFail(w, http.StatusBadRequest, "BAD_REQUEST", "一批最多预览 12 个物品")
				return true
			}
			writeJSON(w, http.StatusOK, r.Catalog.ItemPreviews(stacks))
		}
	default:
		return false
	}
	return true
}
