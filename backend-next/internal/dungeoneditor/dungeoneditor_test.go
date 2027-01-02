package dungeoneditor

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func TestNormalizeStageSceneMovesLegacySpawnToStartNode(t *testing.T) {
	raw := json.RawMessage(`{
		"orchestrationMode": "STAGE_ROUTES",
		"playerSpawnRef": "spawn_a",
		"checkpoints": {"initial_spawn": {"id": "initial_spawn", "pointRef": "spawn_b"}},
		"regions": {"template_bounds": {"id": "template_bounds", "type": "VOLUME", "min": {"x":0,"y":0,"z":0}, "max": {"x":10,"y":10,"z":10}}, "spawn_a": {"id": "spawn_a", "type": "POINT"}},
		"taskGraph": {"tasks": [], "edges": []},
		"sceneOrganization": {"entries": [{"key": "checkpoint:initial_spawn", "category": "checkpoint", "objectId": "initial_spawn"}, {"key": "region:spawn_a", "category": "region", "objectId": "spawn_a"}]}
	}`)
	canonical, obj, err := normalize(raw)
	if err != nil {
		t.Fatalf("normalize failed: %v", err)
	}
	if _, exists := obj["playerSpawnRef"]; exists {
		t.Fatal("playerSpawnRef should be stripped")
	}
	if _, exists := obj["checkpoints"]; exists {
		t.Fatal("checkpoints should be stripped")
	}
	graph := obj["taskGraph"].(map[string]any)
	start := graph["start"].(map[string]any)
	if start["spawnPointRef"] != "spawn_a" {
		t.Fatalf("expected spawn_a, got %v", start["spawnPointRef"])
	}
	if issues := localIssues("STAGE_ROUTES", obj); len(issues) != 0 {
		t.Fatalf("expected zero local issues, got %+v", issues)
	}
	if len(canonical) == 0 {
		t.Fatal("empty canonical json")
	}
}

func TestRetiredModeIsReadOnlyEvenForExistingReviews(t *testing.T) {
	for _, mode := range []string{"ENDLESS", "TOWER_ROGUELIKE", "STAGE_ROUTES"} {
		draft := Draft{Summary: Summary{Mode: mode}}
		if matchesDefinition(draft, map[string]any{"orchestrationMode": mode}) != (mode == "STAGE_ROUTES") {
			t.Fatalf("unexpected editable mode %s", mode)
		}
	}
}

func TestLocalIssuesValidatesEndlessAndStageRoutes(t *testing.T) {
	// Missing spawn point in STAGE_ROUTES
	_, stageObj, err := normalize(json.RawMessage(`{
		"orchestrationMode": "STAGE_ROUTES",
		"regions": {"template_bounds": {"type": "VOLUME", "min": {"x":0,"y":0,"z":0}, "max": {"x":5,"y":5,"z":5}}},
		"taskGraph": {"tasks": [], "edges": []}
	}`))
	if err != nil {
		t.Fatal(err)
	}
	issues := localIssues("STAGE_ROUTES", stageObj)
	if len(issues) != 1 || issues[0].Code != "START_POINT_INVALID" {
		t.Fatalf("expected START_POINT_INVALID, got %+v", issues)
	}

	// Valid ENDLESS definition
	_, endlessObj, err := normalize(json.RawMessage(`{
		"orchestrationMode": "ENDLESS",
		"regions": {
			"template_bounds": {"type": "VOLUME", "min": {"x":0,"y":0,"z":0}, "max": {"x":20,"y":20,"z":20}},
			"arena_1": {"type": "VOLUME", "min": {"x":1,"y":1,"z":1}, "max": {"x":18,"y":18,"z":18}},
			"spawn_1": {"type": "POINT"}
		},
		"entityPresets": {"mob_a": {"id": "mob_a", "entityType": "minecraft:zombie"}},
		"endless": {
			"schemaVersion": 1, "startLayer": 1, "prepareSeconds": 5, "autoAdvance": true, "healBetweenLayers": 0.5,
			"growth": {
				"level": {"mode": "LINEAR", "base": 1, "step": 1, "every": 1, "cap": 100},
				"health": {"mode": "LINEAR", "base": 1, "step": 0.1, "every": 1, "cap": 10},
				"shield": {"mode": "LINEAR", "base": 1, "step": 0.1, "every": 1, "cap": 10},
				"armor": {"mode": "LINEAR", "base": 1, "step": 0.1, "every": 1, "cap": 10},
				"defense": {"mode": "LINEAR", "base": 1, "step": 0.1, "every": 1, "cap": 10},
				"damage": {"mode": "LINEAR", "base": 1, "step": 0.1, "every": 1, "cap": 10},
				"count": {"mode": "LINEAR", "base": 1, "step": 0.5, "every": 2, "cap": 4}
			},
			"rooms": [{"id": "room_1", "name": "主厅", "from": 1, "to": 0, "arenaRef": "arena_1", "pointRef": "spawn_1"}],
			"rules": [{
				"id": "base_rule", "name": "基础层", "kind": "COMBAT", "from": 1, "to": 0, "every": 1, "priority": 0,
				"rounds": [{"id": "r1", "delayTicks": 0, "waves": [{"id": "w1", "delayTicks": 0, "spawns": [{"presetRef": "mob_a", "count": 2, "regionRef": ""}]}]}]
			}],
			"milestones": [],
			"exit": {"allowRetreat": true, "retreatEvery": 5, "keepRewardsOnFailure": false, "death": "FAIL", "disconnect": "SAVE"}
		}
	}`))
	if err != nil {
		t.Fatal(err)
	}
	if got := localIssues("ENDLESS", endlessObj); len(got) != 0 {
		t.Fatalf("expected valid endless config, got %+v", got)
	}
}

func TestImagesPutAndRead(t *testing.T) {
	images := NewImages(t.TempDir())
	img := image.NewRGBA(image.Rect(0, 0, 4, 4))
	img.Set(0, 0, color.RGBA{R: 200, G: 100, B: 50, A: 255})
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	meta, err := images.Put("data:image/png;base64," + base64.StdEncoding.EncodeToString(buf.Bytes()))
	if err != nil {
		t.Fatalf("put failed: %v", err)
	}
	if meta.Width != 4 || meta.Height != 4 || len(meta.Hash) != 64 {
		t.Fatalf("unexpected image meta: %+v", meta)
	}
	readBack, err := images.Read(meta.Hash)
	if err != nil || !bytes.Equal(readBack, buf.Bytes()) {
		t.Fatalf("read back mismatch: err=%v", err)
	}
	if _, err := images.Read("../escape"); err != ErrNotFound {
		t.Fatalf("expected ErrNotFound for traversal path, got %v", err)
	}
}

func TestAuthorityWssAuthAndAdminRouteAuth(t *testing.T) {
	secret := "0123456789abcdef0123456789abcdef0123456789abcdef"
	rt, err := Open(context.Background(), nil, Options{
		DataDir:        t.TempDir(),
		AuthorityNode:  "odyssey-test",
		AuthorityToken: secret,
	})
	if err != nil {
		t.Fatal(err)
	}
	defer rt.Close()

	mux := http.NewServeMux()
	rt.Register(mux, func(w http.ResponseWriter, req *http.Request) (string, bool) {
		if req.Header.Get("X-Test-Admin") == "1" {
			return "admin_1", true
		}
		writeFail(w, http.StatusUnauthorized, "UNAUTHORIZED", "unauthorized")
		return "", false
	})
	srv := httptest.NewServer(mux)
	defer srv.Close()

	// 1. Unauthenticated browser request to admin endpoint must be 401
	for _, path := range []string{
		"/api/v1/admin/dungeon-editor/dungeons",
		"/api/v1/admin/dungeon-editor/connection",
		"/api/v1/admin/dungeon-editor/images/" + strings.Repeat("a", 64),
		"/api/v1/admin/dungeon-editor/dungeons/demo/assets/atlas",
	} {
		resp, err := http.Get(srv.URL + path)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != http.StatusUnauthorized {
			t.Fatalf("%s expected 401 without admin auth, got %d", path, resp.StatusCode)
		}
	}

	// 2. Authority WSS rejects missing/wrong token and wrong node
	wsURL := "ws" + strings.TrimPrefix(srv.URL, "http") + "/api/pve/editor/v1/events"
	for _, tc := range []struct {
		name   string
		header http.Header
	}{
		{"no headers", http.Header{}},
		{"wrong token", http.Header{"Authorization": {"Bearer wrong-token-value-1234567890123456"}, "X-Deuterium-Node": {"odyssey-test"}}},
		{"wrong node", http.Header{"Authorization": {"Bearer " + secret}, "X-Deuterium-Node": {"other-node"}}},
	} {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		_, resp, err := websocket.Dial(ctx, wsURL, &websocket.DialOptions{HTTPHeader: tc.header})
		cancel()
		if err == nil {
			t.Fatalf("%s: expected dial failure", tc.name)
		}
		if resp == nil || resp.StatusCode != http.StatusUnauthorized {
			t.Fatalf("%s: expected 401, got resp=%v err=%v", tc.name, resp, err)
		}
	}

	// 3. Valid authority WSS connects and processes heartbeat + scene-published
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, wsURL, &websocket.DialOptions{
		HTTPHeader: http.Header{
			"Authorization":    {"Bearer " + secret},
			"X-Deuterium-Node": {"odyssey-test"},
		},
	})
	if err != nil {
		t.Fatalf("valid WSS dial failed: %v", err)
	}
	defer conn.CloseNow()
	if err := conn.Write(ctx, websocket.MessageText, []byte(`{"type":"scene-published","dungeonId":"sluice_hall"}`)); err != nil {
		t.Fatalf("write failed: %v", err)
	}
	select {
	case <-rt.Events.Updates():
	case <-time.After(2 * time.Second):
		t.Fatal("expected scene-published update signal")
	}
	if rt.Events.LastSeen().IsZero() {
		t.Fatal("expected LastSeen to be updated")
	}
}
