package httpapi

import (
	"crypto/subtle"
	"database/sql"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/config"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

func (s *Server) registerVehicles(mux *http.ServeMux) {
	const base = "/api/v1/admin/vehicles"
	mux.HandleFunc("GET "+base, s.vehicleAdmin)
	mux.HandleFunc("GET "+base+"/{node}/{world}/{id}/location", s.vehicleAdmin)
	mux.HandleFunc("GET "+base+"/{node}/{world}/{id}", s.vehicleAdmin)
	mux.HandleFunc("POST "+base+"/{node}/{world}/{id}/operations", s.vehicleAdmin)
	mux.HandleFunc("POST "+base+"/{node}/{world}/{id}/review/{request}", s.vehicleAdmin)
	mux.HandleFunc("POST /bridge/v1/vehicles/exchange", s.vehicleExchange)
}
func vehicleError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, store.ErrConflict):
		failure(w, r, 409, "VEHICLE_CHANGED", "节点离线、车辆状态已变化或有操作待确认。请刷新后核对。")
	case errors.Is(err, store.ErrSocialInvalid):
		failure(w, r, 400, "INVALID_VEHICLE", "请检查车辆、操作原因与调校范围。")
	case errors.Is(err, sql.ErrNoRows):
		failure(w, r, 404, "VEHICLE_NOT_FOUND", "找不到这辆车的记录。")
	default:
		failError(w, r, err)
	}
}
func (s *Server) vehicleExchange(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	node := r.Header.Get("X-Deuterium-Node-ID")
	allowed := false
	if ok && len(token) >= 32 && len(token) <= 256 && config.NodeID.MatchString(node) {
		digest := store.Digest([]byte(token))
		for _, n := range s.Config.Nodes {
			if n.ID == node && n.VehicleTokenSHA256 != "" && subtle.ConstantTimeCompare([]byte(n.VehicleTokenSHA256), []byte(digest)) == 1 {
				allowed = true
				break
			}
		}
	}
	if !allowed {
		failError(w, r, store.ErrUnauthorized)
		return
	}
	var input store.VehicleExchange
	if socialBodyV2(w, r, &input, 1<<20) != nil {
		vehicleError(w, r, store.ErrSocialInvalid)
		return
	}
	jobs, err := s.Store.ExchangeVehicles(r.Context(), node, input)
	if err != nil {
		vehicleError(w, r, err)
		return
	}
	success(w, r, map[string]any{"jobs": jobs})
}
func (s *Server) vehicleAdmin(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	actor, err := s.admin(r, "platform.admin")
	if err != nil {
		failError(w, r, err)
		return
	}
	node, world, id := r.PathValue("node"), r.PathValue("world"), r.PathValue("id")
	if node != "" && !config.NodeID.MatchString(node) {
		vehicleError(w, r, store.ErrSocialInvalid)
		return
	}
	ctx := r.Context()
	if r.Method == http.MethodPost {
		if request := r.PathValue("request"); request != "" {
			var check struct {
				Reason string `json:"reason"`
			}
			if socialBodyV2(w, r, &check, 2048) != nil {
				vehicleError(w, r, store.ErrSocialInvalid)
				return
			}
			if err = s.Store.ReviewVehicle(ctx, actor.ID, node, world, id, request, check.Reason); err != nil {
				vehicleError(w, r, err)
				return
			}
			success(w, r, map[string]string{"stage": "REVIEWED"})
			return
		}
		var input store.VehicleOperation
		if socialBodyV2(w, r, &input, 24<<10) != nil {
			vehicleError(w, r, store.ErrSocialInvalid)
			return
		}
		stage, err := s.Store.QueueVehicle(ctx, actor.ID, node, world, id, input)
		if err != nil {
			vehicleError(w, r, err)
			return
		}
		success(w, r, map[string]string{"id": input.ID, "stage": stage})
		return
	}
	if strings.HasSuffix(r.URL.Path, "/location") {
		item, err := s.Store.VehicleLocation(ctx, node, world, id)
		if err != nil {
			vehicleError(w, r, err)
			return
		}
		success(w, r, map[string]any{"item": item, "now": time.Now().UnixMilli()})
		return
	}
	query := r.URL.Query()
	off := 0
	if value := query.Get("offset"); value != "" {
		off, err = strconv.Atoi(value)
		if err != nil {
			vehicleError(w, r, store.ErrSocialInvalid)
			return
		}
	}
	if id == "" {
		items, err := s.Store.Vehicles(ctx, query.Get("q"), query.Get("state"), off)
		if err != nil {
			vehicleError(w, r, err)
			return
		}
		success(w, r, map[string]any{"items": items[:min(30, len(items))], "hasMore": len(items) > 30, "now": time.Now().UnixMilli()})
		return
	}
	detail, err := s.Store.VehicleDetail(ctx, node, world, id, off)
	if err != nil {
		vehicleError(w, r, err)
		return
	}
	more := len(detail.History) > 30
	if more {
		detail.History = detail.History[:30]
	}
	success(w, r, map[string]any{"item": detail, "hasMore": more, "now": time.Now().UnixMilli()})
}
