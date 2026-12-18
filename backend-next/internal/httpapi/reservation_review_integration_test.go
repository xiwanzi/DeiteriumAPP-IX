//go:build integration

package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/identity"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
	"testing"
)

// Disposable local review only. This _test.go file is never compiled into
// deuterium. testdb.New accepts only loopback TCP with a fresh random schema.
func TestReservationLocalReview(t *testing.T) {
	if os.Getenv("IX_LOCAL_REVIEW") != "4320" {
		t.Skip("interactive local review only")
	}
	const host = "127.0.0.1:4320"
	const origin = "http://" + host
	root, err := filepath.Abs("../../..")
	if err != nil {
		t.Fatal(err)
	}
	f := reservationFixture(t)
	pw := identity.Secret()
	for _, id := range []string{"Alice", "Bob", "Carol", "Dana", "Evan"} {
		fastLoginUser(t, f, id, pw)
	}
	deletionSQL(t, f, "UPDATE reservation_campaign SET cutoff='2026-12-31 04:00:00',phase='open'")
	f.app.Config.PublicOrigin = origin
	f.app.AdmissionResolver = func(_ context.Context, name string) (store.AdmissionProfile, error) {
		if user, ok := f.users[name]; ok {
			return store.AdmissionProfile{Name: name, UUID: user.ServerUUID}, nil
		}
		return store.AdmissionProfile{}, errAdmissionPlayerMissing
	}
	routes := reservationTestMux(root, filepath.Join(root, "preregistration-preview-v7"), filepath.Join(root, "web-app", "dist"), f)
	routes.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'")
		fmt.Fprint(w, `<!doctype html><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1"><title>公测预约 · 本机验收</title>
  <style>*{box-sizing:border-box}body{margin:0;background:#0c1016;color:#f4f4f0;font:16px/1.7 "Microsoft YaHei",sans-serif}main{max-width:640px;padding:9vh 24px;margin:auto}b,a{color:#ffef50;letter-spacing:.08em}p{color:#bcc0c8}h1{margin:18px 0 0}form{display:grid;gap:10px;margin:30px 0}button{border:0;background:#202630;color:white;font:inherit;padding:14px;text-align:left;cursor:pointer}button:first-child,button:hover{background:#ffef50;color:#0c1016}a{margin-right:18px}</style>
  <main><b>DEUTERIUM IX　/　LOCAL</b><h1>公测预约验收</h1>
  <p>仅连接本机测试库。使用以下测试身份，无需填写真实账号与密码。用另一个浏览器或无痕窗口登录其他测试账号，再打开队长复制的链接。</p>
  <form method="post" action="/choose"><button name="as" value="Alice">Alice　队长 · 前往预约　↗</button>
  <button name="as" value="Bob">Bob</button><button name="as" value="Carol">Carol</button>
  <button name="as" value="Dana">Dana</button><button name="as" value="Evan">Evan</button>
  <button name="as" value="admin">Alice　查看管理后台　↗</button></form>
  <a href="/reserve/">当前账号进入预约页</a><a href="/admin?section=reservation">后台</a></main>`)
	})
	routes.HandleFunc("POST /choose", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Origin") != origin {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		name := r.PostFormValue("as")
		dest := "/reserve/"
		if name == "admin" {
			name = "Alice"
			dest = "/admin?section=reservation"
		}
		if _, ok := f.users[name]; !ok {
			w.WriteHeader(400)
			return
		}
		token, session, err := f.app.Identity.Login(r.Context(), name, pw, "127.0.0.1", "web")
		if err != nil {
			w.WriteHeader(503)
			return
		}
		if previous, e := r.Cookie(f.app.cookieName()); e == nil {
			_ = f.store.Revoke(r.Context(), store.Digest([]byte(previous.Value)))
		}
		f.app.setCookie(w, token, session.ExpiresAt)
		http.Redirect(w, r, dest, http.StatusSeeOther)
	})
	// Only expose this review surface to the local browser. The normal
	// account dialog is covered by the separate automated browser fixture.
	srv := http.Server{Addr: host, ReadHeaderTimeout: 5 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != host {
			w.WriteHeader(403)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		routes.ServeHTTP(w, r)
	})}
	timeout := time.AfterFunc(6*time.Hour, func() { srv.Close() })
	defer timeout.Stop()
	if err = srv.ListenAndServe(); err != http.ErrServerClosed {
		t.Fatal(err)
	}
}
