//go:build integration

package httpapi

import (
	"bytes"
	"fmt"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/config"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/identity"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
	"image"
	"image/png"
	"io"
	"net/http"
	"sync"
	"testing"
)

// Only intercept the test OSS hostname. Run the real SDK's PUT and readback path.
type travelOSSFixture struct {
	next                           http.RoundTripper
	mu                             sync.Mutex
	bytes                          []byte
	puts, gets, failPuts, failGets int
	corrupt                        bool
}

func (f *travelOSSFixture) RoundTrip(r *http.Request) (*http.Response, error) {
	if !localTravelHost(r.URL.Hostname()) {
		return f.next.RoundTrip(r)
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	var b []byte
	switch r.Method {
	case "PUT":
		f.puts++
		if f.failPuts > 0 {
			f.failPuts--
			r.Body.Close()
			return nil, fmt.Errorf("upload temporarily unavailable")
		}
		f.bytes, _ = io.ReadAll(r.Body)
		r.Body.Close()
	case "GET":
		f.gets++
		if f.failGets > 0 {
			f.failGets--
			return nil, fmt.Errorf("read temporarily unavailable")
		}
		b = f.bytes
		if f.corrupt {
			b = bytes.Repeat([]byte{0}, len(b))
		}
	case "HEAD":
	default:
		return nil, fmt.Errorf("unexpected method")
	}
	h := http.Header{}
	h.Set("Content-Type", "image/png")
	h.Set("ETag", "\"test\"")
	h.Set("Content-Length", fmt.Sprint(len(f.bytes)))
	return &http.Response{StatusCode: 200, Status: "200 OK", Header: h, ContentLength: int64(len(f.bytes)), Request: r, Body: io.NopCloser(bytes.NewReader(b))}, nil
}

func TestWorldTravelRoundTrip(t *testing.T) {
	for k, v := range map[string]string{"ENDPOINT": "https://storage.invalid", "REGION": "qa", "BUCKET": "qa-travel", "PREFIX": "qa/", "ACCESS_KEY": "local", "SECRET_KEY": "local"} {
		t.Setenv("DEUTERIUM_S3_"+k, v)
	}
	f := admissionFixture(t)
	prev := http.DefaultTransport
	fixture := &travelOSSFixture{next: prev}
	http.DefaultTransport = fixture
	defer func() { http.DefaultTransport = prev }()
	token := identity.Secret()
	f.app.Config.Nodes = []config.Node{{ID: "amiya", TokenSHA256: store.Digest([]byte(token))}, {ID: "mek", TokenSHA256: store.Digest([]byte(token))}}
	const admin = "/api/v1/admin/travel"
	headers := map[string]string{"Authorization": "Bearer " + token, "X-Deuterium-Node-ID": "mek"}
	ask := func(op string, input any, status int) map[string]any {
		return admissionRaw(t, f, "/bridge/v1/travel/"+op, input, headers, status)
	}
	p := store.TravelPose{Dimension: "minecraft:overworld", Epoch: "s1", X: -21.125, Y: 72.0, Z: 8.875, Yaw: -142.75, Pitch: 32.5}
	mark := store.TravelMark{ID: "wharf", Actor: admissionTestUUID, Pose: p}
	ask("mark", mark, 401)
	headers["X-Deuterium-Node-ID"] = "amiya"
	ask("mark", mark, 200)
	ask("mark", mark, 409)
	f.request(t, "Bob", "GET", admin, nil, 403)
	rows := func() []any { return socialDataV2(f.request(t, "Alice", "GET", admin, nil, 200))["items"].([]any) }
	list := func() []any {
		return socialDataV2(ask("catalog", map[string]string{"epoch": "s1"}, 200))["items"].([]any)
	}
	if len(rows()) != 1 || len(list()) != 0 {
		t.Fatal("draft visibility")
	}
	edit := map[string]any{"name": "白帆码头", "group": "PLAYER", "author": "青屿", "state": "OPEN", "revision": 1}
	f.request(t, "Alice", "POST", admin+"/wharf", edit, 400)
	var pic bytes.Buffer
	if err := png.Encode(&pic, image.NewRGBA(image.Rect(0, 0, 320, 180))); err != nil {
		t.Fatal(err)
	}
	photoPath := "/wharf/image?revision=1"
	put := func(data []byte, want int) {
		r, _ := http.NewRequest("PUT", f.http.URL+admin+photoPath, bytes.NewReader(data))
		r.Header.Set("Authorization", "Bearer "+f.tokens["Alice"])
		r.Header.Set("Content-Type", "image/png")
		res, err := f.http.Client().Do(r)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if res.StatusCode != want {
			body, _ := io.ReadAll(res.Body)
			t.Fatalf("photo %d %s", res.StatusCode, body)
		}
	}
	// Resource artwork has no point, coordinates, warp state or dependency on a map epoch.
	const coverPath = "/system/resource/image?revision="
	initial := socialDataV2(f.request(t, "Alice", "GET", admin, nil, 200))["resourceCover"].(map[string]any)
	if initial["revision"] != float64(0) || initial["image"] != "" {
		t.Fatal("invalid default cover")
	}
	f.request(t, "Bob", "PUT", admin+coverPath+"0", nil, 403)
	f.request(t, "Bob", "DELETE", admin+coverPath+"0", nil, 403)
	photoPath = coverPath + "0"
	put([]byte("bad"), 400)
	put(pic.Bytes(), 200)
	put(pic.Bytes(), 409)
	cover := func() map[string]any {
		return socialDataV2(ask("catalog", map[string]string{"epoch": "s2"}, 200))["resourceCover"].(map[string]any)
	}
	custom := cover()
	if custom["revision"] != float64(1) || custom["image"] != store.Digest(pic.Bytes()) || custom["url"] == "" || len(rows()) != 1 || len(list()) != 0 {
		t.Fatal("cover isolation")
	}
	ask("resolve", map[string]any{"id": "deuterium:resource", "epoch": "s2", "revision": 1}, 409)
	f.request(t, "Alice", "DELETE", admin+coverPath+"0", nil, 409)
	f.request(t, "Alice", "DELETE", admin+coverPath+"1", nil, 200)
	reset := cover()
	if reset["revision"] != float64(2) || reset["image"] != "" || reset["url"] != "" {
		t.Fatal("cover reset")
	}
	photoPath = "/wharf/image?revision=1"
	put([]byte("not a photo"), 400)
	put(pic.Bytes(), 200)
	if len(list()) != 0 {
		t.Fatal("upload must not publish")
	}
	edit["revision"] = 2
	f.request(t, "Alice", "POST", admin+"/wharf", edit, 200)
	cards := list()
	if len(cards) != 1 {
		t.Fatal("missing card")
	}
	card := cards[0].(map[string]any)
	if card["pose"] != nil || card["caption"] != "建造者 · 青屿" || card["image"] != store.Digest(pic.Bytes()) {
		t.Fatal("catalog leak or bad caption")
	}
	req := map[string]any{"id": "wharf", "epoch": "s1", "revision": 3}
	saved := socialDataV2(ask("resolve", req, 200))
	if saved["yaw"] != p.Yaw || saved["pitch"] != p.Pitch || saved["x"] != p.X {
		t.Fatal("pose lost")
	}
	req["epoch"] = "s2"
	ask("resolve", req, 409)
	req["epoch"] = "s1"
	for i, state := range []string{"OFFLINE", "FULL", "CLOSED", "HIDDEN"} {
		edit["state"] = state
		edit["revision"] = 3 + i
		edit["subtitle"] = "公共地点"
		f.request(t, "Alice", "POST", admin+"/wharf", edit, 200)
		ask("resolve", req, 409)
		req["revision"] = 4 + i
		ask("resolve", req, 409)
		cards = list()
		if state == "HIDDEN" && len(cards) > 0 || state != "HIDDEN" && (len(cards) != 1 || cards[0].(map[string]any)["caption"] != "公共地点") {
			t.Fatal(state)
		}
	}
	mark.Revision = 7
	mark.Pose.Pitch = 11
	ask("mark", mark, 200)
	if rows()[0].(map[string]any)["image"] != "" || len(list()) != 0 {
		t.Fatal("old photo survived move")
	}

	// CMI is authoritative for position, the admin retains control over publication.
	wp := store.CMIMark{ID: "wt_wharf", Pose: p}
	wp.Pose.Epoch = "s1"
	syncWarp := func(items []store.CMIMark, code int) {
		ask("catalog", map[string]any{"epoch": "s1", "warps": items}, code)
	}
	syncWarp([]store.CMIMark{wp}, 200)
	syncWarp([]store.CMIMark{wp}, 200)
	if len(rows()) != 2 || rows()[1].(map[string]any)["revision"] != float64(1) {
		t.Fatal("CMI missing or duplicate revision")
	}
	syncWarp([]store.CMIMark{wp, wp}, 400)
	bad := wp
	bad.Pose.Dimension = "deuterium:resource"
	syncWarp([]store.CMIMark{bad}, 400)
	bad = wp
	bad.ID = "private"
	syncWarp([]store.CMIMark{bad}, 400)
	photoPath = "/wt_wharf/image?revision=1"
	fixture.mu.Lock()
	fixture.corrupt = true
	fixture.mu.Unlock()
	put(pic.Bytes(), 503)
	if row := rows()[1].(map[string]any); row["revision"] != float64(1) || row["image"] != "" {
		t.Fatal("failed readback was committed")
	}
	fixture.mu.Lock()
	fixture.corrupt = false
	fixture.puts, fixture.gets, fixture.failPuts, fixture.failGets = 0, 0, 1, 1
	fixture.mu.Unlock()
	put(pic.Bytes(), 200)
	fixture.mu.Lock()
	puts, gets := fixture.puts, fixture.gets
	fixture.mu.Unlock()
	if puts != 2 || gets != 2 {
		t.Fatalf("retry stages, puts=%d gets=%d", puts, gets)
	}
	put(pic.Bytes(), 409)
	edit["state"] = "OPEN"
	edit["revision"] = 2
	f.request(t, "Alice", "POST", admin+"/wt_wharf", edit, 200)
	warpReq := map[string]any{"id": "wt_wharf", "epoch": "s1", "revision": 3}
	ask("resolve", warpReq, 200)
	syncWarp([]store.CMIMark{wp}, 200)
	ask("resolve", warpReq, 200)
	wp.Pose.X = -21.12
	wp.Pose.Z = 8.87
	syncWarp([]store.CMIMark{wp}, 200)
	ask("resolve", warpReq, 409)
	warpReq["revision"] = 4
	rounded := socialDataV2(ask("resolve", warpReq, 200))
	if rounded["x"] != wp.Pose.X || rounded["z"] != wp.Pose.Z {
		t.Fatal("bridge expects the exact live pose")
	}
	syncWarp([]store.CMIMark{wp}, 200)
	retained := rows()[1].(map[string]any)
	if retained["revision"] != float64(4) || retained["state"] != "OPEN" || retained["image"] != store.Digest(pic.Bytes()) || retained["name"] != "白帆码头" {
		t.Fatal("CMI precision change dropped photo or publication")
	}
	wp.Pose.Yaw = 57.25
	syncWarp([]store.CMIMark{wp}, 200)
	ask("resolve", warpReq, 409)
	seen := rows()[1].(map[string]any)
	if seen["revision"] != float64(5) || seen["state"] != "HIDDEN" || seen["image"] != "" || seen["pose"].(map[string]any)["yaw"] != 57.25 {
		t.Fatal("stale CMI pose")
	}
	syncWarp([]store.CMIMark{}, 200)
	if len(rows()) != 1 {
		t.Fatal("removed warp still visible")
	}
	syncWarp([]store.CMIMark{wp}, 200)
	if len(rows()) != 2 || rows()[1].(map[string]any)["revision"] != float64(7) {
		t.Fatal("recreated warp reused stale revision")
	}
}
