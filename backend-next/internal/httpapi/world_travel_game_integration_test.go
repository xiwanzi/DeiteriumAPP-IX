//go:build integration

package httpapi

import (
	"bytes"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/config"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/identity"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

func TestWorldTravelGame(t *testing.T) {
	dir := os.Getenv("D9_TRAVEL_QA")
	if dir == "" {
		t.Skip("requires local game fixture")
	}
	for k, v := range map[string]string{"ENDPOINT": "https://cn-nb2.rains3.com", "REGION": "qa", "BUCKET": "qa-travel", "PREFIX": "qa/", "ACCESS_KEY": "local", "SECRET_KEY": "local"} {
		t.Setenv("DEUTERIUM_S3_"+k, v)
	}
	f := admissionFixture(t)
	prev := http.DefaultTransport
	http.DefaultTransport = &travelOSSFixture{next: prev}
	defer func() { http.DefaultTransport = prev }()
	token := identity.Secret()
	f.app.Config.Nodes = []config.Node{{ID: "amiya", TokenSHA256: store.Digest([]byte(token))}}
	file := filepath.Join(dir, "local.txt")
	if err := os.WriteFile(file, []byte(f.http.URL+"\n"+token), 0600); err != nil {
		t.Fatal(err)
	}
	defer os.Remove(file)
	photo, err := os.ReadFile(filepath.Join(dir, "photo.png"))
	if err != nil {
		t.Fatal(err)
	}
	const endpoint = "/api/v1/admin/travel"
	deadline := time.Now().Add(125 * time.Second)
	marked := false
	for time.Now().Before(deadline) {
		if _, e := os.Stat(filepath.Join(dir, "pass.txt")); e == nil && marked {
			return
		}
		if _, e := os.Stat(filepath.Join(dir, "stop.txt")); e == nil {
			t.Fatal("client stopped")
		}
		if !marked {
			rows := socialDataV2(f.request(t, "Alice", "GET", endpoint, nil, 200))["items"].([]any)
			if len(rows) > 0 {
				row := rows[0].(map[string]any)
				p := row["pose"].(map[string]any)
				if row["image"] != "" || row["state"] != "HIDDEN" || p["yaw"] != -143.25 || p["pitch"] != 22.75 || p["x"] != 1.375 || p["z"] != 1.625 {
					t.Fatal("pose did not match", p)
				}
				t.Log("Game command arrived as hidden, image-less draft with exact view angles")
				req, _ := http.NewRequest("PUT", f.http.URL+endpoint+"/wharf/image?revision=1", bytes.NewReader(photo))
				req.Header.Set("Authorization", "Bearer "+f.tokens["Alice"])
				req.Header.Set("Content-Type", "image/png")
				res, err := f.http.Client().Do(req)
				if err != nil {
					t.Fatal(err)
				}
				res.Body.Close()
				if res.StatusCode != 200 {
					t.Fatal(res.StatusCode)
				}
				f.request(t, "Alice", "POST", endpoint+"/wharf", map[string]any{"revision": 2, "name": "樱花庭院", "group": "PLAYER", "author": "青屿", "state": "OPEN"}, 200)
				t.Log("Photo read back via test S3 transport, enabled in admin API")
				if err = os.WriteFile(filepath.Join(dir, "open.txt"), []byte("open"), 0600); err != nil {
					t.Fatal(err)
				}
				marked = true
			}
		}
		time.Sleep(250 * time.Millisecond)
	}
	t.Fatal("No return proof")
}

// Keep this specific test endpoint on the local in-memory transport even with real DNS available.
func localTravelHost(host string) bool {
	return host == "qa-travel.cn-nb2.rains3.com" || strings.HasSuffix(host, ".storage.invalid")
}
