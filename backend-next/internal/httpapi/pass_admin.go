package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/bridge"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/identity"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

type passMetricOption struct {
	Metric string `json:"metric"`
	Label  string `json:"label"`
	Unit   string `json:"unit"`
}

var passBuiltinMetrics = []passMetricOption{
	{Metric: "days", Label: "累计登录天数", Unit: "天"},
	{Metric: "pvp_matches", Label: "【跨服】完成 PVP 对局", Unit: "局"},
	{Metric: "pvp_wins", Label: "【跨服】获得 PVP 胜利", Unit: "胜"},
	{Metric: "pvp_kills", Label: "【跨服】PVP 击败玩家", Unit: "次"},
	{Metric: "pve_clears", Label: "【跨服】通关 PVE 副本", Unit: "次"},
	{Metric: "kills", Label: "击败生物数", Unit: "只"},
	{Metric: "minutes", Label: "在线活跃时长", Unit: "分钟"},
	{Metric: "chests", Label: "打开容器箱子", Unit: "次"},
	{Metric: "meters", Label: "累计疾跑距离", Unit: "米"},
	{Metric: "fish", Label: "钓鱼次数", Unit: "条"},
	{Metric: "trades", Label: "村民交易次数", Unit: "次"},
}

func (s *Server) registerPassAdmin(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/v1/admin/pass/seasons", s.listPassSeasons)
	mux.HandleFunc("POST /api/v1/admin/pass/seasons", s.createPassSeason)
	mux.HandleFunc("GET /api/v1/admin/pass/seasons/{seasonId}", s.getPassSeason)
	mux.HandleFunc("PUT /api/v1/admin/pass/seasons/{seasonId}", s.savePassSeason)
	mux.HandleFunc("POST /api/v1/admin/pass/seasons/{seasonId}/clone", s.clonePassSeason)
	mux.HandleFunc("PUT /api/v1/admin/pass/seasons/{seasonId}/preview", s.togglePassPreview)
	mux.HandleFunc("POST /api/v1/admin/pass/publish", s.publishPassSchedule)
	mux.HandleFunc("GET /api/v1/admin/pass/revisions", s.listPassRevisions)
	mux.HandleFunc("POST /api/v1/admin/pass/rollback/{revision}", s.rollbackPassRevision)
	mux.HandleFunc("GET /api/v1/admin/pass/virtual-assets", s.listPassVirtualAssets)
	mux.HandleFunc("GET /api/v1/admin/pass/operator-bag", s.readPassOperatorBag)
	mux.HandleFunc("POST /api/v1/admin/pass/operator-bag/capture", s.capturePassOperatorBag)
}

func passAdminFail(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, store.ErrPassNotFound):
		failure(w, r, 404, "PASS_NOT_FOUND", "未找到对应的协议通行证赛季或版本。")
	case errors.Is(err, store.ErrPassConflict):
		failure(w, r, 409, "PASS_CONFLICT", err.Error())
	case errors.Is(err, store.ErrPassInvalid):
		failure(w, r, 400, "PASS_INVALID", err.Error())
	default:
		failError(w, r, err)
	}
}

func (s *Server) listPassSeasons(w http.ResponseWriter, r *http.Request) {
	if _, err := s.admin(r, "platform.admin"); err != nil {
		failError(w, r, err)
		return
	}
	seasons, err := s.Store.ListPassSeasons(r.Context())
	if err != nil {
		passAdminFail(w, r, err)
		return
	}
	head, err := s.Store.LatestPassRevisionHead(r.Context())
	if err != nil {
		passAdminFail(w, r, err)
		return
	}
	assets, err := s.Store.ListPassVirtualAssets(r.Context())
	if err != nil {
		passAdminFail(w, r, err)
		return
	}
	revisions, err := s.Store.ListPassRevisions(r.Context(), 20)
	if err != nil {
		passAdminFail(w, r, err)
		return
	}
	v2Success(w, r, map[string]any{
		"seasons":       seasons,
		"latestHead":    head,
		"revisions":     revisions,
		"virtualAssets": assets,
		"metrics":       passBuiltinMetrics,
	})
}

func (s *Server) createPassSeason(w http.ResponseWriter, r *http.Request) {
	actor, err := s.admin(r, "platform.admin")
	if err != nil {
		failError(w, r, err)
		return
	}
	var in struct {
		SeasonID    string            `json:"seasonId"`
		Title       string            `json:"title"`
		UseDefault  bool              `json:"useDefault"`
		Season      *store.PassSeason `json:"season,omitempty"`
	}
	if socialBodyV2(w, r, &in, 1024*1024) != nil {
		socialFailureV2(w, r, store.ErrSocialInvalid)
		return
	}
	var season store.PassSeason
	if in.Season != nil {
		season = *in.Season
	} else {
		id := strings.TrimSpace(in.SeasonID)
		if id == "" {
			id = "s_" + time.Now().UTC().Format("20060102_1504")
		}
		title := strings.TrimSpace(in.Title)
		if title == "" {
			title = "新赛季通行证"
		}
		season = store.NewDefaultPassSeason(id, title)
	}
	if _, existsErr := s.Store.GetPassSeason(r.Context(), season.SeasonID); existsErr == nil {
		failure(w, r, 409, "PASS_EXISTS", "该赛季 ID 已存在，请更换新的赛季 ID。")
		return
	}
	row, err := s.Store.SavePassSeasonDraft(r.Context(), actor.ID, season)
	if err != nil {
		passAdminFail(w, r, err)
		return
	}
	v2Success(w, r, row)
}

func (s *Server) getPassSeason(w http.ResponseWriter, r *http.Request) {
	if _, err := s.admin(r, "platform.admin"); err != nil {
		failError(w, r, err)
		return
	}
	row, err := s.Store.GetPassSeason(r.Context(), r.PathValue("seasonId"))
	if err != nil {
		passAdminFail(w, r, err)
		return
	}
	v2Success(w, r, row)
}

func (s *Server) savePassSeason(w http.ResponseWriter, r *http.Request) {
	actor, err := s.admin(r, "platform.admin")
	if err != nil {
		failError(w, r, err)
		return
	}
	var in store.PassSeason
	if socialBodyV2(w, r, &in, 2*1024*1024) != nil {
		socialFailureV2(w, r, store.ErrSocialInvalid)
		return
	}
	if pathID := strings.TrimSpace(r.PathValue("seasonId")); pathID != "" {
		in.SeasonID = pathID
	}
	row, err := s.Store.SavePassSeasonDraft(r.Context(), actor.ID, in)
	if err != nil {
		passAdminFail(w, r, err)
		return
	}
	v2Success(w, r, row)
}

func (s *Server) clonePassSeason(w http.ResponseWriter, r *http.Request) {
	actor, err := s.admin(r, "platform.admin")
	if err != nil {
		failError(w, r, err)
		return
	}
	var in struct {
		NewSeasonID string `json:"newSeasonId"`
		NewTitle    string `json:"newTitle"`
	}
	_ = json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&in)
	row, err := s.Store.ClonePassSeason(r.Context(), actor.ID, r.PathValue("seasonId"), in.NewSeasonID, in.NewTitle)
	if err != nil {
		passAdminFail(w, r, err)
		return
	}
	v2Success(w, r, row)
}

func (s *Server) togglePassPreview(w http.ResponseWriter, r *http.Request) {
	actor, err := s.admin(r, "platform.admin")
	if err != nil {
		failError(w, r, err)
		return
	}
	var in struct {
		Enabled bool `json:"enabled"`
	}
	if socialBodyV2(w, r, &in, 1024) != nil {
		socialFailureV2(w, r, store.ErrSocialInvalid)
		return
	}
	row, err := s.Store.SetPassSeasonPreview(r.Context(), actor.ID, r.PathValue("seasonId"), in.Enabled)
	if err != nil {
		passAdminFail(w, r, err)
		return
	}
	v2Success(w, r, row)
}

func (s *Server) publishPassSchedule(w http.ResponseWriter, r *http.Request) {
	actor, err := s.admin(r, "platform.admin")
	if err != nil {
		failError(w, r, err)
		return
	}
	var in struct {
		SeasonIDs []string `json:"seasonIds"`
		Changelog string   `json:"changelog"`
	}
	if socialBodyV2(w, r, &in, 16384) != nil {
		socialFailureV2(w, r, store.ErrSocialInvalid)
		return
	}
	bundle, err := s.Store.PublishPassSchedule(r.Context(), actor.ID, in.SeasonIDs, in.Changelog)
	if err != nil {
		passAdminFail(w, r, err)
		return
	}
	v2Success(w, r, bundle)
}

func (s *Server) listPassRevisions(w http.ResponseWriter, r *http.Request) {
	if _, err := s.admin(r, "platform.admin"); err != nil {
		failError(w, r, err)
		return
	}
	items, err := s.Store.ListPassRevisions(r.Context(), 50)
	if err != nil {
		passAdminFail(w, r, err)
		return
	}
	v2Success(w, r, map[string]any{"items": items})
}

func (s *Server) rollbackPassRevision(w http.ResponseWriter, r *http.Request) {
	actor, err := s.admin(r, "platform.admin")
	if err != nil {
		failError(w, r, err)
		return
	}
	rev, err := strconv.ParseInt(r.PathValue("revision"), 10, 64)
	if err != nil || rev < 1 {
		socialFailureV2(w, r, store.ErrSocialInvalid)
		return
	}
	bundle, err := s.Store.RollbackPassRevision(r.Context(), actor.ID, rev)
	if err != nil {
		passAdminFail(w, r, err)
		return
	}
	v2Success(w, r, bundle)
}

func (s *Server) listPassVirtualAssets(w http.ResponseWriter, r *http.Request) {
	if _, err := s.admin(r, "platform.admin"); err != nil {
		failError(w, r, err)
		return
	}
	items, err := s.Store.ListPassVirtualAssets(r.Context())
	if err != nil {
		passAdminFail(w, r, err)
		return
	}
	v2Success(w, r, map[string]any{"items": items})
}

// Dual-channel operator bag reader:
//   1. Primary channel ("live"): pulls the online admin's real-time 41-slot bag via Bridge RPC items.inventory.
//   2. Fallback channel ("snapshot"): reads the latest /pass admin bag templated snapshot uploaded by :pass.
func (s *Server) readPassOperatorBag(w http.ResponseWriter, r *http.Request) {
	actor, err := s.admin(r, "platform.admin")
	if err != nil {
		failError(w, r, err)
		return
	}
	channel := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("channel")))
	if channel == "" {
		channel = "auto"
	}
	query := strings.TrimSpace(r.URL.Query().Get("player"))
	if query == "" {
		if actor.ServerUUID != "" {
			query = actor.ServerUUID
		} else if actor.ProfileUUID != "" {
			query = actor.ProfileUUID
		} else {
			query = actor.GameID
		}
	}

	var resolvedUUID string
	if identity.ValidUUID(strings.ToLower(query)) {
		resolvedUUID = strings.ToLower(query)
	}

	if channel == "auto" || channel == "live" {
		liveRes, liveUUID, liveErr := s.tryReadLiveOperatorBag(r.Context(), actor.ID, query)
		if liveUUID != "" {
			resolvedUUID = liveUUID
		}
		if liveErr == nil {
			v2Success(w, r, liveRes)
			return
		}
		if channel == "live" {
			var coreErr *CoreError
			if errors.As(liveErr, &coreErr) {
				failure(w, r, 409, coreErr.Code, coreErr.Message)
				return
			}
			failure(w, r, 409, "PLAYER_OFFLINE", liveErr.Error())
			return
		}
	}

	// Fallback channel: /pass admin bag uploaded snapshot.
	if resolvedUUID == "" && query != "" {
		if p, e := s.resolveCorePlayer(r.Context(), query, false); e == nil && p.PlayerUUID != "" {
			resolvedUUID = strings.ToLower(p.PlayerUUID)
		}
	}
	if resolvedUUID != "" {
		if snap, err := s.Store.GetPassBagSnapshot(r.Context(), resolvedUUID); err == nil {
			for i := range snap.Slots {
				snap.Slots[i].Name = localizePassItemName(
					snap.Slots[i].Name,
					snap.Slots[i].ItemID,
					snap.Slots[i].GunID,
					snap.Slots[i].TemplateSnbt,
				)
			}
			v2Success(w, r, map[string]any{
				"channel":      "snapshot",
				"playerUuid":   snap.OperatorUUID,
				"gameId":       snap.OperatorName,
				"serverId":     snap.NodeID,
				"sessionEpoch": "",
				"expiresAt":    snap.ExpiresAt,
				"updatedAt":    snap.UpdatedAt,
				"slots":        snap.Slots,
			})
			return
		}
	}

	failure(w, r, 409, "OPERATOR_BAG_UNAVAILABLE",
		"当前管理员未在支持实时采集的节点在线，且未检测到 5 分钟内的 /pass admin bag 上报快照。请进入游戏或在游戏内执行 /pass admin bag 后重试。")
}

func (s *Server) tryReadLiveOperatorBag(ctx context.Context, actorID, query string) (map[string]any, string, error) {
	if query == "" {
		return nil, "", errors.New("未绑定游戏账号 UUID 或游戏 ID，请在输入框填写在线管理员游戏 ID")
	}
	var player store.CorePlayerIdentity
	var err error
	if identity.ValidUUID(strings.ToLower(query)) {
		player, err = s.Core.Player("", strings.ToLower(query))
	} else {
		player, err = s.resolveCorePlayer(ctx, query, true)
	}
	if err != nil || !player.Online {
		return nil, player.PlayerUUID, errors.New("未找到唯一在线管理员，请确认已进入游戏服务器")
	}
	node, err := s.supplyInventoryNode(player.ServerID)
	if err != nil {
		return nil, player.PlayerUUID, err
	}
	callCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	op, err := s.coreCall(callCtx, actorID, store.ID("pass_bag_"), node.ID, "items.inventory",
		map[string]string{"playerUuid": player.PlayerUUID, "sessionEpoch": player.SessionEpoch})
	if err != nil {
		return nil, player.PlayerUUID, err
	}
	var snapshot supplyInventorySnapshot
	if err = CoreResult(op, &snapshot); err != nil {
		return nil, player.PlayerUUID, err
	}
	if snapshot.PlayerUUID != player.PlayerUUID || snapshot.SessionEpoch != player.SessionEpoch || len(snapshot.Slots) > 41 {
		return nil, player.PlayerUUID, bridge.ErrProtocol
	}
	for i := range snapshot.Slots {
		if snapshot.Slots[i].ItemID != "" {
			snapshot.Slots[i].Name = localizePassItemName(snapshot.Slots[i].Name, snapshot.Slots[i].ItemID, "", "")
		}
	}
	return map[string]any{
		"channel":      "live",
		"playerUuid":   player.PlayerUUID,
		"gameId":       player.GameID,
		"serverId":     node.ID,
		"sessionEpoch": snapshot.SessionEpoch,
		"slots":        snapshot.Slots,
	}, player.PlayerUUID, nil
}

// Reuses the exact same immutable items.capture RPC as supply inventory capture,
// and enriches displayName with Simplified Chinese (zh_cn) localization.
func (s *Server) capturePassOperatorBag(w http.ResponseWriter, r *http.Request) {
	rec := &passCaptureInterceptor{header: make(http.Header)}
	s.captureSupplyInventory(rec, r)
	for k, vals := range rec.header {
		for _, v := range vals {
			w.Header().Add(k, v)
		}
	}
	status := rec.status
	if status == 0 {
		status = http.StatusOK
	}
	body := []byte(rec.body.String())
	if status >= 200 && status < 300 {
		var env map[string]any
		if json.Unmarshal(body, &env) == nil {
			if data, ok := env["data"].(map[string]any); ok {
				rawName, _ := data["displayName"].(string)
				itemID, _ := data["itemId"].(string)
				snbt, _ := data["templateSnbt"].(string)
				if itemID != "" {
					zh := localizePassItemName(rawName, itemID, "", snbt)
					data["displayName"] = zh
					if nested, ok := data["item"].(map[string]any); ok {
						nested["displayName"] = zh
					}
					if updated, err := json.Marshal(env); err == nil {
						body = updated
					}
				}
			}
		}
	}
	w.WriteHeader(status)
	_, _ = w.Write(body)
}

type passCaptureInterceptor struct {
	header http.Header
	status int
	body   strings.Builder
}

func (p *passCaptureInterceptor) Header() http.Header         { return p.header }
func (p *passCaptureInterceptor) WriteHeader(statusCode int)  { p.status = statusCode }
func (p *passCaptureInterceptor) Write(b []byte) (int, error) { return p.body.Write(b) }
