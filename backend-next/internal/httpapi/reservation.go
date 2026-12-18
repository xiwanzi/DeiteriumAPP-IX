package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

const reservationBase = "/api/v1/reservation/"
const reservationAdmin = "/api/v1/admin/reservation"

var reservationWrites = []string{"book", "cancel", "create", "leave", "disband", "avatar", "preview", "accept"}

func reservationPlayerRoute(method, path string) bool {
	if method == http.MethodGet {
		return path == reservationBase+"me"
	}
	if method != http.MethodPost {
		return false
	}
	for _, op := range reservationWrites {
		if path == reservationBase+op {
			return true
		}
	}
	return false
}

type reservationCache struct {
	sync.Mutex
	value    store.ReservationPublic
	expires  time.Time
	requests map[string]int
	window   time.Time
	changed  chan struct{}
}

func (c *reservationCache) allow(id string) bool {
	c.Lock()
	defer c.Unlock()
	if time.Since(c.window) >= time.Minute {
		c.window = time.Now()
		c.requests = make(map[string]int)
	}
	c.requests[id]++
	return c.requests[id] <= 90
}
func (s *Server) reservationClock() {
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-s.ctx.Done():
			return
		case <-ticker.C:
		}
		ctx, cancel := context.WithTimeout(s.ctx, 10*time.Second)
		err := s.Store.FreezeReservations(ctx)
		cancel()
		if err != nil && s.ctx.Err() == nil {
			log.Print("reservation: unable to check campaign cutoff, will retry")
		}
	}
}
func (s *Server) registerReservation(mux *http.ServeMux) {
	mux.HandleFunc("GET "+reservationBase+"public", s.publicReservation)
	mux.HandleFunc("GET "+reservationBase+"live", s.reservationEvents)
	mux.HandleFunc("GET "+reservationBase+"me", s.playerReservation)
	for _, op := range reservationWrites {
		mux.HandleFunc("POST "+reservationBase+op, s.playerReservation)
	}
	mux.HandleFunc("GET "+reservationAdmin, s.adminReservation)
	mux.HandleFunc("POST "+reservationAdmin+"/open", s.adminReservation)
	mux.HandleFunc("POST "+reservationAdmin+"/pause", s.adminReservation)
}
func (s *Server) reservationSnapshot(ctx context.Context) (store.ReservationPublic, <-chan struct{}, error) {
	c := &s.reservation
	c.Lock()
	defer c.Unlock()
	if c.changed == nil {
		c.changed = make(chan struct{})
	}
	if !time.Now().Before(c.expires) {
		v, err := s.Store.PublicReservations(ctx)
		if err != nil {
			return v, nil, err
		}
		c.value = v
		c.expires = time.Now().Add(time.Second)
	}
	return c.value, c.changed, nil
}
func (s *Server) publicReservation(w http.ResponseWriter, r *http.Request) {
	v, _, err := s.reservationSnapshot(r.Context())
	if err != nil {
		failError(w, r, err)
		return
	}
	success(w, r, v)
}

// Never push account or invite data to public listeners. The
// channel is captured under the same lock as its snapshot, so a commit
// between the initial write and select is still observed.
func (s *Server) reservationEvents(w http.ResponseWriter, r *http.Request) {
	if r.Method != "GET" || s.ctx.Err() != nil {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("X-Accel-Buffering", "no")
	w.Header().Set("Cache-Control", "no-store, no-transform")
	rc := http.NewResponseController(w)
	pulse := time.NewTicker(12 * time.Second)
	defer pulse.Stop()
	defer rc.SetWriteDeadline(time.Time{})
	previous := -1
	phase := ""
	for {
		snap, changed, err := s.reservationSnapshot(r.Context())
		if err != nil {
			return
		}
		packet := []byte(": heartbeat\n\n")
		if snap.Count != previous || snap.Phase != phase {
			data, _ := json.Marshal(struct {
				Count int    `json:"count"`
				Phase string `json:"phase"`
			}{snap.Count, snap.Phase})
			packet = []byte("data: " + string(data) + "\n\n")
			previous, phase = snap.Count, snap.Phase
		}
		_ = rc.SetWriteDeadline(time.Now().Add(10 * time.Second))
		if _, err = w.Write(packet); err != nil {
			return
		}
		if err = rc.Flush(); err != nil {
			return
		}
		if phase == "frozen" {
			return
		}
		select {
		case <-s.ctx.Done():
			return
		case <-r.Context().Done():
			return
		case <-pulse.C:
		case <-changed:
			// Coalesce a burst of simultaneous bookings.
			select {
			case <-time.After(200 * time.Millisecond):
			case <-r.Context().Done():
				return
			}
		}
	}
}
func reservationReply(w http.ResponseWriter, r *http.Request, v any, err error) {
	if err == nil {
		success(w, r, v)
		return
	}
	var e store.ReservationError
	if !errors.As(err, &e) {
		failError(w, r, err)
		return
	}
	code := "RESERVATION_CONFLICT"
	switch e {
	case store.ErrReservationLink:
		code = "INVITE_INVALID"
	case store.ErrReservationFull:
		code = "SQUAD_FULL"
	case store.ErrReservationProfile:
		code = "PROFILE_REQUIRED"
	case store.ErrReservationFrozen, store.ErrReservationClosed:
		code = "RESERVATION_CLOSED"
	}
	failure(w, r, 409, code, e.Error())
}
func (s *Server) reservationWrite(w http.ResponseWriter, r *http.Request, u store.User, op string) {
	if !s.reservation.allow(u.ID) {
		failError(w, r, store.ErrRateLimited)
		return
	}
	var in store.ReservationCommand
	if err := body(w, r, &in); err != nil {
		failError(w, r, err)
		return
	}
	if op == "preview" {
		v, err := s.Store.PreviewReservationInvite(r.Context(), u.ID, in.Token)
		reservationReply(w, r, v, err)
		return
	}
	result, err := s.Store.ApplyReservation(r.Context(), u.ID, op, in)
	if err == nil && !result.Replay && (op == "book" || op == "create" || op == "cancel" || op == "accept" || op == "open" || op == "pause") {
		s.reservation.Lock()
		s.reservation.expires = time.Time{}
		if s.reservation.changed != nil {
			close(s.reservation.changed)
			s.reservation.changed = nil
		}
		s.reservation.Unlock()
	}
	reservationReply(w, r, result, err)
}
func (s *Server) playerReservation(w http.ResponseWriter, r *http.Request) {
	v, err := s.authenticate(r)
	if err != nil {
		failError(w, r, err)
		return
	}
	if v.Kind != "web" || !reservationPlayerRoute(r.Method, r.URL.Path) {
		failError(w, r, ErrForbidden)
		return
	}
	if r.Method == http.MethodGet {
		me, e := s.Store.MyReservation(r.Context(), v.User)
		reservationReply(w, r, me, e)
		return
	}
	s.reservationWrite(w, r, v.User, r.URL.Path[len(reservationBase):])
}
func (s *Server) adminReservation(w http.ResponseWriter, r *http.Request) {
	u, err := s.admin(r, "platform.admin")
	if err != nil {
		failError(w, r, err)
		return
	}
	if r.Method == http.MethodPost {
		s.reservationWrite(w, r, u, r.URL.Path[len(reservationAdmin)+1:])
		return
	}
	page := 1
	if raw := r.URL.Query().Get("page"); raw != "" {
		page, _ = strconv.Atoi(raw)
	}
	out, e := s.Store.ReservationReport(r.Context(), r.URL.Query().Get("q"), page)
	reservationReply(w, r, out, e)
}
