//go:build integration

package httpapi

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/config"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

// Explicit opt-in. The local game harness obtains the httptest URL from a private test directory.
// Only an ephemeral schema and simulated accounts participate.
func TestVehicleFleetGameRoundTrip(t *testing.T) {
	file := os.Getenv("IX_FLEET_LAB_FILE")
	if file == "" {
		t.Skip("needs the RC8 game lab")
	}
	token := os.Getenv("DEUTERIUM_VEHICLE_TOKEN")
	if len(token) < 32 {
		t.Fatal("missing temporary token")
	}
	f := newSocialFixtureV2(t)
	f.app.Config.Nodes = []config.Node{{ID: "race", VehicleTokenSHA256: store.Digest([]byte(token))}}
	if e := f.store.Grant(context.Background(), f.users["Alice"].ID, "platform.admin"); e != nil {
		t.Fatal(e)
	}
	if e := os.WriteFile(file, []byte(f.http.URL+"/bridge/v1/vehicles/exchange"), 0600); e != nil {
		t.Fatal(e)
	}
	defer os.Remove(file)
	if os.Getenv("IX_FLEET_MEASURE") == "1" {
		for i := 0; i < 270; i++ {
			if _, err := os.Stat(file + ".stop"); err == nil {
				break
			}
			time.Sleep(time.Second)
		}
		var vehicles int
		if err := f.store.DB.QueryRow("SELECT COUNT(*) FROM vehicle_fleet WHERE node_id='race'").Scan(&vehicles); err != nil || vehicles < 10 {
			t.Fatalf("missing fleet %d %v", vehicles, err)
		}
		t.Logf("real backend received %d lab vehicle IDs", vehicles)
		return
	}
	const base = "/api/v1/admin/vehicles"
	until := time.Now().Add(220 * time.Second)
	var path string
	for path == "" {
		if time.Now().After(until) {
			t.Fatal("no vehicle received")
		}
		time.Sleep(500 * time.Millisecond)
		rows := socialDataV2(f.request(t, "Alice", "GET", base+"?q=83520", nil, 200))["items"].([]any)
		if len(rows) > 0 {
			v := rows[0].(map[string]any)
			if v["state"] != "parked" {
				continue
			}
			if v["player"] != "DriverIX" || v["node"] != "race" {
				t.Fatal("identity mismatch")
			}
			path = base + "/race/" + v["world"].(string) + "/" + v["id"].(string)
		}
	}
	var all []any
	for i := 0; i < 80; i++ {
		all = socialDataV2(f.request(t, "Alice", "GET", base, nil, 200))["items"].([]any)
		if len(all) == 19 {
			break
		}
		time.Sleep(250 * time.Millisecond)
	}
	if len(all) != 19 {
		t.Fatalf("expected 19 synchronized models, received %d", len(all))
	}
	for _, row := range all {
		info := row.(map[string]any)
		itemPath := base + "/race/" + info["world"].(string) + "/" + info["id"].(string)
		detail := socialDataV2(f.request(t, "Alice", "GET", itemPath, nil, 200))["item"].(map[string]any)
		if len(detail["controls"].([]any)) < 40 {
			t.Fatal("missing model controls", info["model"])
		}
		if info["model"] == "bmw_m4_g82:m4" {
			body, _ := json.Marshal(detail["controls"])
			if err := os.WriteFile(file+".catalog", body, 0600); err != nil {
				t.Fatal(err)
			}
		}
	}
	t.Log("19 vehicles and their tuning definitions received")
	read := func() map[string]any {
		return socialDataV2(f.request(t, "Alice", "GET", path, nil, 200))["item"].(map[string]any)
	}
	for i, op := range []string{"key", "tune", "pack", "tune", "key"} {
		v := read()
		if len(v["controls"].([]any)) < 45 {
			t.Fatal("incomplete parameter catalog")
		}
		if i >= 3 && v["state"] != "stored" {
			t.Fatal("not stored", v["state"])
		}
		request := store.VehicleOperation{ID: "261f4255-05b9-4d5b-bb62-97a3a94a000" + string(rune('1'+i)), Version: v["version"].(string), Action: op, Reason: "本地车库联调"}
		if op == "tune" {
			request.Changes = map[string]float64{"topSpeed": 136}
			if i == 3 {
				request.Changes["topSpeed"] = 118
			}
		}
		f.request(t, "Alice", "POST", path+"/operations", request, 200)
		f.request(t, "Alice", "POST", path+"/operations", request, 200)
		completed := false
		for attempt := 0; attempt < 65 && !completed; attempt++ {
			time.Sleep(250 * time.Millisecond)
			for _, x := range read()["history"].([]any) {
				h := x.(map[string]any)
				if h["id"] != request.ID {
					continue
				}
				if h["stage"] == "DONE" {
					t.Logf("%s %s", op, h["message"])
					completed = true
					break
				}
				if !strings.Contains("QUEUED CLAIMED", h["stage"].(string)) {
					t.Fatal(op, h["stage"], h["message"])
				}
			}
		}
		if !completed {
			t.Fatal("no receipt", op)
		}
	}
}
