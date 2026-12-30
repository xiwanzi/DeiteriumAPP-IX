//go:build integration

package httpapi

import (
	"bytes"
	"encoding/json"
	"fmt"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"testing"
	"time"
)

func TestLoadingCarousel(t *testing.T) {
	for k, v := range map[string]string{"ENDPOINT": "https://storage.invalid", "REGION": "qa", "BUCKET": "qa-travel", "PREFIX": "qa/", "ACCESS_KEY": "local", "SECRET_KEY": "local"} {
		t.Setenv("DEUTERIUM_S3_"+k, v)
	}
	f := admissionFixture(t)
	prev := http.DefaultTransport
	fixture := &travelOSSFixture{next: prev}
	http.DefaultTransport = fixture
	defer func() { http.DefaultTransport = prev }()
	const admin = "/api/v1/admin/travel/loading"
	const endpoint = "/api/v1/travel/loading"
	s := store.LoadingScene{Mode: "random", Images: []string{}, Tips: []store.LoadingTip{}, Art: map[string]store.SlideRule{}}
	for i := 0; i < 50; i++ {
		var b bytes.Buffer
		im := image.NewRGBA(image.Rect(0, 0, 320, 180))
		im.Set(0, 0, color.RGBA{byte(i), 42, 50, 255})
		if err := png.Encode(&b, im); err != nil {
			t.Fatal(err)
		}
		r, _ := http.NewRequest("PUT", f.http.URL+admin+"/image", bytes.NewReader(b.Bytes()))
		r.Header.Set("Authorization", "Bearer "+f.tokens["Alice"])
		r.Header.Set("Content-Type", "image/png")
		resp, err := f.http.Client().Do(r)
		if err != nil {
			t.Fatal(err)
		}
		var obj struct{ Data struct{ Image string } }
		err = json.NewDecoder(resp.Body).Decode(&obj)
		resp.Body.Close()
		if err != nil || resp.StatusCode != 200 || len(obj.Data.Image) != 64 {
			t.Fatal("image", i)
		}
		s.Images = append(s.Images, obj.Data.Image)
		s.Art[obj.Data.Image] = store.SlideRule{Category: "现世", Weight: 1}
	}
	for i := 0; i < 130; i++ {
		group := "常规"
		if i >= 100 {
			group = "世界观"
		}
		s.Tips = append(s.Tips, store.LoadingTip{Title: fmt.Sprintf("提示 %03d", i), Lines: []string{"第一行", "第二行"}, SlideRule: store.SlideRule{Category: group}})
	}
	doc := store.LoadingConfig{Scenes: map[string]store.LoadingScene{"global": s}}
	f.request(t, "Alice", "PUT", admin, doc, 200)
	v := socialDataV2(f.request(t, "", "GET", endpoint, nil, 200))
	if len(v["links"].(map[string]any)) != 8 {
		t.Fatal("legacy image limit")
	}
	old := v["scenes"].(map[string]any)["global"].(map[string]any)
	if len(old["tips"].([]any)) != 8 {
		t.Fatal("legacy tips")
	}
	imgs, count := 0, 0
	for i := 0; i < 3; i++ {
		cur := socialDataV2(f.request(t, "", "GET", fmt.Sprintf("%s?v=2&page=%d&revision=1", endpoint, i), nil, 200))
		row := cur["scenes"].(map[string]any)["global"].(map[string]any)
		imgs += len(row["images"].([]any))
		count += len(row["tips"].([]any))
		if cur["pages"] != float64(3) {
			t.Fatal(cur["pages"])
		}
	}
	if imgs != 50 || count != 130 {
		t.Fatal(imgs, count)
	}
	t.Log("50 real image uploads, 100 regular + 30 lore, legacy 8+8, three V2 pages")
	doc.Revision = 1
	s.Tips[0].Disabled = true
	s.Tips[1].Starts = time.Now().Unix() + 3600
	s.Tips[2].Ends = time.Now().Unix() - 3600
	s.Art[s.Images[0]] = store.SlideRule{Disabled: true}
	doc.Scenes["global"] = s
	f.request(t, "Alice", "PUT", admin, doc, 200)
	f.request(t, "", "GET", endpoint+"?v=2&page=1&revision=1", nil, 409)
	now := socialDataV2(f.request(t, "", "GET", endpoint+"?v=2", nil, 200))
	first := now["scenes"].(map[string]any)["global"].(map[string]any)
	if len(first["images"].([]any)) != 49 || first["tips"].([]any)[0].(map[string]any)["title"] != "提示 003" {
		t.Fatal("scheduling")
	}
	f.request(t, "Bob", "GET", admin+"?history=1", nil, 403)
	hist := socialDataV2(f.request(t, "Alice", "GET", admin+"?history=1", nil, 200))
	if len(hist["versions"].([]any)) != 2 {
		t.Fatal("history")
	}
	orig := socialDataV2(f.request(t, "Alice", "GET", admin+"?revision=1", nil, 200))
	f.request(t, "Alice", "PUT", admin, map[string]any{"revision": 2, "scenes": orig["scenes"]}, 200)
	if fixture.puts != 50 {
		t.Fatal("restore must reuse images")
	}
	t.Log("active-only, stale page rejected, history recovery with no image repost")
}
