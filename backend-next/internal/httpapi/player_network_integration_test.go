//go:build integration

package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/gamequeue"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

func TestPlayerNetwork(t *testing.T) {
	f := admissionFixture(t)
	const id = admissionTestUUID
	const conn = "00000000-0000-4000-8000-000000000034"
	const other = "00000000-0000-4000-8000-000000000035"
	const path = "/api/v1/admin/player-network/" + id
	const gateway = "/bridge/v1/admission/session"
	f.request(t, "", "GET", path, nil, 401)
	f.request(t, "Bob", "GET", path, nil, 403)
	f.request(t, "Bob", "POST", path+"/shared", map[string]string{"address": "203.0.113.5"}, 403)
	f.request(t, "Alice", "POST", "/api/v1/admin/whitelist/entries", store.AdmissionManualAdd{ClientRequestID: "admission-test", GameID: "NewPlayer", ExpectedUUID: id, QQ: "123456789", Reason: "管理员核对后添加", IdentityConfirmed: true, QQMemberConfirmed: true}, 200)
	h := map[string]string{"Authorization": "Bearer " + admissionTestGateway}
	sync := gamequeue.Request{Op: "sync", Epoch: 1, Seq: 1, Instance: id, Healthy: map[string]bool{"amiya": true}}
	if socialDataV2(admissionRaw(t, f, gateway, sync, h, 200))["NetworkEnabled"] != true {
		t.Fatal("no gateway negotiation")
	}
	decision := gamequeue.Request{Op: "decide", Instance: id, ID: id, Conn: conn, Name: "NewPlayer", Target: "amiya"}
	if d := socialDataV2(admissionRaw(t, f, gateway, decision, h, 200)); d["State"] != "JOINING" {
		t.Fatal(d)
	}
	sync.Live = []gamequeue.Presence{{ID: id, Conn: conn, Node: "amiya"}}
	sync.Samples = map[string]gamequeue.NetworkSample{conn: {Ping: 42, Peer: "203.0.113.5"}}
	sync.Seq++
	admissionRaw(t, f, gateway, sync, h, 200)
	f.app.Core.Connect("amiya", func(context.Context, string, any) error { return nil })
	raw, _ := json.Marshal(map[string]any{"players": []map[string]string{{"playerUuid": id, "gameId": "NewPlayer", "sessionEpoch": "session-1"}}})
	f.app.Core.SetPresence("amiya", raw)
	live, err := f.app.Core.Player("", id)
	if err != nil || !live.Online {
		t.Fatal("presence")
	}
	auth := map[string]string{"X-Deuterium-Player": id, "Authorization": "Bearer " + f.app.keySession(live), "X-Real-IP": "2001:db8::20"}
	// Untrusted forward headers on the loopback test connection cannot inject client IPs.
	admissionRaw(t, f, "/api/v1/game/keybindings/sync", store.KeySync{PlayerUUID: id}, auth, 200)
	f.app.Config.TrustedProxyCIDRs = []string{"127.0.0.1/32"}
	for range 2 {
		admissionRaw(t, f, "/api/v1/game/keybindings/sync", store.KeySync{PlayerUUID: id}, auth, 200)
	}
	admissionRaw(t, f, "/api/v1/game/network", map[string]int{"fps": 33}, nil, 401)
	req, _ := http.NewRequest("POST", f.http.URL+"/api/v1/game/network", strings.NewReader(`{"fps":94,"route":"suqian"}`))
	req.Header.Set("Content-Type", "application/json")
	for k, v := range auth {
		req.Header.Set(k, v)
	}
	res, err := f.http.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != 204 {
		t.Fatal(res.Status)
	}
	overview := socialDataV2(f.request(t, "Alice", "GET", "/api/v1/admin/game-admission", nil, 200))
	metrics, ok := overview["Network"].(map[string]any)
	if !ok {
		t.Fatal("missing live network summary")
	}
	fields, ok := metrics[id].(map[string]any)
	if !ok {
		t.Fatal("missing player metrics")
	}
	if fields["Ping"] != float64(42) || fields["FPS"] != float64(94) || fields["Route"] != "suqian" {
		t.Fatal(fields)
	}
	encoded, _ := json.Marshal(overview)
	if strings.Contains(string(encoded), "203.0.113.") || strings.Contains(string(encoded), "2001:db8") || strings.Contains(string(encoded), conn) {
		t.Fatal("leaked private data")
	}
	var snapshot string
	if err = f.store.DB.QueryRow("SELECT snapshot FROM game_admission_runtime WHERE cluster_id=1").Scan(&snapshot); err != nil || strings.Contains(snapshot, "203.0.113.") {
		t.Fatal("queue stored address", err)
	}
	var history []any
	for range 60 {
		history = f.request(t, "Alice", "GET", path, nil, 200)["data"].([]any)
		if len(history) == 1 && history[0].(map[string]any)["current"] == true && len(history[0].(map[string]any)) == 4 {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if len(history) != 1 || history[0].(map[string]any)["current"] != true || history[0].(map[string]any)["https"] != "2001:db8::20" || history[0].(map[string]any)["game"] != "203.0.113.5" {
		t.Fatal(history)
	}
	for _, kind := range []string{"game", "https"} {
		if _, err := f.store.DB.Exec("INSERT INTO player_network_logins VALUES(?,?,?,?,?,?)", other, other, kind, "203.0.113.5", "Guest", time.Now().UnixMilli()); err != nil {
			t.Fatal(err)
		}
	}
	shared := func(ip string) []any {
		return socialDataV2(f.request(t, "Alice", "POST", path+"/shared", map[string]string{"address": ip}, 200))["items"].([]any)
	}
	if got := shared("203.0.113.5"); len(got) != 1 || got[0].(map[string]any)["count"] != float64(1) {
		t.Fatal(got)
	}
	if len(shared("203.0.113.6")) != 0 {
		t.Fatal("prefix collision")
	}
	var checks int
	if err := f.store.DB.QueryRow("SELECT COUNT(*) FROM audit_events_next WHERE actor_id=? AND action='player.network.shared' AND resource_id=?", f.users["Alice"].ID, id).Scan(&checks); err != nil || checks != 2 {
		t.Fatal(checks, err)
	}
	if _, err := f.store.DB.Exec("UPDATE player_network_logins SET observed_ms=0"); err != nil {
		t.Fatal(err)
	}
	if len(f.request(t, "Alice", "GET", path, nil, 200)["data"].([]any)) != 0 || len(shared("203.0.113.5")) != 0 {
		t.Fatal("expired rows visible")
	}
}
