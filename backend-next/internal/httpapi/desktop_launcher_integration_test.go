//go:build integration

package httpapi

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/identity"
	mods "github.com/xiwanzi/DeuteriumAPP/backend-next/internal/launchermods"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

func desktopDocument(t *testing.T) store.DesktopLauncherDocument {
	t.Helper()
	artifact := map[string]any{"url": "https://launcher.example/artifact", "size": 100, "sha256": strings.Repeat("a", 64)}
	bootstrap, _ := json.Marshal(map[string]any{"minecraftVersion": "1.21.1", "loaderVersion": "21.1.248", "instanceVersion": "1.21.1-NeoForge_21.1.248", "baselineVersion": "baseline", "mcpatchUrl": "https://launcher.example/updates/", "java": artifact, "installer": artifact})
	entries := []any{}
	for _, key := range []string{"arknights", "deuterium_ix", "popucom"} {
		entries = append(entries, map[string]any{"key": key, "name": key, "icon": "hypergryph/icon.png", "background": "hypergryph/bg.png", "gallery": "hypergryph/gallery.webp", "cover": "hypergryph/cover.webp", "accent": "#fdfc00", "hover": "#ffff00", "pressed": "#dddd00", "tabs": []string{"公告"}, "sidebars": []any{}, "banners": []any{}, "news": []any{map[string]any{"title": "完整公告保存验证", "tab": "公告", "date": "09/12", "body": strings.Repeat("正文", 3000), "images": []any{}}}})
	}
	content, _ := json.Marshal(map[string]any{"schemaVersion": 2, "entries": entries})
	return store.DesktopLauncherDocument{Bootstrap: bootstrap, Content: content}
}

func TestDesktopLauncherPublishedIndexDoesNotMaskCorruption(t *testing.T) {
	f := newSocialFixtureV2(t)
	if err := f.store.SeedDesktopLauncher(context.Background(), desktopDocument(t)); err != nil {
		t.Fatal(err)
	}
	server := &Server{Store: f.store}
	for _, tc := range []struct {
		index  any
		status int
	}{
		{nil, 200}, {"[ ]", 200}, {"{", http.StatusServiceUnavailable}, {"null", http.StatusServiceUnavailable}, {"{}", http.StatusServiceUnavailable}, {"[{}]", http.StatusServiceUnavailable},
		{`[{"label":"base","filename":"base.tar","offset":0,"length":512}]`, 200},
	} {
		if _, err := f.store.DB.Exec("UPDATE desktop_launcher_settings SET published_index=? WHERE id=1", tc.index); err != nil {
			t.Fatal(err)
		}
		w := httptest.NewRecorder()
		server.publicDesktopIndex(w, httptest.NewRequest("GET", "/api/v1/launcher/updates/index.json", nil))
		if w.Code != tc.status {
			t.Fatalf("fixture %v: got %d: %s", tc.index, w.Code, w.Body.String())
		}
	}
}

func TestDesktopLauncherPermissionsDraftPublishAndReplay(t *testing.T) {
	f := newSocialFixtureV2(t)
	ctx := context.Background()
	document := desktopDocument(t)
	if err := f.store.SeedDesktopLauncher(ctx, document); err != nil {
		t.Fatal(err)
	}
	endpoint := "/api/v1/admin/desktop-launcher"
	f.request(t, "", "GET", endpoint, nil, 401)
	f.request(t, "Bob", "GET", endpoint, nil, 403)
	f.request(t, "Bob", "POST", endpoint+"/access", map[string]any{}, 403)
	f.request(t, "Bob", "POST", endpoint+"/sync", map[string]any{"clientRequestId": "denied"}, 403)
	if err := f.store.Grant(ctx, f.users["Alice"].ID, "platform.admin"); err != nil {
		t.Fatal(err)
	}
	f.request(t, "Alice", "GET", endpoint, nil, 200)
	input := map[string]any{"clientRequestId": "draft", "expectedVersion": 1, "document": document, "publish": false}
	first := socialDataV2(f.request(t, "Alice", "PUT", endpoint, input, 200))
	again := socialDataV2(f.request(t, "Alice", "PUT", endpoint, input, 200))
	if first["version"] != float64(2) || again["version"] != first["version"] {
		t.Fatal("draft replay changed version")
	}
	f.request(t, "", "GET", "/api/v1/launcher/content", nil, 404)
	input = map[string]any{"clientRequestId": "publish-before-sync", "expectedVersion": 2, "document": document, "publish": true}
	f.request(t, "Alice", "PUT", endpoint, input, 409)
	raw, err := f.store.BeginDesktopSync(ctx, f.users["Alice"].ID, "seed-sync")
	if err != nil {
		t.Fatal(err)
	}
	var run store.DesktopLauncherSync
	json.Unmarshal(raw, &run)
	index := []byte(`[{"label":"baseline","filename":"baseline.tar","offset":512,"length":128,"hash":"fixture"}]`)
	if err = f.store.FinishDesktopSync(ctx, run.ID, "SUCCEEDED", "verified fixture", index, &mods.Manifest{Schema: 1, Version: "baseline", Labels: []string{"baseline"}}); err != nil {
		t.Fatal(err)
	}
	input["clientRequestId"] = "publish"
	f.request(t, "Alice", "PUT", endpoint, input, 200)
	f.request(t, "Alice", "PUT", endpoint, input, 200)
	f.request(t, "", "GET", "/api/v1/launcher/content", nil, 200)
	f.request(t, "", "GET", "/api/v1/launcher/bootstrap", nil, 404)
	input["clientRequestId"] = "stale"
	f.request(t, "Alice", "PUT", endpoint, input, 409)
	var count int
	if err = f.store.DB.QueryRow("SELECT COUNT(*) FROM audit_events_next WHERE action='desktop-launcher.settings'").Scan(&count); err != nil || count != 2 {
		t.Fatalf("duplicate audit %d %v", count, err)
	}
	persisted, err := f.store.DesktopLauncher(ctx)
	if err != nil || persisted.Published == nil || persisted.PublishedVersion != 3 {
		t.Fatal("publication not durable", err)
	}
}

func TestDesktopLauncherQuickNews(t *testing.T) {
	f := newSocialFixtureV2(t)
	ctx := context.Background()
	if err := f.store.Grant(ctx, f.users["Alice"].ID, "platform.admin"); err != nil {
		t.Fatal(err)
	}
	doc := desktopDocument(t)
	if _, err := f.store.SaveDesktopLauncher(ctx, f.users["Alice"].ID, "seed-live", 1, doc, true); err != nil {
		t.Fatal(err)
	}
	doc.Content = bytes.ReplaceAll(doc.Content, []byte("完整公告保存验证"), []byte("仅限草稿"))
	doc.Bootstrap = bytes.ReplaceAll(doc.Bootstrap, []byte(`"baseline"`), []byte(`"unreleased"`))
	if _, err := f.store.SaveDesktopLauncher(ctx, f.users["Alice"].ID, "next-draft", 2, doc, false); err != nil {
		t.Fatal(err)
	}
	const endpoint = "/api/v1/admin/desktop-launcher/news"
	input := store.DesktopNewsInput{ClientRequestID: "post", ExpectedVersion: 3, Tab: "公告", Title: "周末活动", Body: "今晚集合\n请提前更新 🚀"}
	f.request(t, "", "POST", endpoint, input, 401)
	f.request(t, "Bob", "POST", endpoint, input, 403)
	bad := input
	bad.Tab = "未知"
	f.request(t, "Alice", "POST", endpoint, bad, 400)
	for range 2 {
		result := socialDataV2(f.request(t, "Alice", "POST", endpoint, input, 200))
		if result["version"] != float64(4) || len(result["date"].(string)) != 5 {
			t.Fatal(result)
		}
	}
	input.Title = "同一请求键的其他内容"
	f.request(t, "Alice", "POST", endpoint, input, 409)
	input.ClientRequestID = "outdated"
	f.request(t, "Alice", "POST", endpoint, input, 409)
	saved, err := f.store.DesktopLauncher(ctx)
	if err != nil || saved.Version != 4 || saved.PublishedVersion != 4 || saved.Published == nil {
		t.Fatal("news version mismatch", err)
	}
	if !bytes.Contains(saved.Draft.Bootstrap, []byte("unreleased")) || bytes.Contains(saved.Published.Bootstrap, []byte("unreleased")) ||
		!bytes.Contains(saved.Draft.Content, []byte("仅限草稿")) || bytes.Contains(saved.Published.Content, []byte("仅限草稿")) {
		t.Fatal("draft edits leaked or disappeared")
	}
	for _, content := range []json.RawMessage{saved.Draft.Content, saved.Published.Content} {
		var page struct {
			Entries []struct{ News []store.DesktopNewsInput }
		}
		if json.Unmarshal(content, &page) != nil || len(page.Entries) != 3 || len(page.Entries[0].News) != 1 ||
			len(page.Entries[1].News) != 2 || len(page.Entries[2].News) != 1 ||
			page.Entries[1].News[0].Title != "周末活动" || page.Entries[1].News[0].Body != input.Body {
			t.Fatal("article placement or text changed")
		}
	}
	var count int
	if err := f.store.DB.QueryRow("SELECT COUNT(*) FROM audit_events_next WHERE action='desktop-launcher.news'").Scan(&count); err != nil || count != 1 {
		t.Fatal("unexpected news audit count", count, err)
	}
}

func TestDesktopLauncherWebWritesRequireCSRF(t *testing.T) {
	f := newSocialFixtureV2(t)
	ctx := context.Background()
	if err := f.store.Grant(ctx, f.users["Alice"].ID, "platform.admin"); err != nil {
		t.Fatal(err)
	}
	token, csrf := identity.Secret(), identity.Secret()
	if err := f.store.CreateSession(ctx, f.users["Alice"], store.Digest([]byte(token)), "web", csrf, time.Now().Add(time.Hour), ""); err != nil {
		t.Fatal(err)
	}
	input := map[string]any{"clientRequestId": "csrf-draft", "expectedVersion": 1, "document": desktopDocument(t), "publish": false}
	encoded, _ := json.Marshal(input)
	for _, attempt := range []struct {
		origin, csrf string
		status       int
	}{{f.http.URL, "", 403}, {"https://other.example", csrf, 403}, {f.http.URL, csrf, 200}} {
		request, _ := http.NewRequest("PUT", f.http.URL+"/api/v1/admin/desktop-launcher", bytes.NewReader(encoded))
		request.AddCookie(&http.Cookie{Name: "deuterium_dev_session", Value: token})
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("Origin", attempt.origin)
		request.Header.Set("X-CSRF-Token", attempt.csrf)
		response, err := f.http.Client().Do(request)
		if err != nil {
			t.Fatal(err)
		}
		response.Body.Close()
		if response.StatusCode != attempt.status {
			t.Fatalf("CSRF status %d expected %d", response.StatusCode, attempt.status)
		}
	}
}

func TestDesktopLauncherNativeFailureCannotPublishMissingPackages(t *testing.T) {
	f := newSocialFixtureV2(t)
	ctx := context.Background()
	if err := f.store.Grant(ctx, f.users["Alice"].ID, "platform.admin"); err != nil {
		t.Fatal(err)
	}
	jar, _ := base64.StdEncoding.DecodeString("UEsDBBQAAAAAAAAAIQDEgH72IQAAACEAAAAPAAAAZmFicmljLm1vZC5qc29ueyJpZCI6Im9mZmljaWFsIiwidmVyc2lvbiI6IjEuNSJ9UEsBAhQAFAAAAAAAAAAhAMSAfvYhAAAAIQAAAA8AAAAAAAAAAAAAAIABAAAAAGZhYnJpYy5tb2QuanNvblBLBQYAAAAAAQABAD0AAABOAAAAAAA=")
	meta := []byte(`[{"label":"baseline","changes":[{"operation":"update-file","path":"mods/official.jar","offset":0,"len":161,"hash":"3ee079404a8309a4_0a0d"}]}]`)
	archive := make([]byte, 1024)
	copy(archive, jar)
	copy(archive[512:], meta)
	index := []byte(fmt.Sprintf(`[{"label":"baseline","filename":"baseline.tar","offset":512,"length":%d,"hash":"fixture"}]`, len(meta)))
	_, key, _ := ed25519.GenerateKey(nil)
	var ready atomic.Bool
	var uploads atomic.Int32
	native := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/user/login":
			w.Header().Set("Content-Type", "application/json")
			w.Write([]byte(`{"code":1,"data":{"token":"abcdefghijklmnopqrstuvwx"}}`))
		case "/public/index.json":
			w.Write(index)
		case "/public/baseline.tar":
			http.ServeContent(w, r, "baseline.tar", time.Time{}, bytes.NewReader(archive))
		case "/api/task/upload":
			uploads.Add(1)
			w.Write([]byte("native task response"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer native.Close()
	objects := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/dlt/index.json" {
			w.Write(index)
			return
		}
		if r.URL.Path == "/dlt/baseline.tar" && ready.Load() {
			http.ServeContent(w, r, "baseline.tar", time.Time{}, bytes.NewReader(archive))
			return
		}
		w.WriteHeader(404)
		w.Write([]byte(`<Error><Code>NoSuchKey</Code></Error>`))
	}))
	defer objects.Close()
	f.app.desktop = &desktopRuntime{modKey: key, nativeURL: native.URL, nativeUser: "admin", nativePassword: "fixture", bucket: "dlt", publicURL: "https://files.example", client: native.Client(),
		objects: s3.New(s3.Options{Region: "us-east-1", BaseEndpoint: aws.String(objects.URL), UsePathStyle: true, Credentials: credentials.NewStaticCredentialsProvider("fixture", "fixture", "")})}
	wait := func(state string) {
		t.Helper()
		deadline := time.Now().Add(8 * time.Second)
		for time.Now().Before(deadline) {
			v, err := f.store.LatestDesktopSync(ctx)
			if err != nil {
				t.Fatal(err)
			}
			if v != nil && v.State == state {
				return
			}
			time.Sleep(20 * time.Millisecond)
		}
		t.Fatal("sync did not reach", state)
	}
	endpoint := "/api/v1/admin/desktop-launcher/sync"
	f.request(t, "Alice", "POST", endpoint, map[string]any{"clientRequestId": "failed-upload"}, 200)
	wait("FAILED")
	published, err := f.store.DesktopPublishedIndex(ctx)
	if err != nil || string(published) != "[]" {
		t.Fatal("failed native upload was published")
	}
	ready.Store(true)
	input := map[string]any{"clientRequestId": "retry-upload"}
	f.request(t, "Alice", "POST", endpoint, input, 200)
	wait("SUCCEEDED")
	f.request(t, "Alice", "POST", endpoint, input, 200)
	time.Sleep(50 * time.Millisecond)
	if uploads.Load() != 2 {
		t.Fatalf("replayed request started upload again: %d", uploads.Load())
	}
	published, err = f.store.DesktopPublishedIndex(ctx)
	if err != nil || !bytes.Equal(published, index) {
		t.Fatal("verified index was not published")
	}
	endpoint = "/api/v1/admin/desktop-launcher/mods"
	f.request(t, "Bob", "GET", endpoint, nil, 403)
	f.request(t, "Bob", "PUT", endpoint, map[string]any{}, 403)
	policy, err := f.store.ModPolicy(ctx)
	if err != nil || policy.Revision != 1 || len(policy.Rules) != 0 {
		t.Fatalf("initial policy: %v", err)
	}
	f.request(t, "Alice", "GET", endpoint, nil, 200)
	v := store.ModChange{ClientRequestID: "deny-official", ExpectedRevision: 1, Digest: policy.Digest, Rules: []mods.Rule{{Action: "block", Enabled: true, ID: "official", Min: "1.2", Max: "2", Reason: "fixture"}}}
	if socialDataV2(f.request(t, "Alice", "POST", endpoint, v, 200))["blocked"] != true {
		t.Fatal("preview missed official")
	}
	f.request(t, "Alice", "PUT", endpoint, v, 400)
	v.ClientRequestID = "add-test"
	v.Rules[0].ID = "sample_only"
	for range 2 {
		f.request(t, "Alice", "PUT", endpoint, v, 200)
	}
	v.ClientRequestID = "stale"
	f.request(t, "Alice", "PUT", endpoint, v, 409)
	v.ClientRequestID = "restore"
	v.ExpectedRevision = 2
	v.Restore = 1
	f.request(t, "Alice", "PUT", endpoint, v, 200)
	policy, err = f.store.ModPolicy(ctx)
	if err != nil || policy.Revision != 3 || len(policy.Rules) != 0 {
		t.Fatalf("restore: %+v %v", policy, err)
	}
	for _, suffix := range []string{"policy", policy.Digest, "release/baseline"} {
		res, err := http.Get(f.http.URL + "/api/v1/launcher/mods/" + suffix)
		if err != nil {
			t.Fatal(err)
		}
		if suffix != "policy" && !res.Uncompressed {
			t.Fatal("manifest was not served with gzip")
		}
		var env modEnvelope
		err = json.NewDecoder(res.Body).Decode(&env)
		res.Body.Close()
		kind := "policy"
		if suffix != kind {
			kind = "manifest"
		}
		if err != nil || !ed25519.Verify(key.Public().(ed25519.PublicKey), append([]byte("DeuteriumIX/mods/v1/"+kind+"\x00"), env.Payload...), env.Signature) {
			t.Fatal("invalid signature", err)
		}
	}
	if _, err := f.store.DB.Exec("UPDATE launcher_mod_state SET manifest_digest=NULL"); err != nil {
		t.Fatal(err)
	}
	f.app.desktop.syncMu.Lock()
	f.app.restoreModPublication()
	imported, err := f.store.ModPolicy(ctx)
	if err != nil || imported.Digest != policy.Digest || uploads.Load() != 2 {
		t.Fatal("read-only bootstrap changed release", err)
	}
	ready.Store(false)
	f.request(t, "Alice", "POST", "/api/v1/admin/desktop-launcher/sync", map[string]any{"clientRequestId": "fail-after-release"}, 200)
	wait("FAILED")
	latest, err := f.store.DesktopPublishedIndex(ctx)
	retained, policyErr := f.store.ModPolicy(ctx)
	if err != nil || policyErr != nil || !bytes.Equal(latest, index) || retained.Digest != policy.Digest || retained.Revision != 3 {
		t.Fatal("failed upload displaced active release")
	}

}

func TestDesktopLauncherConcurrentDraftHasOneWinner(t *testing.T) {
	f := newSocialFixtureV2(t)
	ctx := context.Background()
	if err := f.store.Grant(ctx, f.users["Alice"].ID, "platform.admin"); err != nil {
		t.Fatal(err)
	}
	document := desktopDocument(t)
	var wait sync.WaitGroup
	statuses := make(chan int, 4)
	for i := 0; i < 4; i++ {
		wait.Add(1)
		go func(n int) {
			defer wait.Done()
			code, _, _ := f.call("Alice", "PUT", "/api/v1/admin/desktop-launcher", map[string]any{"clientRequestId": string(rune('a' + n)), "expectedVersion": 1, "document": document, "publish": false})
			statuses <- code
		}(i)
	}
	wait.Wait()
	close(statuses)
	won := 0
	for code := range statuses {
		if code == 200 {
			won++
		} else if code != 409 {
			t.Fatalf("unexpected concurrent status %d", code)
		}
	}
	if won != 1 {
		t.Fatal("concurrent edits did not have one winner", won)
	}
}
