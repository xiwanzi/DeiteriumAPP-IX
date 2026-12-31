package httpapi

import (
	"strconv"
	"testing"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/gamequeue"
)

func TestGameRouteLabels(t *testing.T) {
	for _, route := range []string{"", "direct", "suqian", "ningbo", "suqian03", "baoshan"} {
		if !validGameRoute(route) {
			t.Fatal(route)
		}
	}
	for _, route := range []string{"Direct", "baoshan ", "custom", "127.0.0.1:44929"} {
		if validGameRoute(route) {
			t.Fatal(route)
		}
	}
}

func TestNetworkFiltering(t *testing.T) {
	for _, ip := range []string{"", "unknown", "::1", "127.0.0.1", "::ffff:127.0.0.1", "10.0.0.1", "192.168.0.5", "100.65.0.1", "fe80::1", "fd00::1", "0.0.0.0"} {
		if publicAddress(ip).IsValid() {
			t.Fatal(ip)
		}
	}
	if publicAddress("::ffff:203.0.113.5").String() != "203.0.113.5" {
		t.Fatal("IPv4 normalization")
	}
	n := playerNetwork{live: map[string]*onlineNetwork{}, pending: make(chan networkLogin, 8)}
	now := time.Now().UnixMilli()
	n.record(networkLogin{"user", "session", "Name", "game", "127.0.0.1", now}, 22, 0, "")
	n.record(networkLogin{"user", "session", "Name", "https", "203.0.113.5", now}, -1, 60, "ningbo")
	n.record(networkLogin{"user", "session", "Name", "https", "203.0.113.5", now}, -1, 90, "ningbo")
	if len(n.pending) != 1 {
		t.Fatal("duplicate or loopback recorded")
	}
	view := gamequeue.Overview{Fresh: true, Connections: map[string]string{"user": "session"}}
	n.decorate(&view)
	if *view.Network["user"].FPS != 90 || *view.Network["user"].Ping != 22 {
		t.Fatal(view)
	}
	view.Connections["user"] = "next"
	n.decorate(&view)
	if len(view.Network) != 0 {
		t.Fatal("stale session")
	}
	view.Connections["user"] = "session"
	n.live["user"].clientAt = now - 66000
	n.live["user"].pingAt = now - 26000
	n.decorate(&view)
	if view.Network["user"].FPS != nil || view.Network["user"].Ping != nil {
		t.Fatal("stale metrics")
	}
}

// One observation round, not a game-server or transport benchmark.
func BenchmarkNetworkRound200(b *testing.B) {
	n := playerNetwork{live: map[string]*onlineNetwork{}, pending: make(chan networkLogin, 512)}
	rows := make([]networkLogin, 200)
	for i := range rows {
		id := strconv.Itoa(i)
		rows[i] = networkLogin{id, id, "Test", "game", "203.0.113.5", time.Now().UnixMilli()}
		n.record(rows[i], 42, 0, "")
	}
	b.ReportAllocs()
	b.ResetTimer()
	for range b.N {
		for _, row := range rows {
			n.record(row, 41, 0, "")
		}
	}
	if len(n.pending) != 200 {
		b.Fatal("unexpected history writes")
	}
}
