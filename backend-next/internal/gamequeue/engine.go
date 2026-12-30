package gamequeue

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"
	"sync"
	"time"
)

// Engine serializes admissions, not network waits. The single active Go process
// flushes queue heartbeats with the next gateway tick. Decisions commit before reply.
// Concurrent owners can never both commit the same revision.
type Engine struct {
	mu       sync.Mutex
	current  *State
	index    map[string]*Player
	revision int64
}

// Connection binds observations to a single authenticated login across server transfers.
func (e *Engine) Connection(id string) (conn, name string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.current != nil && e.current.fresh(time.Now().UnixMilli()) {
		if p := e.current.Players[id]; p != nil && (p.Phase == Online || p.Phase == Joining) {
			return p.Conn, p.Name
		}
	}
	return "", ""
}

func (e *Engine) load(ctx context.Context, db *sql.DB) error {
	if e.current != nil {
		return nil
	}
	var raw []byte
	if err := db.QueryRowContext(ctx, "SELECT revision,snapshot FROM game_admission_runtime WHERE cluster_id=1").Scan(&e.revision, &raw); err != nil {
		return err
	}
	state := New()
	if e.revision != 0 {
		if err := json.Unmarshal(raw, state); err != nil {
			return err
		}
		if !state.Policy.Valid() || state.Players == nil || state.Grants == nil || state.Pulse == nil {
			return ErrInvalid
		}
	}
	e.current = state
	e.reindex()
	return nil
}
func (e *Engine) reindex() {
	e.index = map[string]*Player{}
	for _, p := range e.current.Players {
		if p.Watch != "" {
			e.index[p.Watch] = p
		}
	}
}
func (e *Engine) commit(ctx context.Context, db *sql.DB, admin *Edit, actor string) error {
	raw, err := json.Marshal(e.current)
	if err != nil {
		return err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	r, err := tx.ExecContext(ctx, "UPDATE game_admission_runtime SET revision=revision+1,snapshot=?,updated_at=UTC_TIMESTAMP(3) WHERE cluster_id=1 AND revision=?", raw, e.revision)
	if err != nil {
		return err
	}
	n, err := r.RowsAffected()
	if err != nil || n != 1 {
		return ErrConflict
	}
	if admin != nil {
		change, err := json.Marshal(admin)
		if err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO game_admission_history(revision,actor_id,change_json,created_at) VALUES(?,?,?,UTC_TIMESTAMP(3))", e.current.Revision, actor, change); err != nil {
			return err
		}
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	e.revision++
	e.reindex()
	return nil
}
func (e *Engine) Run(ctx context.Context, db *sql.DB, role string, q Request, admin *Edit, actor string) (any, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if err := e.load(ctx, db); err != nil {
		return nil, err
	}
	now := time.Now().UnixMilli()
	s := e.current
	var reply Result
	switch role {
	case "view":
		return s.Overview(now), nil
	case "admin":
		if err := s.Edit(*admin, actor, now); err != nil {
			return nil, err
		}
	case "watch":
		p := e.index[q.Watch]
		if p == nil {
			return answer("EXPIRED"), nil
		}
		if q.Op == "status" {
			if s.fresh(now) && (p.Phase == Offered && now >= p.Until || p.Phase == Waiting && now > max(p.KeepUntil, p.Seen+ttl(s.Policy.KeepQueue))) {
				return answer("EXPIRED"), nil
			}
			p.Seen = now
			p.KeepUntil = 0
			if !s.fresh(now) {
				return Result{State: "PAUSED", Wait: (now - p.Since) / 1000}, nil
			}
			return s.status(p, now), nil
		}
		reply = s.Watch(q.Watch, now, true)
	case "gateway":
		// Re-check all pending identities before scheduling new offers. Queued
		// users never inherit an old whitelist decision after revocation.
		if q.Op == "sync" && len(e.index) > 0 {
			ids := make([]any, 0, len(e.index))
			for _, p := range e.index {
				ids = append(ids, p.ID)
			}
			marks := strings.Repeat("?,", len(ids)-1) + "?"
			rows, err := db.QueryContext(ctx, "SELECT server_uuid FROM admission_entries WHERE status='ACTIVE' AND server_uuid IN ("+marks+")", ids...)
			if err != nil {
				return nil, err
			}
			allowed := map[string]bool{}
			for rows.Next() {
				var id string
				if err = rows.Scan(&id); err != nil {
					rows.Close()
					return nil, err
				}
				allowed[id] = true
			}
			rows.Close()
			if err = rows.Err(); err != nil {
				return nil, err
			}
			for _, p := range e.index {
				if !allowed[p.ID] {
					delete(s.Players, p.ID)
				}
			}
		}
		reply = s.Gateway(q, now)
	default:
		reply = s.Node(role, q, now)
	}
	if err := e.commit(ctx, db, admin, actor); err != nil {
		e.current = nil
		e.index = nil
		return nil, err
	}
	if admin != nil {
		return s.Overview(now), nil
	}
	return reply, nil
}
