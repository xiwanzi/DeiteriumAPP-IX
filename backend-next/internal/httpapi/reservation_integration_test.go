//go:build integration

package httpapi

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/identity"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

func reservationFixture(t *testing.T) *socialFixtureV2 {
	t.Helper()
	f := newSocialFixtureV2(t)
	deletionSQL(t, f, "UPDATE reservation_campaign SET cutoff=DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 2 DAY)")
	deletionSQL(t, f, "UPDATE identities SET profile_uuid=server_uuid")
	for i, name := range []string{"Dana", "Evan"} {
		u := store.User{ID: "social_" + name, PlayerRef: "player_" + name, GameID: name, ServerUUID: fmt.Sprintf("15d7e8c0-7a03-4caf-bba6-15704a9a28f%d", i), PasswordHash: "unused", Status: "active"}
		deletionSQL(t, f, `INSERT INTO identities(id,player_ref,server_uuid,profile_uuid,game_id,qq,password_hash,status,created_at,updated_at,legacy_fingerprint) VALUES(?,?,?,?,?,?,?,'active',UTC_TIMESTAMP(6),UTC_TIMESTAMP(6),?)`, u.ID, u.PlayerRef, u.ServerUUID, u.ServerUUID, u.GameID, fmt.Sprintf("7000%d", i), u.PasswordHash, strings.Repeat("0", 64))
		f.users[name] = u
	}
	if err := f.store.Grant(context.Background(), f.users["Alice"].ID, "platform.admin"); err != nil {
		t.Fatal(err)
	}
	return f
}

func TestReservationWebAndSharedLink(t *testing.T) {
	f := reservationFixture(t)
	deletionSQL(t, f, "UPDATE identities SET game_verified=FALSE,server_uuid=NULL WHERE id='social_Bob'")
	tokens := map[string]string{}
	for name, u := range f.users {
		tokens[name] = identity.Secret()
		if err := f.store.CreateSession(context.Background(), u, store.Digest([]byte(tokens[name])), "web", strings.Repeat("c", 43), time.Now().Add(time.Hour), ""); err != nil {
			t.Fatal(err)
		}
	}
	call := func(user, route string, in *store.ReservationCommand, want int) map[string]any {
		t.Helper()
		method := "GET"
		if in != nil {
			method = "POST"
			if in.RequestID == "" {
				in.RequestID = store.ID("test_")
			}
		}
		b, _ := json.Marshal(in)
		req, _ := http.NewRequest(method, f.http.URL+"/api/v1/"+route, bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", f.http.URL)
		if user != "" {
			req.AddCookie(&http.Cookie{Name: "deuterium_dev_session", Value: tokens[user]})
		}
		if user != "Carol" {
			req.Header.Set("X-CSRF-Token", strings.Repeat("c", 43))
		}
		r, err := f.http.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer r.Body.Close()
		var out map[string]any
		if err = json.NewDecoder(r.Body).Decode(&out); err != nil || r.StatusCode != want {
			t.Fatalf("%s %s: %d want %d error=%v %v", user, route, r.StatusCode, want, err, out["error"])
		}
		if want == 200 {
			return out["data"].(map[string]any)
		}
		return nil
	}
	cmd := func() *store.ReservationCommand { return &store.ReservationCommand{} }
	call("", "reservation/me", nil, 401)
	call("Dana", "admin/reservation", nil, 403)
	call("Carol", "reservation/book", cmd(), 403)
	call("Alice", "reservation/book", cmd(), 409)
	call("Alice", "admin/reservation/open", cmd(), 200)
	// A separate anonymous browser gets aggregate updates after commit.
	client := &http.Client{Timeout: 6 * time.Second}
	resp, e := client.Get(f.http.URL + "/api/v1/reservation/live")
	if e != nil {
		t.Fatal(e)
	}
	defer resp.Body.Close()
	reader := bufio.NewReader(resp.Body)
	event := func(n int) {
		t.Helper()
		line, e := reader.ReadString('\n')
		if e != nil || line != fmt.Sprintf("data: {\"count\":%d,\"phase\":\"open\"}\n", n) {
			t.Fatalf("unexpected live snapshot %q %v", line, e)
		}
		if sep, e := reader.ReadString('\n'); e != nil || sep != "\n" {
			t.Fatal("invalid event separator")
		}
	}
	event(0)
	book := cmd()
	call("Alice", "reservation/book", book, 200)
	event(1)
	resp.Body.Close()
	if call("Alice", "reservation/book", book, 200)["replay"] != true {
		t.Fatal("not idempotent")
	}
	call("Alice", "reservation/cancel", book, 409)
	call("Alice", "reservation/create", cmd(), 200)
	team := call("Alice", "reservation/me", nil, 200)["squadId"].(string)
	mine := call("Alice", "reservation/me", nil, 200)
	token := mine["shareToken"].(string)
	if len(token) != 43 || mine["friends"] != nil || mine["invites"] != nil {
		t.Fatal("invalid share contract")
	}
	fromLink := func() *store.ReservationCommand { return &store.ReservationCommand{Token: token, Book: true} }
	call("Bob", "reservation/accept", &store.ReservationCommand{SquadID: team, Book: true}, 409)
	call("Alice", "reservation/accept", fromLink(), 409)
	call("Dana", "reservation/accept", &store.ReservationCommand{Token: strings.Repeat("z", 43), Book: true}, 409)
	if invite := call("Bob", "reservation/preview", fromLink(), 200); invite["name"] != "Alice" || invite["size"] != float64(1) {
		t.Fatal("wrong preview")
	}
	call("Bob", "reservation/accept", &store.ReservationCommand{Token: token}, 409)
	join := fromLink()
	call("Bob", "reservation/accept", join, 200)
	if call("Bob", "reservation/accept", join, 200)["replay"] != true {
		t.Fatal("double acceptance")
	}
	call("Bob", "reservation/accept", fromLink(), 409)
	if call("Bob", "reservation/me", nil, 200)["shareToken"] != nil {
		t.Fatal("non-leader received token")
	}
	if call("", "reservation/public", nil, 200)["count"] != float64(2) {
		t.Fatal("count")
	}
	if len(call("Bob", "reservation/me", nil, 200)["members"].([]any)) != 2 {
		t.Fatal("seat")
	}
	if report := call("Alice", "admin/reservation?q=alice", nil, 200); report["matches"] != float64(2) || report["accepted"] != float64(1) {
		t.Fatal(report)
	}
	call("Bob", "reservation/leave", &store.ReservationCommand{SquadID: team}, 200)
	call("Evan", "reservation/accept", fromLink(), 200)
	call("Bob", "reservation/accept", fromLink(), 200)
	if call("Alice", "reservation/me", nil, 200)["shareToken"] != token {
		t.Fatal("must reuse link")
	}
	var n int
	if err := f.store.DB.QueryRow("SELECT COUNT(*) FROM social_friends_v2").Scan(&n); err != nil || n != 0 {
		t.Fatal("unwanted social writes", n, err)
	}
	call("Alice", "admin/reservation/pause", cmd(), 200)
	call("Bob", "reservation/cancel", &store.ReservationCommand{SquadID: team}, 409)
	call("Alice", "admin/reservation/open", cmd(), 200)
	call("Alice", "reservation/disband", &store.ReservationCommand{SquadID: team}, 200)
	call("Dana", "reservation/preview", fromLink(), 409)
	call("Dana", "reservation/accept", fromLink(), 409)
	call("Evan", "reservation/cancel", cmd(), 200)
	call("Bob", "reservation/cancel", cmd(), 200)
	if call("", "reservation/public", nil, 200)["count"] != float64(1) {
		t.Fatal("cancel count")
	}
}

func TestReservationConcurrentLastSeatAndFreeze(t *testing.T) {
	f := reservationFixture(t)
	s := f.store
	ctx := context.Background()
	call := func(user, op string, in store.ReservationCommand) store.ReservationResult {
		t.Helper()
		in.RequestID = store.ID("qa_")
		r, err := s.ApplyReservation(ctx, f.users[user].ID, op, in)
		if err != nil {
			t.Fatalf("%s %v", op, err)
		}
		return r
	}
	blank := store.ReservationCommand{}
	call("Alice", "open", blank)
	call("Alice", "create", store.ReservationCommand{Book: true})
	mine, err := s.MyReservation(ctx, f.users["Alice"])
	if err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	results := make(chan error, 2)
	start := make(chan struct{})
	for i, user := range []string{"Bob", "Carol", "Dana", "Evan"} {
		token := mine.ShareToken
		in := store.ReservationCommand{RequestID: store.ID("qa_"), Token: token, Book: true}
		if i < 2 {
			call(user, "accept", in)
			continue
		}
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			_, e := s.ApplyReservation(ctx, f.users[user].ID, "accept", in)
			results <- e
		}()
	}
	close(start)
	wg.Wait()
	close(results)
	success := 0
	for e := range results {
		if e == nil {
			success++
		} else if !errors.Is(e, store.ErrReservationFull) {
			t.Fatal(e)
		}
	}
	if success != 1 {
		t.Fatal("expected one winner")
	}
	report, err := s.ReservationReport(ctx, "", 1)
	if err != nil || report.Count != 4 || report.Full != 1 || report.Accepted != 3 {
		t.Fatal(report, err)
	}
	deletionSQL(t, f, `UPDATE reservation_campaign SET cutoff=UTC_TIMESTAMP(6)`)
	_, err = s.ApplyReservation(ctx, f.users["Alice"].ID, "disband", store.ReservationCommand{RequestID: store.ID("qa_"), SquadID: mine.SquadID})
	if !errors.Is(err, store.ErrReservationFrozen) {
		t.Fatal(err)
	}
	if err = s.FreezeReservations(ctx); err != nil {
		t.Fatal(err)
	}
	deletionSQL(t, f, "UPDATE identities SET status='blocked' WHERE id='social_Alice'")
	frozen, err := s.PublicReservations(ctx)
	if err != nil || frozen.Count != 4 || frozen.FrozenAt == nil {
		t.Fatal(frozen, err)
	}
}
