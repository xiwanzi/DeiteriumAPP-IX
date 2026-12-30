//go:build integration

package httpapi

import (
	"context"
	"crypto/ed25519"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/identity"
	mods "github.com/xiwanzi/DeuteriumAPP/backend-next/internal/launchermods"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

// Runs the compiled admin UI with a disposable web session. The test wrapper
// and synthetic credentials exist on a random loopback port only.
func TestDesktopLauncherModBrowser(t *testing.T) {
	if os.Getenv("IX_MOD_BROWSER") != "1" {
		t.Skip("requires local web dist and PySide6")
	}
	f := newSocialFixtureV2(t)
	ctx := context.Background()
	if err := f.store.Grant(ctx, f.users["Alice"].ID, "platform.admin"); err != nil {
		t.Fatal(err)
	}
	if _, err := f.store.SaveDesktopLauncher(ctx, f.users["Alice"].ID, "initial", 1, desktopDocument(t), true); err != nil {
		t.Fatal(err)
	}
	token := identity.Secret()
	if err := f.store.CreateSession(ctx, f.users["Alice"], store.Digest([]byte(token)), "web", identity.Secret(), time.Now().Add(5*time.Minute), ""); err != nil {
		t.Fatal(err)
	}
	_, key, _ := ed25519.GenerateKey(nil)
	native := httptest.NewServer(http.NotFoundHandler())
	defer native.Close()
	f.app.desktop = &desktopRuntime{nativeURL: native.URL, client: native.Client(), modKey: key}
	m := &mods.Manifest{Schema: 1, Version: "fixture", Files: []mods.File{{Identity: mods.Identity{Path: "mods/sample.jar"}, Mods: []mods.Mod{{ID: "official_sample", Version: "1.5"}}}}}
	if err := f.store.ImportModManifest(ctx, nil, m); err != nil {
		t.Fatal(err)
	}
	root := filepath.Join("..", "..", "..", "web-app")
	dist := http.FileServer(http.Dir(filepath.Join(root, "dist")))
	api := f.app.Handler()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasPrefix(r.URL.Path, "/api/"):
			api.ServeHTTP(w, r)
		case r.URL.Path == "/web-config.json":
			w.Header().Set("Content-Type", "application/json")
			w.Write([]byte(`{"mode":"connected","version":"test","configured":true}`))
		case r.URL.Path == "/admin":
			http.SetCookie(w, &http.Cookie{Name: "deuterium_dev_session", Value: token, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
			r.URL.Path = "/"
			dist.ServeHTTP(w, r)
		default:
			dist.ServeHTTP(w, r)
		}
	}))
	defer server.Close()
	f.app.Config.PublicOrigin = server.URL
	timeout, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	cmd := exec.CommandContext(timeout, "python", filepath.Join(root, "qa", "launcher_mods.py"), server.URL)
	output, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("%s: %s", err, output)
	}
	content := socialDataV2(f.request(t, "", "GET", "/api/v1/launcher/content", nil, 200))["content"].(map[string]any)
	entries := content["entries"].([]any)
	list := entries[1].(map[string]any)["news"].([]any)
	first := list[0].(map[string]any)
	if len(list) != 2 || first["title"] != "今晚集合" || first["body"] != "请提前更新。\n码头见！" || first["tab"] != "公告" {
		t.Fatal("unexpected public news after quick publish")
	}
	p, err := f.store.ModPolicy(ctx)
	if err != nil || p.Revision != 3 || len(p.Rules) != 0 {
		t.Fatal("unexpected policy after UI rollback", err)
	}
}
