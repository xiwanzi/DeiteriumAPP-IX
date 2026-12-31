package httpapi

import (
	"context"
	"crypto/hmac"
	"embed"
	"log"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/gamequeue"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

//go:embed isp/*.txt
var networkFiles embed.FS
var providers = sync.OnceValue(func() map[netip.Prefix]string {
	m := make(map[netip.Prefix]string)
	for file, name := range map[string]string{"chinanet": "电信", "unicom": "联通", "cmcc": "移动", "cernet": "教育网"} {
		raw, _ := networkFiles.ReadFile("isp/" + file + "46.txt")
		for _, line := range strings.Fields(string(raw)) {
			prefix := netip.MustParsePrefix(line).Masked()
			if old := m[prefix]; old != "" && old != name {
				m[prefix] = "多网"
			} else {
				m[prefix] = name
			}
		}
	}
	return m
})

func networkISP(ip netip.Addr) string {
	table := providers()
	for i := ip.BitLen(); i > 0; i-- {
		if name := table[netip.PrefixFrom(ip, i).Masked()]; name != "" {
			return name
		}
	}
	return ""
}

var sharedSpace = netip.MustParsePrefix("100.64.0.0/10")

func publicAddress(raw string) netip.Addr {
	ip, err := netip.ParseAddr(raw)
	ip = ip.Unmap()
	if err != nil || ip.Zone() != "" || !ip.IsGlobalUnicast() || ip.IsPrivate() || sharedSpace.Contains(ip) {
		return netip.Addr{}
	}
	return ip
}

// Observations stay out of admission decisions and the queue's persistent snapshot.
type networkLogin struct {
	id, conn, name, kind, ip string
	at                       int64
}
type onlineNetwork struct {
	conn                   string
	ping, fps              int
	route, isp             string
	pingAt, clientAt, seen int64
	game, https            bool
}
type playerNetwork struct {
	mu      sync.Mutex
	live    map[string]*onlineNetwork
	pending chan networkLogin
	workers sync.WaitGroup
}

const networkRetention = 30 * 24 * time.Hour

func (s *Server) startNetwork() {
	n := &s.network
	n.live = make(map[string]*onlineNetwork)
	n.pending = make(chan networkLogin, 1024)
	n.workers.Add(1)
	go func() {
		defer n.workers.Done()
		tick := time.NewTicker(time.Minute)
		defer tick.Stop()
		for {
			select {
			case <-s.ctx.Done():
				return
			case now := <-tick.C:
				n.mu.Lock()
				for id, r := range n.live {
					if now.UnixMilli()-r.seen > 120000 {
						delete(n.live, id)
					}
				}
				n.mu.Unlock()
				ctx, cancel := context.WithTimeout(s.ctx, 2*time.Second)
				_, err := s.Store.DB.ExecContext(ctx, "DELETE FROM player_network_logins WHERE observed_ms < ? ORDER BY observed_ms LIMIT 1000", now.Add(-networkRetention).UnixMilli())
				cancel()
				if err != nil && s.ctx.Err() == nil {
					log.Print("player network cleanup unavailable")
				}
			case row := <-n.pending:
				ctx, cancel := context.WithTimeout(s.ctx, 2*time.Second)
				_, err := s.Store.DB.ExecContext(ctx, `INSERT INTO player_network_logins
      (player_uuid,connection_id,player_name,source_kind,address,observed_ms)
      VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE observed_ms=observed_ms`, row.id, row.conn, row.name, row.kind, row.ip, row.at)
				cancel()
				if err != nil && s.ctx.Err() == nil {
					n.mu.Lock()
					if r := n.live[row.id]; r != nil && r.conn == row.conn {
						if row.kind == "game" {
							r.game = false
						} else {
							r.https = false
						}
					}
					n.mu.Unlock()
					log.Print("player network history unavailable")
				}
			}
		}
	}()
}

func (n *playerNetwork) record(row networkLogin, ping, fps int, route string) {
	if n.pending == nil || row.conn == "" {
		return
	}
	n.mu.Lock()
	defer n.mu.Unlock()
	r := n.live[row.id]
	if r == nil || r.conn != row.conn {
		r = &onlineNetwork{conn: row.conn}
		n.live[row.id] = r
	}
	r.seen = row.at
	saved := &r.game
	if row.kind == "game" {
		if ping >= 0 && ping <= 60000 {
			r.ping = ping
			r.pingAt = row.at
		}
	} else {
		saved = &r.https
		if fps > 0 && fps <= 10000 {
			r.fps = fps
			r.clientAt = row.at
		}
		if route != "" {
			r.route = route
		}
	}
	if *saved {
		return
	}
	ip := publicAddress(row.ip)
	if !ip.IsValid() {
		return
	}
	row.ip = ip.String()
	if row.kind == "https" || r.isp == "" {
		r.isp = networkISP(ip)
	}
	select {
	case n.pending <- row:
		*saved = true
	default:
	}
}
func (s *Server) gatewayNetwork(q gamequeue.Request) {
	now := time.Now().UnixMilli()
	for conn, sample := range q.Samples {
		if sample.ID != "" {
			s.network.record(networkLogin{sample.ID, conn, sample.Name, "game", sample.Peer, now}, sample.Ping, 0, "")
		}
	}
}
func (s *Server) clientNetwork(r *http.Request, live store.CorePlayerIdentity, fps int, route string) {
	conn, _ := s.gamePool.Connection(live.PlayerUUID)
	if conn == "" {
		return
	}
	// Never substitute a reverse proxy address when its forwarding header is missing.
	ip := s.remoteIP(r)
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil && s.Config.TrustedProxy(net.ParseIP(host)) {
		ip = r.Header.Get("X-Real-IP")
	}
	s.network.record(networkLogin{live.PlayerUUID, conn, live.GameID, "https", ip, time.Now().UnixMilli()}, -1, fps, route)
}
func (n *playerNetwork) decorate(v *gamequeue.Overview) {
	if !v.Fresh {
		return
	}
	now := time.Now().UnixMilli()
	v.Network = make(map[string]gamequeue.NetworkStatus, len(v.Connections))
	n.mu.Lock()
	defer n.mu.Unlock()
	for id, conn := range v.Connections {
		r := n.live[id]
		if r == nil || r.conn != conn {
			continue
		}
		item := gamequeue.NetworkStatus{ISP: r.isp, Route: r.route}
		if now-r.pingAt <= 25000 {
			v := r.ping
			item.Ping = &v
		}
		if now-r.clientAt <= 65000 {
			v := r.fps
			item.FPS = &v
		}
		v.Network[id] = item
	}
}

// Client labels are display-only. Empty covers older clients and unmapped ports.
func validGameRoute(route string) bool {
	switch route {
	case "", "direct", "suqian", "ningbo", "suqian03", "baoshan":
		return true
	}
	return false
}

func (s *Server) networkSample(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	id := r.Header.Get("X-Deuterium-Player")
	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || len(s.keySecret) < 32 || len(token) != 64 || !officialKeyUUID(id) || r.Header.Get("Origin") != "" {
		failError(w, r, store.ErrUnauthorized)
		return
	}
	live, err := s.Core.Player("", id)
	if err != nil || !live.Online || live.SessionEpoch == "" || !hmac.Equal([]byte(s.keySession(live)), []byte(token)) {
		failError(w, r, store.ErrUnauthorized)
		return
	}
	var in struct {
		FPS   int    `json:"fps"`
		Route string `json:"route"`
	}
	if socialBodyV2(w, r, &in, 128) != nil || in.FPS < 0 || in.FPS > 10000 || !validGameRoute(in.Route) {
		failure(w, r, 400, "NETWORK_INVALID", "网络采样无效。")
		return
	}
	s.clientNetwork(r, live, in.FPS, in.Route)
	w.WriteHeader(http.StatusNoContent)
}
