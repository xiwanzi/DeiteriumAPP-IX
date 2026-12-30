//go:build integration

package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
	"image"
	"image/png"
	"net/http"
	"strings"
	"testing"
)

func TestLoadingRoundTrip(t *testing.T) {
	for k, v := range map[string]string{"ENDPOINT": "https://storage.invalid", "REGION": "qa", "BUCKET": "qa-travel", "PREFIX": "qa/", "ACCESS_KEY": "local", "SECRET_KEY": "local"} {
		t.Setenv("DEUTERIUM_S3_"+k, v)
	}
	f := admissionFixture(t)
	prev := http.DefaultTransport
	fixture := &travelOSSFixture{next: prev}
	http.DefaultTransport = fixture
	defer func() { http.DefaultTransport = prev }()
	const admin = "/api/v1/admin/travel/loading"
	const public = "/api/v1/travel/loading"
	f.request(t, "Bob", "GET", admin, nil, 403)
	f.request(t, "Bob", "PUT", admin+"/image", nil, 403)
	f.request(t, "Bob", "PUT", admin, nil, 403)
	get := func() map[string]any { return socialDataV2(f.request(t, "", "GET", public, nil, 200)) }
	if get()["revision"] != float64(0) {
		t.Fatal("new install")
	}
	var b bytes.Buffer
	if err := png.Encode(&b, image.NewRGBA(image.Rect(0, 0, 320, 180))); err != nil {
		t.Fatal(err)
	}
	upload := func() string {
		r, _ := http.NewRequest("PUT", f.http.URL+admin+"/image", bytes.NewReader(b.Bytes()))
		r.Header.Set("Authorization", "Bearer "+f.tokens["Alice"])
		r.Header.Set("Content-Type", "image/png")
		res, err := f.http.Client().Do(r)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var result struct{ Data struct{ Image string } }
		if res.StatusCode != 200 || json.NewDecoder(res.Body).Decode(&result) != nil || len(result.Data.Image) != 64 {
			t.Fatal("upload", res.StatusCode)
		}
		return result.Data.Image
	}
	h := upload()
	if upload() != h || get()["revision"] != float64(0) {
		t.Fatal("draft escaped")
	}
	tip := map[string]any{"title": "准备出发", "lines": []string{"找到*补给点*。"}}
	scene := map[string]any{"images": []string{strings.Repeat("a", 64)}, "tips": []any{tip}}
	cfg := map[string]any{"revision": 0, "scenes": map[string]any{"global": scene, "resource_enter": scene}}
	f.request(t, "Alice", "PUT", admin, cfg, 400)
	scene["images"] = []string{h}
	f.request(t, "Alice", "PUT", admin, cfg, 200)
	f.request(t, "Alice", "PUT", admin, cfg, 409)
	data := get()
	if len(data["links"].(map[string]any)) != 1 || data["revision"] != float64(1) || len(data["scenes"].(map[string]any)) != 2 {
		t.Fatal("bad public manifest")
	}
	req, _ := http.NewRequest("GET", f.http.URL+public, nil)
	req.Header.Set("If-None-Match", `"loading-1"`)
	response, err := f.http.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != 304 {
		t.Fatal("ETag")
	}
	cfg["revision"] = 1
	tip["lines"] = []string{"*未闭合"}
	f.request(t, "Alice", "PUT", admin, cfg, 400)
	tip["lines"] = []string{"更新提示"}
	f.request(t, "Alice", "PUT", admin, cfg, 200)
	if fixture.puts != 2 {
		t.Fatal("text edit reuploaded image")
	}
	cfg["revision"] = 2
	cfg["scenes"] = map[string]any{}
	f.request(t, "Alice", "PUT", admin, cfg, 200)
	if len(get()["links"].(map[string]any)) != 0 {
		t.Fatal("reset")
	}
	if len(socialDataV2(f.request(t, "Alice", "GET", "/api/v1/admin/travel", nil, 200))["items"].([]any)) != 0 {
		t.Fatal("loading polluted world travel")
	}

	ctx := context.Background()
	h1, h2 := strings.Repeat("1", 64), strings.Repeat("2", 64)
	_, err = f.store.MarkTravel(ctx, store.TravelMark{ID: "quay", Actor: admissionTestUUID, Pose: store.TravelPose{Dimension: "minecraft:overworld", Epoch: "s1", Y: 72}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.store.PhotoTravel(ctx, "quay", 1, admissionTestUUID, h1); err != nil {
		t.Fatal(err)
	}
	if _, err = f.store.SetResourceCover(ctx, 0, admissionTestUUID, h2); err != nil {
		t.Fatal(err)
	}
	f.request(t, "Bob", "GET", admin+"/library", nil, 403)
	lib := socialDataV2(f.request(t, "Alice", "GET", admin+"/library", nil, 200))
	if len(lib["items"].([]any)) != 3 || len(get()["links"].(map[string]any)) != 0 {
		t.Fatal("library visibility")
	}
	cfg["revision"] = 3
	scene["images"] = []string{h1, h2}
	cfg["scenes"] = map[string]any{"resource_return": scene}
	f.request(t, "Alice", "PUT", admin, cfg, 200)
	if len(get()["links"].(map[string]any)) != 2 || fixture.puts != 2 || fixture.gets != 2 {
		t.Fatal("reuse performed OSS IO")
	}
	if _, err = f.store.PhotoTravel(ctx, "quay", 2, admissionTestUUID, h2); err != nil {
		t.Fatal(err)
	}
	lib = socialDataV2(f.request(t, "Alice", "GET", admin+"/library", nil, 200))
	if len(lib["items"].([]any)) != 3 {
		t.Fatal("dedup or history")
	}
}
