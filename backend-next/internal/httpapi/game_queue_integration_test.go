//go:build integration

package httpapi

import (
	"context"
	"fmt"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/config"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/gamequeue"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/identity"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
	"testing"
)

func TestGameAdmissionPipeline(t *testing.T) {
	f := admissionFixture(t)
	path := "/api/v1/admin/game-admission"
	f.request(t, "Bob", "GET", path, nil, 403)
	f.request(t, "Alice", "POST", "/api/v1/admin/whitelist/entries", store.AdmissionManualAdd{ClientRequestID: "admission-test", GameID: "NewPlayer", ExpectedUUID: admissionTestUUID, QQ: "123456789", Reason: "管理员核对后添加", IdentityConfirmed: true, QQMemberConfirmed: true}, 200)
	g := map[string]string{"Authorization": "Bearer " + admissionTestGateway}
	reader := identity.Secret()
	watch := map[string]string{"Authorization": "Bearer " + reader}
	session := "/bridge/v1/admission/session"
	sync := gamequeue.Request{Op: "sync", Epoch: 1, Seq: 1, Instance: admissionTestUUID, Healthy: map[string]bool{"amiya": true}}
	admissionRaw(t, f, session, sync, watch, 401)
	admissionRaw(t, f, session, sync, g, 200)
	rules := gamequeue.Defaults()
	rules.Paused = true
	f.request(t, "Alice", "POST", path, gamequeue.Edit{Action: "rules", Revision: 1, Rules: rules}, 200)
	decide := gamequeue.Request{Op: "decide", ID: admissionTestUUID, Name: "NewPlayer", Conn: admissionTestUUID, Instance: admissionTestUUID, Watch: store.Digest([]byte(reader))}
	if d := socialDataV2(admissionRaw(t, f, session, decide, g, 200)); d["State"] != "PAUSED" {
		t.Fatal(d)
	}
	var restarted gamequeue.Engine
	view, e := restarted.Run(context.Background(), f.store.DB, "view", gamequeue.Request{}, nil, "")
	if e != nil || view.(gamequeue.Overview).Waiting != 1 {
		t.Fatal(view, e)
	}
	f.request(t, "Alice", "POST", path, gamequeue.Edit{Action: "rules", Revision: 1, Rules: rules}, 409)
	rules.Paused = false
	f.request(t, "Alice", "POST", path, gamequeue.Edit{Action: "rules", Revision: 2, Rules: rules}, 200)
	sync.Seq = 2
	admissionRaw(t, f, session, sync, g, 200)
	if d := socialDataV2(admissionRaw(t, f, "/api/v1/game-queue/status", nil, watch, 200)); d["State"] != "OFFERED" {
		t.Fatal(d)
	}
	if d := socialDataV2(admissionRaw(t, f, session, decide, g, 200)); d["State"] != "JOINING" || d["Target"] != "amiya" {
		t.Fatal(d)
	}
	admissionRaw(t, f, "/api/v1/game-queue/cancel", nil, watch, 200)
	if d := socialDataV2(f.request(t, "Alice", "GET", path, nil, 200)); d["Used"] != float64(1) {
		t.Fatal(d)
	}
	// Both game services and the gateway must agree before the final handoff.
	nodeSecret := identity.Secret()
	f.app.Config.Nodes = []config.Node{{ID: "amiya", TokenSHA256: store.Digest([]byte(nodeSecret))}, {ID: "mek", TokenSHA256: store.Digest([]byte(nodeSecret))}}
	headers := map[string]string{"X-Deuterium-Node-ID": "mek", "Authorization": "Bearer " + nodeSecret}
	node := "/bridge/v1/admission/node"
	verify := func(endpoint string, q gamequeue.Request, h map[string]string, state string) {
		t.Helper()
		if d := socialDataV2(admissionRaw(t, f, endpoint, q, h, 200)); d["State"] != state {
			t.Fatalf("expected %s on %s, got %v", state, q.Op, d)
		}
	}
	sync.Seq++
	sync.Healthy["mek"] = true
	sync.Live = []gamequeue.Presence{{ID: decide.ID, Conn: decide.Conn, Node: "amiya"}}
	verify(session, sync, g, "OK")
	pulse := gamequeue.Request{Op: "pulse"}
	admissionRaw(t, f, node, pulse, watch, 401)
	verify(node, pulse, headers, "OK")
	request := gamequeue.Request{Op: "reserve", ID: decide.ID, Target: "mek", Trip: admissionTestUUID}
	verify(node, request, headers, "DENY")
	headers["X-Deuterium-Node-ID"] = "amiya"
	verify(node, request, headers, "ALLOW")
	pre := gamequeue.Request{Op: "pre", Instance: sync.Instance, ID: decide.ID, Conn: decide.Conn, Target: "mek"}
	verify(session, pre, g, "DENY")
	request.Op = "commit"
	verify(node, request, headers, "ALLOW")
	verify(session, pre, g, "ALLOW")
	request.Op = "cancel"
	verify(node, request, headers, "OK")
	sync.Seq++
	sync.Live[0].Node = "mek"
	verify(session, sync, g, "OK")
	grant := gamequeue.Edit{Action: "grant", Revision: 3, ID: admissionTestUUID, Grant: gamequeue.Grant{Name: "NewPlayer", Total: true, Research: true, Warzone: true}}
	bad := grant
	bad.ID = "00000000-0000-4000-8000-000000000092"
	f.request(t, "Alice", "POST", path, bad, 400)
	d := socialDataV2(f.request(t, "Alice", "POST", path, grant, 200))
	if d["Online"] != float64(1) || d["Used"] != float64(0) || d["Bypass"] != float64(1) {
		t.Fatal(d)
	}
	pre.Op = "drop"
	pre.Reason = "quit"
	verify(session, pre, g, "OK")
	if d := socialDataV2(f.request(t, "Alice", "GET", path, nil, 200)); d["Online"] != float64(0) || d["Grace"] != float64(0) {
		t.Fatal(d)
	}
}

func TestGameAdmissionConcurrentLastSeat(t *testing.T) {
	f := admissionFixture(t)
	var engine gamequeue.Engine
	ctx := context.Background()
	_, err := engine.Run(ctx, f.store.DB, "gateway", gamequeue.Request{Op: "sync", Instance: "gateway", Seq: 1, Epoch: 1, Healthy: map[string]bool{"amiya": true}}, nil, "")
	if err != nil {
		t.Fatal(err)
	}
	rules := gamequeue.Defaults()
	rules.Total = 1
	_, err = engine.Run(ctx, f.store.DB, "admin", gamequeue.Request{}, &gamequeue.Edit{Action: "rules", Revision: 1, Rules: rules}, "admin")
	if err != nil {
		t.Fatal(err)
	}
	for i := range 100 {
		id := fmt.Sprintf("00000000-0000-4000-8000-%012d", i)
		if _, err := f.store.DB.Exec("INSERT INTO admission_entries(server_uuid,game_id,status,source,reason,created_at,updated_at) VALUES(?,?,'ACTIVE','MANUAL','test',NOW(),NOW())", id, fmt.Sprint(i)); err != nil {
			t.Fatal(err)
		}
	}
	errs := make(chan error, 100)
	start := make(chan struct{})
	for i := range 100 {
		go func() {
			id := fmt.Sprintf("00000000-0000-4000-8000-%012d", i)
			<-start
			_, e := engine.Run(ctx, f.store.DB, "gateway", gamequeue.Request{Instance: "gateway", Op: "decide", ID: id, Conn: "c" + id, Watch: "w" + id}, nil, "")
			errs <- e
		}()
	}
	close(start)
	for range 100 {
		if err := <-errs; err != nil {
			t.Error(err)
		}
	}
	var restored gamequeue.Engine
	v, e := restored.Run(ctx, f.store.DB, "view", gamequeue.Request{}, nil, "")
	if e != nil {
		t.Fatal(e)
	}
	got := v.(gamequeue.Overview)
	if got.Loading != 1 || got.Waiting != 99 || got.Used != 1 {
		t.Fatalf("loading=%d waiting=%d used=%d", got.Loading, got.Waiting, got.Used)
	}
}
