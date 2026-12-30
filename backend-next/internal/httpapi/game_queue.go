package httpapi

import (
	"errors"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/bridge"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/gamequeue"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
	"io"
	"net/http"
	"regexp"
	"slices"
	"strings"
)

var watchHash = regexp.MustCompile("^[a-f0-9]{64}$")

func (s *Server) gameQueue(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	var q gamequeue.Request
	var admin *gamequeue.Edit
	var actor, role string
	denied := func() { failError(w, r, store.ErrUnauthorized) }
	invalid := func() { failure(w, r, 400, "ADMISSION_INVALID", "请核对进服参数。") }
	if r.URL.RawQuery != "" {
		invalid()
		return
	}
	switch r.URL.Path {
	case "/api/v1/game-queue/status", "/api/v1/game-queue/cancel":
		key, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !ok || !store.ValidAdmissionReceipt(key) || r.Header.Get("Origin") != "" {
			denied()
			return
		}
		role = "watch"
		q.Watch = store.Digest([]byte(key))
		q.Op = strings.TrimPrefix(r.URL.Path, "/api/v1/game-queue/")
	case "/api/v1/admin/game-admission":
		who, err := s.admin(r, "platform.admin")
		if err != nil {
			failError(w, r, err)
			return
		}
		actor = who.ID
		role = "view"
		if r.Method == "POST" {
			role = "admin"
			admin = &gamequeue.Edit{}
			if err := body(w, r, admin); err != nil || admin.Action != "rules" && !store.ValidAdmissionUUID(admin.ID) {
				invalid()
				return
			}
			if admin.Action == "grant" {
				profile, err := s.resolveAdmissionProfile(r.Context(), strings.TrimSpace(admin.Grant.Name))
				if err != nil || profile.UUID != admin.ID {
					failure(w, r, 400, "ADMISSION_IDENTITY", "无法核对游戏身份，请重新查询后授权。")
					return
				}
				admin.Grant.Name = profile.Name
			}
		}
	default:
		if !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") || r.Header.Get("Origin") != "" {
			denied()
			return
		}
		gateway := r.URL.Path == "/bridge/v1/admission/session"
		if gateway {
			if !s.admissionGateway(r) {
				denied()
				return
			}
			role = "gateway"
		} else {
			key, yes := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
			node, ok := s.Config.AuthenticateNode(r.Header.Get("X-Deuterium-Node-ID"), key)
			role = strings.ToLower(node.ID)
			if !yes || !ok || !slices.Contains(gamequeue.Nodes, role) {
				denied()
				return
			}
		}
		data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 512<<10))
		if err != nil || bridge.Decode(data, &q) != nil {
			invalid()
			return
		}
		if gateway {
			if !store.ValidAdmissionUUID(q.Instance) {
				invalid()
				return
			}
			if q.Op == "sync" {
				if q.Seq <= 0 || q.Epoch <= 0 || q.Healthy == nil {
					invalid()
					return
				}
				for _, a := range q.Live {
					if !store.ValidAdmissionUUID(a.ID) || !store.ValidAdmissionUUID(a.Conn) || a.Node != "" && !slices.Contains(gamequeue.Nodes, a.Node) {
						invalid()
						return
					}
				}
			} else {
				if !store.ValidAdmissionUUID(q.ID) || !store.ValidAdmissionUUID(q.Conn) || !slices.Contains([]string{"pre", "decide", "drop"}, q.Op) {
					invalid()
					return
				}
				if q.Op == "decide" {
					if !store.ValidAdmissionName(q.Name) || q.Watch != "" && !watchHash.MatchString(q.Watch) {
						invalid()
						return
					}
					access, err := s.Store.AdmissionCheck(r.Context(), q.ID)
					if err != nil {
						failError(w, r, err)
						return
					}
					if !access.Allowed {
						v2Success(w, r, gamequeue.Result{State: "REVOKED", Reason: access.Message})
						return
					}
				}
			}
		} else if q.Op != "pulse" && (!store.ValidAdmissionUUID(q.ID) || q.Op != "leave" && !store.ValidAdmissionUUID(q.Trip)) {
			invalid()
			return
		}
	}
	result, err := s.gamePool.Run(r.Context(), s.Store.DB, role, q, admin, actor)
	switch {
	case errors.Is(err, gamequeue.ErrInvalid):
		invalid()
	case errors.Is(err, gamequeue.ErrConflict):
		failure(w, r, 409, "ADMISSION_CONFLICT", "记录已变更，请刷新后重试。")
	case err != nil:
		failure(w, r, 503, "ADMISSION_UNAVAILABLE", "通行服务暂不可用，请稍后重试。")
	default:
		if role == "gateway" && q.Op == "sync" {
			if answer, ok := result.(gamequeue.Result); ok && answer.State == "OK" {
				answer.NetworkEnabled = true
				result = answer
				if len(q.Samples) > 0 {
					s.gatewayNetwork(q)
				}
			}
		}
		if view, ok := result.(gamequeue.Overview); ok {
			s.network.decorate(&view)
			result = view
		}
		v2Success(w, r, result)
	}
}
func (s *Server) registerGameQueue(m *http.ServeMux) {
	for _, route := range []string{"POST /bridge/v1/admission/session", "POST /bridge/v1/admission/node", "POST /api/v1/game-queue/status", "POST /api/v1/game-queue/cancel", "GET /api/v1/admin/game-admission", "POST /api/v1/admin/game-admission"} {
		m.HandleFunc(route, s.gameQueue)
	}
}
