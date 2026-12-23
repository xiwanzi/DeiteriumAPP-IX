//go:build integration

package httpapi

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/identity"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

// Optional, loopback-only real-game fixture. No test endpoint or credentials enter production.
func TestYSMGameIdentityFixture(t *testing.T) {
	output := os.Getenv("DEUTERIUM_YSM_GAME_FIXTURE")
	if output == "" {
		t.Skip("set DEUTERIUM_YSM_GAME_FIXTURE for isolated game acceptance")
	}
	f := mailSupportFixture(t)
	// OfflinePlayer UUIDs on a loopback test server. Bob only registered on the
	// website and never signed in to the community. Alice is a bound admin.
	profiles := map[string]string{"Alice": "10920508-d5d8-3eed-93d2-92f193afe7d7", "Bob": "faa5dca3-c3d4-354b-ae1b-dde9e5a14b3b"}
	for name, profile := range profiles {
		bound := name == "Alice"
		if _, err := f.store.DB.Exec("UPDATE identities SET profile_uuid=?,server_uuid=IF(?,?,NULL),game_verified=? WHERE id=?", profile, bound, profile, bound, f.users[name].ID); err != nil {
			t.Fatal(err)
		}
	}
	profiles["Rookie"] = "b2e9c5ef-d176-329f-a3c1-86cc82c0d59d"
	registerYSMProfile(t, f, "Rookie", profiles["Rookie"])
	if _, err := f.store.DB.Exec("DELETE FROM identity_sessions"); err != nil {
		t.Fatal(err)
	}
	secret := identity.Secret()
	f.app.Config.YSMIdentityTokenSHA256 = store.Digest([]byte(secret))
	var schema string
	if err := f.store.DB.QueryRow("SELECT DATABASE()").Scan(&schema); err != nil {
		t.Fatal(err)
	}
	payload, _ := json.Marshal(map[string]any{"origin": f.http.URL, "serviceToken": secret, "schema": schema, "profiles": profiles, "adminUserId": f.users["Alice"].ID})
	if err := os.MkdirAll(filepath.Dir(output), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(output, payload, 0600); err != nil {
		t.Fatal(err)
	}
	t.Log("Isolated website identity fixture ready")
	deadline := time.Now().Add(90 * time.Minute)
	for time.Now().Before(deadline) {
		if _, err := os.Stat(output + ".stop"); err == nil {
			return
		}
		time.Sleep(250 * time.Millisecond)
	}
	t.Fatal("fixture deadline reached")
}
