//go:build integration

package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

func TestRecoveryWebAndMailbox(t *testing.T) {
	f := newSocialFixtureV2(t)
	dir := t.TempDir()
	t.Setenv("D9_BACKUP_STATE", dir)
	ctx := context.Background()
	endpoint := "/api/v1/admin/backups/daily"
	for _, permission := range []string{"backup.read", "backup.rollback", "backup.manage"} {
		if err := f.store.Grant(ctx, f.users["Alice"].ID, permission); err != nil {
			t.Fatal(err)
		}
	}
	q := recoveryInput{"job_" + strings.Repeat("f", 32), "example", "mek", strings.Repeat("3", 64), "test map", "MEK"}
	payload, _ := json.Marshal(recoveryStatus{Updated: time.Now(), FullEnabled: true, RestoreTargets: []string{"mek", "cluster"},
		Points: []recoveryPoint{{q.Batch, "world", q.Revision}}})
	if err := os.WriteFile(filepath.Join(dir, "status.json"), payload, 0600); err != nil {
		t.Fatal(err)
	}
	post := func(actor string, status int) {
		raw, _ := json.Marshal(q)
		req, _ := http.NewRequest("POST", f.http.URL+endpoint+"/restore", bytes.NewReader(raw))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Idempotency-Key", q.OperationID)
		req.Header.Set("Authorization", "Bearer "+f.tokens[actor])
		res, err := f.http.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if res.StatusCode != status {
			t.Fatalf("restore expected %d got %d", status, res.StatusCode)
		}
	}
	post("Bob", 403)
	post("Alice", 403)
	if _, err := f.store.DB.Exec("UPDATE backup_asset_states SET online_rollback_enabled=1 WHERE asset_key='world:mek'"); err != nil {
		t.Fatal(err)
	}
	if f.store.BackupGate(ctx, "domain:mek") == nil {
		t.Fatal("MEK inventory must remain disabled")
	}
	show := socialDataV2(f.request(t, "Alice", "GET", endpoint, nil, 200))
	if names := show["restoreTargets"].([]any); len(names) != 1 || names[0] != "mek" {
		t.Fatal(names)
	}
	q.Revision = strings.Repeat("4", 64)
	post("Alice", 409)
	q.Revision = strings.Repeat("3", 64)
	post("Alice", 200)
	var req dailyRequest
	if dailyRead(dir, "request", &req) != nil || req.Operator != "Alice" || req.Action != "restore" || req.Part != "mek" || req.Revision != q.Revision || !playerRecoveryBusy() {
		t.Fatal(req)
	}
	post("Alice", 409)
	check := func(status int) {
		resp, err := f.http.Client().Get(f.http.URL + "/internal/d9-confirm-restore")
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		if resp.StatusCode != status {
			t.Fatalf("authorization recheck: %d", resp.StatusCode)
		}
	}
	check(200)
	if _, err := f.store.DB.Exec("UPDATE backup_asset_states SET online_rollback_enabled=0 WHERE asset_key='world:mek'"); err != nil {
		t.Fatal(err)
	}
	check(409)
	if _, err := f.store.DB.Exec("UPDATE backup_asset_states SET online_rollback_enabled=1 WHERE asset_key='world:mek'"); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(dir, "request.json")); err != nil {
		t.Fatal(err)
	}
	post("Alice", 409)
}

func TestRecoveryOfflineInventoryPersistsAndUndo(t *testing.T) {
	f := newSocialFixtureV2(t)
	ctx := context.Background()
	db := f.store
	player := f.users["Bob"]
	if _, err := db.DB.Exec("UPDATE backup_asset_states SET online_rollback_enabled=1 WHERE asset_key='domain:survival'"); err != nil {
		t.Fatal(err)
	}
	snapshot := func(id, trigger, node string) {
		if _, err := db.AddBackupSnapshot(ctx, node, store.BackupSnapshotIndex{ID: id, PlayerUUID: player.ServerUUID, PlayerName: player.GameID, Domain: "survival",
			Trigger: trigger, Bytes: 640, SHA256: strings.Repeat("c", 64), Created: time.Now().UTC()}); err != nil {
			t.Fatal(err)
		}
	}
	history := "ps_" + strings.Repeat("a", 32)
	saved := "ps_" + strings.Repeat("b", 32)
	snapshot(history, "death", "amiya")
	makeOp := func(id, source string) store.BackupPlayerOperation {
		return store.BackupPlayerOperation{ID: id, Incident: "GM-QA", ActorID: f.users["Alice"].ID, ActorName: "Alice", Player: player.ServerUUID,
			Domain: "survival", Snapshot: source, Reason: "QA inventory restore"}
	}
	op := makeOp(newBackupUUID(), history)
	result, fresh, err := db.BeginBackupPlayerRestore(ctx, op, false)
	if err != nil || !fresh || result.Stage != "QUEUED_FOR_NEXT_LOGIN" {
		t.Fatal(err, result.Stage)
	}
	if _, again, err := db.BeginBackupPlayerRestore(ctx, op, false); err != nil || again {
		t.Fatal("duplicate queue", err)
	}
	snapshot(saved, "pre_rollback", "odyssey")
	receipt := store.BackupPlayerReceipt{Operation: op.ID, Player: op.Player, Stage: "SYNC_COMMITTED", PreID: saved, Receipt: "save-qa"}
	result, err = db.FinishBackupPlayerRestore(ctx, "odyssey", receipt)
	if err != nil || result.PreSnapshot == nil || *result.PreSnapshot != saved {
		t.Fatal("missing protection", err)
	}
	undo := makeOp(newBackupUUID(), saved)
	undo.Node = "amiya"
	result, fresh, err = db.BeginBackupPlayerRestore(ctx, undo, true)
	if err != nil || !fresh || result.Stage != "AWAITING_SYNC_PROOF" {
		t.Fatal("undo not awaiting proof", err)
	}
	if _, err = db.FinishBackupPlayerRestore(ctx, "amiya", store.BackupPlayerReceipt{Operation: undo.ID, Player: undo.Player, Stage: "SYNC_COMMITTED", PreID: saved, Receipt: "invalid"}); err == nil {
		t.Fatal("wrong server")
	}
	second := "ps_" + strings.Repeat("d", 32)
	snapshot(second, "pre_rollback", "amiya")
	_, err = db.FinishBackupPlayerRestore(ctx, "amiya", store.BackupPlayerReceipt{Operation: undo.ID, Player: undo.Player, Stage: "SYNC_COMMITTED", PreID: second, Receipt: "undo-qa"})
	if err != nil {
		t.Fatal(err)
	}
}
