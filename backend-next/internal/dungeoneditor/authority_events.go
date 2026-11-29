package dungeoneditor

import (
	"context"
	"encoding/json"
	"net/http"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"
)

type AuthorityEvents struct {
	seen    atomic.Int64
	updates chan struct{}
}

func NewAuthorityEvents() *AuthorityEvents {
	return &AuthorityEvents{updates: make(chan struct{}, 1)}
}

func (e *AuthorityEvents) Updates() <-chan struct{} { return e.updates }

func (e *AuthorityEvents) LastSeen() time.Time {
	if e == nil {
		return time.Time{}
	}
	if seen := e.seen.Load(); seen != 0 {
		return time.UnixMilli(seen)
	}
	return time.Time{}
}

func (e *AuthorityEvents) changed() {
	select {
	case e.updates <- struct{}{}:
	default:
	}
}

func (e *AuthorityEvents) Serve(w http.ResponseWriter, r *http.Request) {
	rc := http.NewResponseController(w)
	_ = rc.SetReadDeadline(time.Time{})
	_ = rc.SetWriteDeadline(time.Time{})
	conn, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	defer conn.CloseNow()
	conn.SetReadLimit(4096)
	e.seen.Store(time.Now().UnixMilli())
	e.changed()
	for {
		ctx, cancel := context.WithTimeout(r.Context(), 50*time.Second)
		kind, body, err := conn.Read(ctx)
		cancel()
		if err != nil {
			return
		}
		var event struct {
			Type      string `json:"type"`
			DungeonID string `json:"dungeonId"`
		}
		if kind != websocket.MessageText || json.Unmarshal(body, &event) != nil {
			return
		}
		switch event.Type {
		case "heartbeat":
			e.seen.Store(time.Now().UnixMilli())
		case "scene-published":
			if !ValidID(event.DungeonID) {
				return
			}
			e.seen.Store(time.Now().UnixMilli())
			e.changed()
		default:
			return
		}
	}
}
