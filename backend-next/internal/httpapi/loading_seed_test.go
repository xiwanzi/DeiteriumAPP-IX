//go:build integration

package httpapi

import (
	"bytes"
	"encoding/json"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestLoadingSeed234(t *testing.T) {
	root := os.Getenv("D9_SEED")
	if root == "" {
		t.Skip("no seed folder")
	}
	for k, v := range map[string]string{"ENDPOINT": "https://storage.invalid", "REGION": "qa", "BUCKET": "qa-travel", "PREFIX": "qa/", "ACCESS_KEY": "local", "SECRET_KEY": "local"} {
		t.Setenv("DEUTERIUM_S3_"+k, v)
	}
	f := admissionFixture(t)
	prev := http.DefaultTransport
	layer := &travelOSSFixture{next: prev}
	http.DefaultTransport = layer
	defer func() { http.DefaultTransport = prev }()
	read := func(name string) []byte {
		b, err := os.ReadFile(filepath.Join(root, name))
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	var images map[string]string
	var doc store.LoadingConfig
	if err := json.Unmarshal(read("images.json"), &images); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(read("scenes.json"), &doc); err != nil {
		t.Fatal(err)
	}
	if !doc.Valid() || len(images) != 4 || doc.Revision != 0 {
		t.Fatal("invalid seed")
	}
	const admin = "/api/v1/admin/travel/loading"
	const endpoint = "/api/v1/travel/loading"
	get := func() map[string]any { return socialDataV2(f.request(t, "", "GET", endpoint, nil, 200)) }
	if get()["revision"] != float64(0) {
		t.Fatal("expected empty isolated namespace")
	}
	for hash, name := range images {
		b := read(name)
		req, _ := http.NewRequest("PUT", f.http.URL+admin+"/image", bytes.NewReader(b))
		req.Header.Set("Authorization", "Bearer "+f.tokens["Alice"])
		req.Header.Set("Content-Type", "image/webp")
		resp, err := f.http.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		var body struct{ Data struct{ Image string } }
		err = json.NewDecoder(resp.Body).Decode(&body)
		resp.Body.Close()
		if err != nil || resp.StatusCode != 200 || body.Data.Image != hash {
			t.Fatalf("webp %s upload status %d", name, resp.StatusCode)
		}
	}
	if layer.puts != 4 || layer.gets < 4 || get()["revision"] != float64(0) {
		t.Fatal("upload visibility")
	}
	t.Log("verified 4 WebP writes and byte readback in local OSS fixture, no pre-publication exposure")
	library := socialDataV2(f.request(t, "Alice", "GET", admin+"/library", nil, 200))
	if len(library["items"].([]any)) != 4 {
		t.Fatal("expected four photos in isolated library")
	}
	f.request(t, "Bob", "PUT", admin, doc, 403)
	f.request(t, "Alice", "PUT", admin, doc, 200)
	f.request(t, "Alice", "PUT", admin, doc, 409)
	verify := func(d map[string]any, expected store.LoadingConfig) {
		b, err := json.Marshal(d["scenes"])
		if err != nil {
			t.Fatal(err)
		}
		var scenes map[string]store.LoadingScene
		if err = json.Unmarshal(b, &scenes); err != nil || !reflect.DeepEqual(expected.Scenes, scenes) || d["revision"] != float64(expected.Revision) {
			t.Fatal("scenes did not survive publication")
		}
	}
	doc.Revision = 1
	verify(get(), doc)
	verify(socialDataV2(f.request(t, "Alice", "GET", admin, nil, 200)), doc)
	if len(get()["links"].(map[string]any)) != 4 {
		t.Fatal("image references")
	}
	count := 0
	for _, scene := range doc.Scenes {
		count += len(scene.Tips)
	}
	if count != 7 {
		t.Fatal(count)
	}
	t.Log("v1 4 backgrounds, 7 tips, exact titles, lines, highlights, admin and client agree, unauthorized and stale edit rejected")
	doc.Scenes["pve_enter"].Tips[0].Title = "隔离环境的轮换测试"
	f.request(t, "Alice", "PUT", admin, doc, 200)
	doc.Revision++
	verify(get(), doc)
	if layer.puts != 4 {
		t.Fatal("unexpected duplicate upload")
	}
	doc.Scenes = map[string]store.LoadingScene{}
	f.request(t, "Alice", "PUT", admin, doc, 200)
	doc.Revision++
	verify(get(), doc)
	if len(get()["links"].(map[string]any)) != 0 {
		t.Fatal("empty still points to images")
	}
	t.Log("v2 text-only update, v3 empty removed all references")
}
