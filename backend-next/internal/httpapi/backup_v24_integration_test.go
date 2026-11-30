//go:build integration

package httpapi

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/config"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

func TestBackupV24InventoryIndexAndGates(t *testing.T) {
	f := newSocialFixtureV2(t)
	ctx := context.Background()
	const base = "/api/v1/admin/backups"
	f.request(t, "Alice", "GET", base+"/overview", nil, http.StatusForbidden)
	for _, permission := range []string{"backup.read", "backup.rollback"} {
		if err := f.store.Grant(ctx, f.users["Alice"].ID, permission); err != nil {
			t.Fatal(err)
		}
	}
	overview := socialDataV2(f.request(t, "Alice", "GET", base+"/overview", nil, http.StatusOK))
	for _, value := range overview["assets"].([]any) {
		if value.(map[string]any)["onlineRollbackEnabled"] != false {
			t.Fatal("migration enabled a rollback gate")
		}
	}
	const snapshot = "ps_0123456789abcdef0123456789abcdef"
	player := f.users["Bob"]
	if _, err := f.store.AddBackupSnapshot(ctx, "amiya", store.BackupSnapshotIndex{
		ID: snapshot, PlayerUUID: player.ServerUUID, PlayerName: player.GameID, Domain: "survival",
		Trigger: "death", Bytes: 640, SHA256: strings.Repeat("6", 64), Created: time.Now().UTC(),
	}); err != nil {
		t.Fatal(err)
	}
	result := socialDataV2(f.request(t, "Alice", "GET", base+"/players/snapshots?q=Bob&domain=survival", nil, http.StatusOK))
	players := result["players"].([]any)
	if len(players) != 1 {
		t.Fatalf("expected one player, got %v", players)
	}
	index := players[0].(map[string]any)["snapshots"].([]any)[0].(map[string]any)
	if index["snapshotId"] != snapshot || index["blobRelPath"] != nil || index["previewJson"] != nil {
		t.Fatalf("unexpected snapshot index %v", index)
	}
	body := map[string]string{"operationId": newBackupUUID(), "incidentId": "TEST", "playerUuid": player.ServerUUID,
		"domain": "survival", "sourceSnapshotId": snapshot, "reason": "compatibility"}
	gate := f.request(t, "Alice", "POST", base+"/players/restore", body, http.StatusForbidden)
	if gate["error"].(map[string]any)["code"] != "ROLLBACK_GATE_LOCKED" {
		t.Fatal("backup gate returned incorrect status", gate)
	}
	body["domain"] = "mek"
	domain := f.request(t, "Alice", "POST", base+"/players/restore", body, http.StatusForbidden)
	if domain["error"].(map[string]any)["code"] != "DOMAIN_ROLLBACK_DISABLED" {
		t.Fatal("MEK gate returned incorrect status", domain)
	}
}

func TestBackupV24AgentReportsAndRoleScope(t *testing.T) {
	f := newSocialFixtureV2(t)
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	token := "fixture-agent-token-not-in-use"
	f.app.Config.BackupAgents = []config.BackupAgent{
		{ID: "fixture-linux", Host: "linux", TokenSHA256: store.Digest([]byte(token))},
	}
	if err := f.store.Grant(ctx, f.users["Alice"].ID, "backup.read"); err != nil {
		t.Fatal(err)
	}
	link, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(f.http.URL, "http")+"/bridge/backup/v1/connect", &websocket.DialOptions{
		HTTPHeader: http.Header{"Authorization": {"Bearer " + token}, "X-Deuterium-Agent-ID": {"fixture-linux"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	defer link.CloseNow()
	roundtrip := func(event string, data any) string {
		t.Helper()
		if err := sendSocket(ctx, link, event, "fixture", data); err != nil {
			t.Fatal(err)
		}
		answer, err := readSocket(ctx, link)
		if err != nil {
			t.Fatal(err)
		}
		return string(answer.Payload)
	}
	if msg := roundtrip("agent.hello", map[string]int{"protocolVersion": 1}); !strings.Contains(msg, "heartbeatSeconds") {
		t.Fatal("invalid welcome", msg)
	}
	if msg := roundtrip("agent.heartbeat", store.BackupHeartbeat{
		OS: "Debian", Drive: "/", Total: 50 << 30, Free: 18 << 30,
	}); !strings.Contains(msg, "committed") {
		t.Fatal("heartbeat rejected", msg)
	}
	now := time.Now().UTC().Truncate(time.Millisecond)
	id := "a2f8bb9a2e3b88945c22d945a732d960"
	in := store.BackupRun{ID: "run_v24_linux_fixture", Batch: "b_20261130_180000", Asset: "db:linux-mariadb",
		Status: "SUCCEEDED", Source: "schedule", KopiaID: &id, LogicalBytes: 100,
		StartedAt: now.Add(-time.Second), FinishedAt: &now}
	if msg := roundtrip("agent.run.report", in); !strings.Contains(msg, "committed") {
		t.Fatal("SQL report rejected", msg)
	}
	in.Asset = "world:amiya"
	if msg := roundtrip("agent.run.report", in); !strings.Contains(msg, "rejected") {
		t.Fatal("linux agent was able to cross the Windows asset boundary", msg)
	}
	result := socialDataV2(f.request(t, "Alice", "GET", "/api/v1/admin/backups/runs?layer=L2_DB", nil, http.StatusOK))
	if len(result["items"].([]any)) != 1 || len(result["batches"].([]any)) != 1 {
		t.Fatal("accepted run is missing from the real API", result)
	}
}
