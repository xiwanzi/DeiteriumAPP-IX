package httpapi

import (
	"net/http"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

func (s *Server) networkAdmin(w http.ResponseWriter, r *http.Request) string {
	w.Header().Set("Cache-Control", "private, no-store")
	actor, err := s.admin(r, "platform.admin")
	if err != nil {
		failError(w, r, err)
		return ""
	}
	id := r.PathValue("uuid")
	if !store.ValidAdmissionUUID(id) || r.URL.RawQuery != "" {
		failure(w, r, 400, "NETWORK_INVALID", "玩家标识无效。")
		return ""
	}
	// Record access in the existing audit log without copying any address.
	action := "player.network.read"
	if r.Method == http.MethodPost {
		action = "player.network.shared"
	}
	if _, err = s.Store.DB.ExecContext(r.Context(), "INSERT INTO audit_events_next(actor_id,action,resource_id,created_at) VALUES(?,?,?,UTC_TIMESTAMP(6))", actor.ID, action, id); err != nil {
		failError(w, r, err)
		return ""
	}
	return id
}

type networkVisit struct {
	At      int64  `json:"at"`
	Game    string `json:"game,omitempty"`
	HTTPS   string `json:"https,omitempty"`
	Current bool   `json:"current,omitempty"`
}

func (s *Server) networkHistory(w http.ResponseWriter, r *http.Request) {
	id := s.networkAdmin(w, r)
	if id == "" {
		return
	}
	// A connection has at most two observations. Bound work before pairing them.
	rows, err := s.Store.DB.QueryContext(r.Context(), `SELECT connection_id,source_kind,address,observed_ms
 FROM player_network_logins WHERE player_uuid=? AND observed_ms>=? ORDER BY observed_ms DESC LIMIT 42`, id, time.Now().Add(-networkRetention).UnixMilli())
	if err != nil {
		failError(w, r, err)
		return
	}
	defer rows.Close()
	current, _ := s.gamePool.Connection(id)
	out := make([]*networkVisit, 0, 20)
	byConn := map[string]*networkVisit{}
	for rows.Next() {
		var conn, src, ip string
		var at int64
		if err := rows.Scan(&conn, &src, &ip, &at); err != nil {
			failError(w, r, err)
			return
		}
		v := byConn[conn]
		if v == nil {
			if len(out) >= 20 {
				continue
			}
			v = &networkVisit{At: at, Current: conn == current}
			out = append(out, v)
			byConn[conn] = v
		}
		if at < v.At {
			v.At = at
		}
		if src == "game" {
			v.Game = ip
		} else {
			v.HTTPS = ip
		}
	}
	if err := rows.Err(); err != nil {
		failError(w, r, err)
		return
	}
	v2Success(w, r, out)
}
func (s *Server) networkShared(w http.ResponseWriter, r *http.Request) {
	id := s.networkAdmin(w, r)
	if id == "" {
		return
	}
	var in struct {
		Address string `json:"address"`
	}
	if socialBodyV2(w, r, &in, 128) != nil || !publicAddress(in.Address).IsValid() {
		failure(w, r, 400, "NETWORK_INVALID", "地址无效。")
		return
	}
	// Never include IPs in URLs. Count both sources on a login only once.
	since := time.Now().Add(-networkRetention).UnixMilli()
	ip := publicAddress(in.Address).String()
	rows, err := s.Store.DB.QueryContext(r.Context(), `SELECT player_uuid,
 SUBSTRING_INDEX(GROUP_CONCAT(player_name ORDER BY observed_ms DESC),',',1),
 COUNT(DISTINCT connection_id),MAX(observed_ms)
 FROM player_network_logins WHERE address=? AND observed_ms>=? AND player_uuid<>?
 AND EXISTS(SELECT 1 FROM player_network_logins WHERE player_uuid=? AND address=? AND observed_ms>=?)
 GROUP BY player_uuid ORDER BY MAX(observed_ms) DESC LIMIT 51`, ip, since, id, id, ip, since)
	if err != nil {
		failError(w, r, err)
		return
	}
	defer rows.Close()
	type match struct {
		UUID  string `json:"uuid"`
		Name  string `json:"name"`
		Count int    `json:"count"`
		At    int64  `json:"at"`
	}
	list := []match{}
	for rows.Next() {
		var m match
		if err := rows.Scan(&m.UUID, &m.Name, &m.Count, &m.At); err != nil {
			failError(w, r, err)
			return
		}
		list = append(list, m)
	}
	if err := rows.Err(); err != nil {
		failError(w, r, err)
		return
	}
	v2Success(w, r, map[string]any{"items": list[:min(len(list), 50)], "more": len(list) > 50})
}
