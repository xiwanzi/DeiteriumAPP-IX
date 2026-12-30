//go:build integration

package httpapi

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/gamequeue"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/identity"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

func legacyAdmissionSnapshot(t *testing.T) string {
	b, err := json.Marshal(gamequeue.New())
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestGameAdmissionRegistered(t *testing.T) {
	f := admissionFixture(t)
	const path = "/api/v1/admin/game-admission"
	const session = "/bridge/v1/admission/session"
	const id = admissionTestUUID
	const noAccount = "00000000-0000-4000-8000-000000000093"
	g := map[string]string{"Authorization": "Bearer " + admissionTestGateway}
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := f.store.DB.Exec(query, args...); err != nil {
			t.Fatal(err)
		}
	}
	check := func(uuid string, allowed bool) map[string]any {
		t.Helper()
		d := socialDataV2(admissionRaw(t, f, "/bridge/v1/admission/check", map[string]string{"uuid": uuid}, g, 200))
		if d["allowed"] != allowed || (allowed && (d["status"] != "ACTIVE" || d["version"].(float64) < 1)) {
			t.Fatal(d)
		}
		return d
	}
	send := func(q gamequeue.Request, want string) {
		t.Helper()
		d := socialDataV2(admissionRaw(t, f, session, q, g, 200))
		if d["State"] != want {
			t.Fatalf("%s want %s got %v", q.Op, want, d)
		}
	}
	sync := gamequeue.Request{Op: "sync", Instance: id, Epoch: 1, Seq: 1, Healthy: map[string]bool{"amiya": true}}
	// The first request in production reads a pre-switch snapshot.
	exec("UPDATE game_admission_runtime SET revision=1,snapshot=JSON_REMOVE(?, '$.Policy.AccessMode') WHERE cluster_id=1", legacyAdmissionSnapshot(t))
	if mode := socialDataV2(f.request(t, "Alice", "GET", path, nil, 200))["Policy"].(map[string]any)["AccessMode"]; mode != gamequeue.Whitelist {
		t.Fatal(mode)
	}
	send(sync, "OK")
	exec("UPDATE identities SET game_verified=FALSE,server_uuid=NULL,profile_uuid=? WHERE id=?", id, f.users["Bob"].ID)
	exec("INSERT INTO admission_entries(server_uuid,game_id,status,source,reason,version,created_at,updated_at) VALUES(?, 'Bob','REVOKED','MANUAL','old',7,NOW(),NOW()),(?, 'NewPlayer','ACTIVE','MANUAL','old',2,NOW(),NOW())", id, noAccount)
	if d := check(id, false); d["status"] != "REVOKED" || d["version"] != float64(7) {
		t.Fatal(d)
	}
	check(noAccount, true)
	rules := gamequeue.Defaults()
	rules.AccessMode = "open"
	edit := func(rev int64) gamequeue.Edit {
		return gamequeue.Edit{Action: "rules", Revision: rev, Rules: rules, Reason: "test"}
	}
	f.request(t, "Alice", "POST", path, edit(1), 400)
	rules.AccessMode = gamequeue.Registered
	rules.Paused = true
	f.request(t, "Bob", "POST", path, edit(1), 403)
	f.request(t, "Alice", "POST", path, edit(1), 200)
	f.request(t, "Alice", "POST", path, edit(1), 409)
	check(id, true)
	check(f.users["Carol"].ServerUUID, true)
	if d := check(noAccount, false); !strings.Contains(d["message"].(string), "官网") {
		t.Fatal(d)
	}
	var restarted gamequeue.Engine
	if d, err := restarted.Check(context.Background(), f.store.DB, id); err != nil || !d.Allowed {
		t.Fatal(d, err)
	}
	decide := gamequeue.Request{Op: "decide", ID: noAccount, Name: "Bob", Conn: id, Instance: id, Watch: store.Digest([]byte(identity.Secret()))}
	send(decide, "REVOKED")
	decide.ID = id
	send(decide, "PAUSED")
	sync.Seq++
	send(sync, "OK")
	view := func() map[string]any { return socialDataV2(f.request(t, "Alice", "GET", path, nil, 200)) }
	if view()["Waiting"] != float64(1) {
		t.Fatal("registered player lost queue position")
	}
	exec("UPDATE identities SET status='disabled' WHERE id=?", f.users["Bob"].ID)
	sync.Seq++
	send(sync, "OK")
	if view()["Waiting"] != float64(0) {
		t.Fatal("disabled player kept queue position")
	}
	send(decide, "REVOKED")
	exec("UPDATE identities SET status='deleted' WHERE id=?", f.users["Bob"].ID)
	check(id, false)
	exec("UPDATE identities SET status='active' WHERE id=?", f.users["Bob"].ID)
	exec("UPDATE identities SET server_uuid=? WHERE id=?", id, f.users["Carol"].ID)
	check(id, false)
	exec("UPDATE identities SET server_uuid=? WHERE id=?", f.users["Carol"].ServerUUID, f.users["Carol"].ID)
	send(decide, "PAUSED")
	rules.AccessMode = gamequeue.Whitelist
	f.request(t, "Alice", "POST", path, edit(2), 200)
	if view()["Waiting"] != float64(0) {
		t.Fatal("ineligible player kept queue position on switch")
	}
	check(noAccount, true)
	if d := check(id, false); d["version"] != float64(7) {
		t.Fatal(d)
	}
	rules.AccessMode = gamequeue.Registered
	rules.Paused = false
	f.request(t, "Alice", "POST", path, edit(3), 200)
	send(decide, "JOINING")
	pre := gamequeue.Request{Op: "pre", ID: id, Instance: id, Conn: id, Target: "amiya"}
	send(pre, "ALLOW")
	rules.AccessMode = gamequeue.Whitelist
	f.request(t, "Alice", "POST", path, edit(4), 200)
	send(pre, "DENY")
	send(decide, "REVOKED")
	// A stale browser changing only capacity must preserve registration mode.
	rules.AccessMode = gamequeue.Registered
	f.request(t, "Alice", "POST", path, edit(5), 200)
	rules.AccessMode = ""
	f.request(t, "Alice", "POST", path, edit(6), 200)
	check(id, true)
}
