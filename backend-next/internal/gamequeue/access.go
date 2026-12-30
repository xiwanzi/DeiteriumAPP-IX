package gamequeue

import (
	"context"
	"database/sql"
	"strings"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

// Check also serves the legacy gateway, which requires ACTIVE and a positive
// version for any success. A registration never creates a whitelist entry.
func (e *Engine) Check(ctx context.Context, db *sql.DB, id string) (store.AdmissionAccess, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if err := e.load(ctx, db); err != nil {
		return store.AdmissionAccess{}, err
	}
	return check(ctx, db, e.current.Policy.AccessMode, id)
}

func check(ctx context.Context, db *sql.DB, mode, id string) (store.AdmissionAccess, error) {
	if !store.ValidAdmissionUUID(id) {
		return store.AdmissionAccess{}, store.ErrSocialInvalid
	}
	entries, err := lookup(ctx, db, mode, []any{id})
	if err != nil {
		return store.AdmissionAccess{}, err
	}
	if a, ok := entries[id]; ok {
		return a, nil
	}
	if mode == Whitelist {
		return store.AdmissionAccess{Status: "NONE", Message: "你还没有取得通行许可，请先申请白名单。"}, nil
	}
	return store.AdmissionAccess{Status: "NONE", Message: "请先在官网 www.deuteriumix.com 使用当前正版游戏账号注册。已注册仍无法进入，请联系管理组。"}, nil
}

func (e *Engine) recheckPending(ctx context.Context, db *sql.DB) error {
	if len(e.index) == 0 {
		return nil
	}
	ids := make([]any, 0, len(e.index))
	for _, p := range e.index {
		ids = append(ids, p.ID)
	}
	entries, err := lookup(ctx, db, e.current.Policy.AccessMode, ids)
	if err != nil {
		return err
	}
	for _, p := range e.index {
		if !entries[p.ID].Allowed {
			delete(e.current.Players, p.ID)
		}
	}
	return nil
}

// Both single and batch checks use the same registration predicate. New
// registrations have only profile_uuid. A verified legacy account may only
// have server_uuid. Reject contradictory or ambiguous associations.
func lookup(ctx context.Context, db *sql.DB, mode string, ids []any) (map[string]store.AdmissionAccess, error) {
	marks := strings.Repeat("?,", len(ids)-1) + "?"
	var query string
	switch mode {
	case Whitelist:
		query = "SELECT server_uuid,status,version FROM admission_entries WHERE server_uuid IN (" + marks + ")"
	case Registered:
		query = `SELECT COALESCE(i.profile_uuid,i.server_uuid),'ACTIVE',1
			FROM identities i
			WHERE i.status='active' AND (
				(i.profile_uuid IN (` + marks + `) AND i.game_verified=FALSE AND i.server_uuid IS NULL)
				OR (i.server_uuid IN (` + marks + `) AND i.game_verified=TRUE AND (i.profile_uuid IS NULL OR i.profile_uuid=i.server_uuid))
			) AND NOT EXISTS (
				SELECT 1 FROM identities other WHERE other.id<>i.id AND other.status<>'deleted'
				AND (other.profile_uuid=COALESCE(i.profile_uuid,i.server_uuid) OR other.server_uuid=COALESCE(i.profile_uuid,i.server_uuid))
			)`
		ids = append(ids, ids...)
	default:
		return nil, ErrInvalid
	}
	rows, err := db.QueryContext(ctx, query, ids...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make(map[string]store.AdmissionAccess, len(ids))
	for rows.Next() {
		var id string
		var a store.AdmissionAccess
		if err := rows.Scan(&id, &a.Status, &a.Version); err != nil {
			return nil, err
		}
		a.Allowed = a.Status == "ACTIVE"
		if !a.Allowed {
			a.Message = "你的通行许可已被移除，请联系管理组。"
		}
		out[id] = a
	}
	return out, rows.Err()
}
