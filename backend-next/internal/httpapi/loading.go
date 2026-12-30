package httpapi

import (
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/bridge"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/objectstorage"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

func (s *Server) registerLoading(m *http.ServeMux) {
	m.HandleFunc("GET /api/v1/travel/loading", s.loadingPublic)
	for _, route := range []string{"GET /api/v1/admin/travel/loading/library", "GET /api/v1/admin/travel/loading", "PUT /api/v1/admin/travel/loading", "PUT /api/v1/admin/travel/loading/image"} {
		m.HandleFunc(route, s.loadingAdmin)
	}
}
func loadingFailure(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, store.ErrConflict):
		failure(w, r, 409, "LOADING_CONFLICT", "其他管理员已经发布了新版本。请重新读取后核对修改。")
	case errors.Is(err, store.ErrLoadingContent), errors.Is(err, objectstorage.ErrInvalidObject):
		failure(w, r, 400, "LOADING_INVALID", "请核对场景、背景图和提示内容，图片需先上传并通过校验。")
	default:
		failure(w, r, 503, "LOADING_FAILED", "暂时无法处理过场配置，请稍后重试。")
	}
}
func (s *Server) loadingPublic(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-cache")
	c, err := s.Store.Loading(r.Context())
	if err != nil {
		loadingFailure(w, r, err)
		return
	}
	q := r.URL.Query()
	legacy := q.Get("v") != "2"
	page := 0
	if !legacy && q.Get("page") != "" {
		page, err = strconv.Atoi(q.Get("page"))
		if err != nil || page < 0 || page > 63 {
			loadingFailure(w, r, store.ErrLoadingContent)
			return
		}
	}
	if page > 0 && q.Get("revision") != strconv.FormatInt(c.Revision, 10) {
		loadingFailure(w, r, store.ErrConflict)
		return
	}
	selection, pages, period := c.PublicWindow(time.Now().Unix(), legacy, page)
	if page >= pages {
		loadingFailure(w, r, store.ErrConflict)
		return
	}
	suffix := ""
	if period != 0 {
		suffix = "-" + strconv.FormatInt(period, 10)
	}
	if !legacy {
		suffix += "-v2-" + strconv.Itoa(page)
	}
	etag := string(rune(34)) + "loading-" + strconv.FormatInt(c.Revision, 10) + suffix + string(rune(34))
	w.Header().Set("ETag", etag)
	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	loadingPart(w, r, selection, false, pages, period)
}
func loadingReply(w http.ResponseWriter, r *http.Request, c store.LoadingConfig, admin bool) {
	loadingPart(w, r, c, admin, 1, 0)
}
func loadingPart(w http.ResponseWriter, r *http.Request, c store.LoadingConfig, admin bool, pages int, period int64) {
	oss, _ := objectstorage.FromEnvironment()
	links := map[string]string{}
	for _, scene := range c.Scenes {
		for _, hash := range scene.Images {
			if _, ok := links[hash]; !ok {
				if link := travelURL(r.Context(), oss, hash); link != "" {
					links[hash] = link
				}
			}
		}
	}
	result := map[string]any{"revision": c.Revision, "scenes": c.Scenes, "links": links}
	if !admin && r.URL.Query().Get("v") == "2" {
		result["pages"] = pages
		result["period"] = period
	}
	if admin {
		result["storageReady"] = oss != nil
	}
	success(w, r, result)
}
func (s *Server) loadingAdmin(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	who, err := s.admin(r, "platform.admin")
	if err != nil {
		failError(w, r, err)
		return
	}
	if strings.HasSuffix(r.URL.Path, "/library") {
		items, err := s.Store.LoadingLibrary(r.Context())
		if err != nil {
			loadingFailure(w, r, err)
			return
		}
		links := map[string]string{}
		oss, _ := objectstorage.FromEnvironment()
		for _, asset := range items {
			links[asset.Image] = travelURL(r.Context(), oss, asset.Image)
		}
		success(w, r, map[string]any{"items": items, "links": links})
		return
	}
	if r.Method == http.MethodGet && r.URL.Query().Get("history") == "1" {
		versions, err := s.Store.LoadingVersions(r.Context())
		if err != nil {
			loadingFailure(w, r, err)
			return
		}
		success(w, r, map[string]any{"versions": versions})
		return
	}
	if r.Method == http.MethodGet {
		var c store.LoadingConfig
		if rev := r.URL.Query().Get("revision"); rev != "" {
			var v int64
			v, err = strconv.ParseInt(rev, 10, 64)
			if err != nil || v <= 0 {
				loadingFailure(w, r, store.ErrLoadingContent)
				return
			}
			c, err = s.Store.LoadingVersion(r.Context(), v)
		} else {
			c, err = s.Store.Loading(r.Context())
		}
		if err != nil {
			loadingFailure(w, r, err)
			return
		}
		loadingReply(w, r, c, true)
		return
	}
	if strings.HasSuffix(r.URL.Path, "/image") {
		r, cancel := travelUploadContext(w, r)
		defer cancel()
		hash, err := uploadTravelPhoto(w, r)
		if err != nil {
			loadingFailure(w, r, err)
			return
		}
		if err = s.Store.RegisterLoadingImage(r.Context(), who.ID, hash); err != nil {
			loadingFailure(w, r, err)
			return
		}
		oss, _ := objectstorage.FromEnvironment()
		success(w, r, map[string]string{"image": hash, "url": travelURL(r.Context(), oss, hash)})
		return
	}
	var input store.LoadingConfig
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 2<<20))
	if err != nil || strings.TrimSpace(strings.Split(r.Header.Get("Content-Type"), ";")[0]) != "application/json" || bridge.Decode(data, &input) != nil || !input.Valid() {
		loadingFailure(w, r, store.ErrLoadingContent)
		return
	}
	saved, err := s.Store.PublishLoading(r.Context(), who.ID, input)
	if err != nil {
		loadingFailure(w, r, err)
		return
	}
	loadingReply(w, r, saved, true)
}
