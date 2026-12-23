//go:build integration

package httpapi

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/notify"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

// Exercise the release build with two real browser contexts, the official
// account dialog, Web sessions and an isolated MariaDB. No external mail or
// profile lookup. The QA mailbox is read via a private pipe, never HTTP.
func TestReservationBrowser(t *testing.T) {
	if os.Getenv("IX_RESERVATION_BROWSER") != "yes" {
		t.Skip("set IX_RESERVATION_BROWSER=yes with Chrome, Playwright and both dist builds")
	}
	root, err := filepath.Abs("../../..")
	if err != nil {
		t.Fatal(err)
	}
	site := filepath.Join(root, "preregistration-preview-v7")
	app := filepath.Join(root, "web-app", "dist")
	f := mailSupportFixture(t)
	fastLoginUser(t, f, "Alice", "local-qa-visit-2026")
	fastLoginUser(t, f, "Bob", "local-qa-visit-2026")
	deletionSQL(t, f, "UPDATE identities SET profile_uuid=server_uuid")
	deletionSQL(t, f, `UPDATE reservation_campaign SET cutoff=DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 1 DAY),phase='open'`)
	f.app.AdmissionResolver = func(_ context.Context, name string) (store.AdmissionProfile, error) {
		id := admissionTestUUID
		if u, ok := f.users[name]; ok {
			id = u.ServerUUID
		}
		return store.AdmissionProfile{Name: name, UUID: id}, nil
	}
	routes := reservationTestMux(root, site, app, f)
	live := httptest.NewServer(routes)
	defer live.Close()
	f.app.Config.PublicOrigin = live.URL
	ctx, cancel := context.WithTimeout(context.Background(), 125*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "node", filepath.Join(site, "source", "tests", "reservation.cjs"), live.URL)
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	pipe, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err = cmd.Start(); err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	defer pipe.Close()
	tick := time.NewTicker(150 * time.Millisecond)
	defer tick.Stop()
	for {
		select {
		case err = <-done:
			if err != nil {
				t.Fatal(err)
			}
			return
		case <-tick.C:
			var cipher string
			err = f.store.DB.QueryRow(`SELECT m.payload_cipher FROM mail_outbox m JOIN email_verifications v ON v.verification_id=m.reference_id WHERE v.email='reserve-qa@example.com' AND v.purpose='register' ORDER BY v.created_at DESC LIMIT 1`).Scan(&cipher)
			if errors.Is(err, sql.ErrNoRows) {
				continue
			}
			if err != nil {
				t.Fatal(err)
			}
			raw, e := notify.Open(f.app.Config.SMTPKey, cipher)
			if e != nil {
				t.Fatal(e)
			}
			var mail notify.VerificationMail
			if e = json.Unmarshal([]byte(raw), &mail); e != nil {
				t.Fatal(e)
			}
			if _, e = fmt.Fprintln(pipe, mail.Code); e != nil {
				t.Fatal(e)
			}
			pipe.Close()
			tick.Stop()
		}
	}
}

func reservationTestMux(root, site, app string, f *socialFixtureV2) *http.ServeMux {
	routes := http.NewServeMux()
	routes.Handle("/api/", f.http.Config.Handler)
	routes.Handle("/reserve/", http.StripPrefix("/reserve/", http.FileServer(http.Dir(filepath.Join(site, "dist")))))
	for _, filename := range []string{"account-auth.js", "account-session.js"} {
		routes.HandleFunc("/"+filename, func(w http.ResponseWriter, r *http.Request) {
			http.ServeFile(w, r, filepath.Join(root, "official-web", filename))
		})
	}
	routes.HandleFunc("/web-config.json", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"mode": "connected", "configured": true, "version": "2.0.57"})
	})
	routes.HandleFunc("/admin", func(w http.ResponseWriter, r *http.Request) { http.ServeFile(w, r, filepath.Join(app, "index.html")) })
	routes.Handle("/", http.FileServer(http.Dir(app)))
	return routes
}
