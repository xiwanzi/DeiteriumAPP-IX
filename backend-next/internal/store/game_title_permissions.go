package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"time"
)

// Snapshot is accepted only from an authenticated Core reporting its own live
// session. Missing permissions and an explicit negative permission differ.
type GameTitlePermissionSnapshot struct {
	Ready    bool     `json:"ready"`
	Sequence int64    `json:"sequence"`
	Granted  []string `json:"granted"`
	Denied   []string `json:"denied"`
}

var ErrTitlePermissionsPending = errors.New("title permissions pending")

type titlePermissions struct {
	ready    bool
	sequence int64
	granted  map[string]bool
	denied   map[string]bool
	key      string
}

func titleDigest(v any) string {
	data, _ := json.Marshal(v)
	return Digest(data)
}

func readTitlePermissions(in GameTitleAccess) (titlePermissions, error) {
	p := titlePermissions{granted: map[string]bool{DefaultTitleID: true}, denied: map[string]bool{}}
	grants := in.AllowedIDs
	var denied []string
	if snap := in.Permissions; snap != nil {
		if in.AllowedIDs != nil || snap.Sequence <= 0 {
			return p, ErrSocialInvalid
		}
		grants, denied, p.sequence = snap.Granted, snap.Denied, snap.Sequence
		p.ready = snap.Ready && slices.Contains(grants, DefaultTitleID)
	} else {
		// Legacy Core always includes the default when it has a real snapshot.
		p.ready = in.SessionEpoch == "" || slices.Contains(grants, DefaultTitleID)
	}
	if len(grants)+len(denied) > 2048 {
		return p, ErrSocialInvalid
	}
	for _, id := range grants {
		if !ValidSocialID(id) || len(id) > 64 {
			return p, ErrSocialInvalid
		}
		if p.ready {
			p.granted[id] = true
		}
	}
	for _, id := range denied {
		if !ValidSocialID(id) || len(id) > 64 || p.granted[id] {
			return p, ErrSocialInvalid
		}
		if p.ready {
			p.denied[id] = true
		}
	}
	// encoding/json serializes string-keyed maps in sorted key order.
	p.key = titleDigest([]any{p.granted, p.denied})
	return p, nil
}

type titleStreak struct {
	key         string
	since, last sql.NullTime
	reports     int
}

func (s *titleStreak) observe(now time.Time, key string) bool {
	if key == "" {
		*s = titleStreak{}
		return false
	}
	if s.key != key || !s.since.Valid || !s.last.Valid || now.Before(s.last.Time) ||
		now.Before(s.since.Time) || now.Sub(s.last.Time) > 7*time.Second {
		*s = titleStreak{key: key, since: sql.NullTime{Time: now, Valid: true}}
	}
	s.last = sql.NullTime{Time: now, Valid: true}
	s.reports++
	if s.reports >= 3 && now.Sub(s.since.Time) >= 10*time.Second {
		*s = titleStreak{}
		return true
	}
	return false
}

// The title player row is already locked. Sequence and pending state are
// persisted in that transaction, even when a poll returns a retryable 409.
func checkTitleReport(ctx context.Context, tx *sql.Tx, in GameTitleAccess, p titlePermissions,
	current GameTitlePlayer, published bool, now time.Time) (bool, error) {
	if in.SessionEpoch == "" {
		return false, nil
	} // internal catalog/history reconciliation only
	if in.SourceNode == "" || in.StillCurrent == nil || !in.StillCurrent() {
		return false, ErrUnauthorized
	}
	if in.TitleID == "" && in.ExpectedVersion > 0 && in.ExpectedVersion != current.Version {
		return false, ErrConflict
	}
	session := titleDigest([]string{in.SourceNode, in.SessionEpoch})
	var old string
	var last int64
	var streak titleStreak
	err := tx.QueryRowContext(ctx, `SELECT session_key,last_sequence,missing_key,missing_since,last_missing,report_count
       FROM game_title_permission_checks WHERE player_uuid=? FOR UPDATE`, in.PlayerUUID).Scan(
		&old, &last, &streak.key, &streak.since, &streak.last, &streak.reports)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return false, err
	}
	if old != session {
		streak = titleStreak{}
	} else if last > 0 && p.sequence <= last {
		return false, ErrConflict
	}

	pending := in.TitleID == "" && published && current.TitleID != DefaultTitleID &&
		!p.granted[current.TitleID] && !p.denied[current.TitleID]
	key := ""
	if pending && p.ready {
		key = titleDigest([]any{session, in.CatalogRevision, current.TitleID, current.Version, p.key})
	}
	if streak.observe(now, key) {
		pending = false
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO game_title_permission_checks
        (player_uuid,session_key,last_sequence,missing_key,missing_since,last_missing,report_count)
        VALUES(?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE session_key=VALUES(session_key),
        last_sequence=VALUES(last_sequence),missing_key=VALUES(missing_key),
        missing_since=VALUES(missing_since),last_missing=VALUES(last_missing),report_count=VALUES(report_count)`,
		in.PlayerUUID, session, p.sequence, streak.key, streak.since, streak.last, streak.reports)
	return pending, err
}
