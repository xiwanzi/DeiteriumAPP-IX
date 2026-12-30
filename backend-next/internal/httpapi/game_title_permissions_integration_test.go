//go:build integration

package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/config"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/identity"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

func TestGameTitleStructuredReconciliation(t *testing.T) {
	f := newSocialFixtureV2(t)
	if _, e := f.store.DB.Exec("INSERT INTO identity_permissions VALUES(?,'platform.admin')", f.users["Alice"].ID); e != nil {
		t.Fatal(e)
	}
	add := func(name, display string) string {
		result := socialDataV2(f.request(t, "Alice", "POST", "/api/v1/admin/titles", store.GameTitleChange{
			InternalID: name, DisplayName: display, ClientRequestID: "new-" + name, Status: "PUBLISHED", Public: true}, 200))
		return result["id"].(string)
	}
	earlier := add("tester", "测试员")
	pioneer := add("pioneer", "拓荒者")
	other := add("other", "引路人")
	ctx := context.Background()
	cat, e := f.store.GameTitles(ctx, false)
	if e != nil {
		t.Fatal(e)
	}
	uid := f.users["Bob"].ServerUUID
	key := identity.Secret()
	cfg := f.app.Config
	cfg.Nodes = []config.Node{{ID: "amiya", Chat: true, TokenSHA256: store.Digest([]byte(key))}, {ID: "odyssey", Chat: true, TokenSHA256: store.Digest([]byte(key))}}
	f.app.Config = cfg
	node, epoch, name := "", "", "Bob"
	enter := func(server, session string) {
		if node != "" {
			f.app.Core.Disconnect(node)
		}
		node, epoch = server, session
		f.app.Core.Connect(node, func(context.Context, string, any) error { return nil })
		raw, _ := json.Marshal(map[string]any{"players": []map[string]string{{"sessionEpoch": session, "gameId": name, "playerUuid": uid}}})
		f.app.Core.SetPresence(node, raw)
	}
	post := func(body map[string]any, want int, label string) {
		t.Helper()
		method := "state"
		if body["titleId"] != nil {
			method = "select"
		}
		data, _ := json.MarshalIndent(body, " ", "    ") // order and layout deliberately differ from Core
		req, err := http.NewRequest("POST", f.http.URL+"/bridge/v1/game-chat/titles/"+method, bytes.NewReader(data))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json; charset=UTF-8")
		req.Header.Set("Authorization", "Bearer "+key)
		req.Header.Set("X-Deuterium-Node-ID", node)
		resp, err := f.http.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		msg, _ := io.ReadAll(resp.Body)
		if resp.StatusCode != want {
			t.Fatalf("%s: http %d want %d", label, resp.StatusCode, want)
		}
		if want == 409 && bytes.HasPrefix([]byte(label), []byte("wait")) &&
			(!bytes.Contains(msg, []byte("TITLE_PERMISSIONS_PENDING")) || resp.Header.Get("Retry-After") != "2" || resp.Header.Get("Cache-Control") != "no-store") {
			t.Fatalf("%s: not a typed retryable response", label)
		}
	}
	d := store.DefaultTitleID
	all := []string{d, pioneer, earlier}
	missing := []string{earlier, d}
	report := func(seq int, ready bool, granted, denied []string) map[string]any {
		return map[string]any{"playerUuid": uid, "catalogRevision": cat.Revision, "sessionEpoch": epoch,
			"permissions": map[string]any{"granted": granted, "ready": ready, "sequence": seq, "denied": denied}}
	}
	choose := func(seq int, id, request string, version int) map[string]any {
		x := report(seq, true, all, nil)
		x["titleId"], x["clientRequestId"], x["expectedVersion"] = id, request, version
		return x
	}
	assertState := func(id string, version, count, choices int, label string) {
		t.Helper()
		var title string
		var v, n, c int
		e := f.store.DB.QueryRow(`SELECT p.title_id,p.version,g.report_count,
            (SELECT COUNT(*) FROM game_title_history h WHERE h.player_uuid=p.player_uuid)
            FROM game_title_players p JOIN game_title_permission_checks g ON g.player_uuid=p.player_uuid
            WHERE p.player_uuid=?`, uid).Scan(&title, &v, &n, &c)
		if e != nil || title != id || v != version || n != count || c != choices {
			t.Fatalf("%s: version=%d, missing=%d, choices=%d, error=%v", label, v, n, c, e)
		}
	}
	enter("amiya", "first")
	post(report(1, true, all, nil), 200, "new player")
	post(choose(2, earlier, "earlier", 1), 200, "earlier choice")
	post(choose(3, pioneer, "pioneer", 2), 200, "permanent pioneer")
	assertState(pioneer, 3, 0, 2, "initial selections")
	old := report(4, true, missing, nil)
	enter("amiya", "second")
	post(old, 401, "stale epoch")
	post(report(1, false, nil, nil), 409, "wait not loaded")
	post(report(2, true, nil, nil), 409, "wait empty")
	assertState(pioneer, 3, 0, 2, "unloaded not counted")
	post(report(3, true, missing, nil), 409, "wait first absent")
	post(report(4, true, []string{d, earlier, earlier}, nil), 409, "wait canonical reordered permissions")
	assertState(pioneer, 3, 2, 2, "stable context")
	post(report(2, true, missing, []string{pioneer}), 409, "old sequence")
	post(report(5, true, all, nil), 200, "grant recovered")
	assertState(pioneer, 3, 0, 2, "recovered")
	post(report(6, true, missing, nil), 409, "wait new streak")
	post(report(7, true, []string{d, earlier, other}, nil), 409, "wait changed grants")
	assertState(pioneer, 3, 1, 2, "permission change")
	post(report(8, true, []string{d, earlier, other}, nil), 409, "wait too soon")
	name = "Renamed"
	enter("odyssey", "third")
	post(report(1, true, missing, nil), 409, "wait transfer")
	assertState(pioneer, 3, 1, 2, "transfer reset")
	post(choose(2, earlier, "switch", 3), 200, "manual during guard")
	post(choose(3, pioneer, "rewear", 4), 200, "manual restore")
	replay := choose(2, earlier, "switch", 3)
	replay["permissions"] = map[string]any{"granted": missing, "ready": true, "sequence": 2}
	post(replay, 200, "idempotent older choice")
	assertState(pioneer, 5, 0, 4, "manual replay cannot revert")
	var savedName string
	if f.store.DB.QueryRow("SELECT game_id FROM game_title_players WHERE player_uuid=?", uid).Scan(&savedName) != nil || savedName != name {
		t.Fatal("name did not update")
	}
	post(report(4, true, missing, []string{pioneer}), 200, "explicit revocation")
	assertState(earlier, 6, 0, 4, "authorized history restored")
	post(choose(5, pioneer, "third-choice", 6), 200, "choose after fresh grant")
	post(report(6, true, missing, nil), 409, "wait before gap")
	if _, e = f.store.DB.Exec("UPDATE game_title_permission_checks SET missing_since=UTC_TIMESTAMP(6)-INTERVAL 15 SECOND,last_missing=UTC_TIMESTAMP(6)-INTERVAL 8 SECOND,report_count=2 WHERE player_uuid=?", uid); e != nil {
		t.Fatal(e)
	}
	post(report(7, true, missing, nil), 409, "wait gap reset")
	assertState(pioneer, 7, 1, 5, "over seven seconds")
	// Restart the Go service with the same database. No clock adjustment.
	f.http.Close()
	f.app.Close()
	f.app = New(f.store, cfg)
	f.http = httptest.NewServer(f.app.Handler())
	f.app.Config.PublicOrigin = f.http.URL
	enter("odyssey", "third")
	post(report(8, true, missing, nil), 409, "wait restart")
	assertState(pioneer, 7, 2, 5, "persisted across service restart")
	post(report(9, true, all, nil), 200, "clear before timed check")
	start := time.Now()
	post(report(10, true, missing, nil), 409, "wait 0 s")
	time.Sleep(5050 * time.Millisecond)
	post(report(11, true, missing, nil), 409, "wait 5 s")
	time.Sleep(5050 * time.Millisecond)
	post(report(12, true, missing, nil), 200, "10 s confirmed")
	t.Logf("three real reports in %s", time.Since(start).Round(time.Millisecond))
	assertState(earlier, 8, 0, 5, "sustained fallback")
	post(report(13, true, all, nil), 200, "no automatic re-equip")
	post(choose(14, pioneer, "reapply", 8), 200, "manual re-equip")
	post(report(15, true, missing, nil), 409, "wait before withdrawal")
	change := store.GameTitleChange{ClientRequestID: "withdraw-pioneer", ExpectedVersion: 1, InternalID: "pioneer", DisplayName: "拓荒者", Status: "DISABLED", Public: true}
	if _, e = f.store.ChangeGameTitle(ctx, f.users["Alice"].ID, pioneer, change); e != nil {
		t.Fatal(e)
	}
	post(report(16, true, all, nil), 409, "old catalog")
	cat, e = f.store.GameTitles(ctx, false)
	if e != nil {
		t.Fatal(e)
	}
	post(report(17, true, all, nil), 200, "withdrawal overrides stale grant")
	assertState(earlier, 10, 0, 6, "catalog fallback")
	post(choose(18, pioneer, "cannot-wear", 10), 401, "cannot wear withdrawn title")
	enter("amiya", "fourth")
	legacy := map[string]any{"sessionEpoch": epoch, "catalogRevision": cat.Revision, "playerUuid": uid, "allowedIds": []string{d}}
	post(legacy, 409, "wait legacy Core")
	legacy["allowedIds"] = missing
	post(legacy, 200, "legacy recovery")
	assertState(earlier, 10, 0, 6, "legacy guard recovered")
	if err := f.store.Migrate(ctx); err != nil {
		t.Fatal("repeated migration", err)
	}
}
