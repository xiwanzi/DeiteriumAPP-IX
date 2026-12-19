//go:build integration

package httpapi

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestDailyGateWaitsForDeliveryAndReopens(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("D9_BACKUP_STATE", dir)
	f := newSocialFixtureV2(t)
	check := func(want string) {
		t.Helper()
		r, e := f.http.Client().Get(f.http.URL + "/internal/d9-gate")
		if e != nil {
			t.Fatal(e)
		}
		defer r.Body.Close()
		data, e := io.ReadAll(r.Body)
		if e != nil || r.StatusCode != 200 || string(data) != want {
			t.Fatalf("gate %d %q, want %q (%v)", r.StatusCode, data, want, e)
		}
	}
	check("open")
	_, err := f.store.DB.Exec("INSERT INTO supply_deliveries(id,order_id,ordinal,player_uuid,reward_json,state,created_at,updated_at) VALUES('qa','order',1,?,'{}','ISSUING',UTC_TIMESTAMP(6),UTC_TIMESTAMP(6))", f.users["Alice"].ServerUUID)
	if err != nil {
		t.Fatal(err)
	}
	gate, _ := json.Marshal(map[string]any{"id": "qa-full", "until": time.Now().Add(10 * time.Minute).Unix()})
	name := filepath.Join(dir, "gate.json")
	if err = os.WriteFile(name, gate, 0600); err != nil {
		t.Fatal(err)
	}
	check("draining")
	for _, path := range []string{"/bridge/v1/admission/check", "/bridge/v1/supply/draw", "/api/v1/admin/backups/players/restore"} {
		r, e := f.http.Client().Post(f.http.URL+path, "application/json", nil)
		if e != nil {
			t.Fatal(e)
		}
		r.Body.Close()
		if r.StatusCode != http.StatusServiceUnavailable {
			t.Fatalf("%s not gated (%d)", path, r.StatusCode)
		}
	}
	if _, err = f.store.DB.Exec("UPDATE supply_deliveries SET state='DONE' WHERE id='qa'"); err != nil {
		t.Fatal(err)
	}
	func() {
		dailyInFlight.Add(1)
		defer dailyInFlight.Add(-1)
		check("draining")
	}()
	check("qa-full")
	if err = os.Remove(name); err != nil {
		t.Fatal(err)
	}
	check("open")
}
