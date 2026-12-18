package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	mods "github.com/xiwanzi/DeuteriumAPP/backend-next/internal/launchermods"
)

type ModPolicy struct {
	Revision int64       `json:"revision"`
	Digest   string      `json:"digest"`
	Rules    []mods.Rule `json:"rules"`
}

func (s *Store) ModPolicy(ctx context.Context) (ModPolicy, error) {
	var p ModPolicy
	var raw []byte
	err := s.DB.QueryRowContext(ctx, `SELECT s.revision,COALESCE(s.manifest_digest,''),p.rules_json
 FROM launcher_mod_state s JOIN launcher_mod_policies p ON s.revision=p.revision WHERE s.id=1`).Scan(&p.Revision, &p.Digest, &raw)
	if err == nil {
		err = json.Unmarshal(raw, &p.Rules)
	}
	return p, err
}
func (s *Store) ModDigestByLabel(ctx context.Context, label string) (string, error) {
	var digest string
	err := s.DB.QueryRowContext(ctx, "SELECT digest FROM launcher_mod_manifests WHERE resource_label=? ORDER BY created_at DESC LIMIT 1", label).Scan(&digest)
	return digest, err
}

func (s *Store) ModManifest(ctx context.Context, digest string) ([]byte, error) {
	var raw []byte
	err := s.DB.QueryRowContext(ctx, "SELECT payload FROM launcher_mod_manifests WHERE digest=?", digest).Scan(&raw)
	if err == nil && Digest(raw) != digest {
		err = errors.New("清单摘要错误")
	}
	return raw, err
}

type ModRevision struct {
	Revision  int64     `json:"revision"`
	CreatedAt time.Time `json:"createdAt"`
}

func (s *Store) ModRevisions(ctx context.Context) ([]ModRevision, error) {
	rows, err := s.DB.QueryContext(ctx, "SELECT revision,created_at FROM launcher_mod_policies ORDER BY revision DESC LIMIT 50")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var result []ModRevision
	for rows.Next() {
		var v ModRevision
		if err = rows.Scan(&v.Revision, &v.CreatedAt); err != nil {
			return nil, err
		}
		result = append(result, v)
	}
	return result, rows.Err()
}

func (s *Store) ModRulesAt(ctx context.Context, revision int64) ([]mods.Rule, error) {
	var data []byte
	var rules []mods.Rule
	if err := s.DB.QueryRowContext(ctx, "SELECT rules_json FROM launcher_mod_policies WHERE revision=?", revision).Scan(&data); err != nil {
		return nil, err
	}
	err := json.Unmarshal(data, &rules)
	return rules, err
}

type ModChange struct {
	ClientRequestID  string      `json:"clientRequestId"`
	ExpectedRevision int64       `json:"expectedRevision"`
	Digest           string      `json:"digest"`
	Restore          int64       `json:"restore"`
	Rules            []mods.Rule `json:"rules"`
}

func (s *Store) PublishModPolicy(ctx context.Context, actor string, input ModChange) (json.RawMessage, error) {
	return s.socialMutate(ctx, actor, "desktop-launcher.mods", input.ClientRequestID, input, func(tx *sql.Tx) (any, error) {
		if err := requirePlatformAdminTxV206(ctx, tx, actor); err != nil {
			return nil, err
		}
		var revision int64
		var digest string
		if err := tx.QueryRowContext(ctx, "SELECT revision,COALESCE(manifest_digest,'') FROM launcher_mod_state WHERE id=1 FOR UPDATE").Scan(&revision, &digest); err != nil {
			return nil, err
		}
		if revision != input.ExpectedRevision || digest == "" || input.Digest != digest {
			return nil, ErrSocialVersion
		}
		var raw []byte
		if err := tx.QueryRowContext(ctx, "SELECT payload FROM launcher_mod_manifests WHERE digest=?", digest).Scan(&raw); err != nil {
			return nil, err
		}
		var m mods.Manifest
		if Digest(raw) != digest || json.Unmarshal(raw, &m) != nil {
			return nil, ErrSocialInvalid
		}
		if _, conflict, err := mods.Preview(&m, input.Rules); err != nil || conflict {
			return nil, ErrSocialInvalid
		}
		data, _ := json.Marshal(input.Rules)
		if input.Restore != 0 {
			var old []byte
			if err := tx.QueryRowContext(ctx, "SELECT rules_json FROM launcher_mod_policies WHERE revision=?", input.Restore).Scan(&old); err != nil || string(old) != string(data) {
				return nil, ErrSocialInvalid
			}
		}
		revision++
		if _, err := tx.ExecContext(ctx, "INSERT INTO launcher_mod_policies(revision,rules_json,actor_id,restored_from,created_at) VALUES(?,?,?,NULLIF(?,0),UTC_TIMESTAMP(6))", revision, data, actor, input.Restore); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, "UPDATE launcher_mod_state SET revision=? WHERE id=1", revision); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, "INSERT INTO audit_events_next(actor_id,action,resource_id,created_at) VALUES(?,?,?,UTC_TIMESTAMP(6))", actor, "desktop-launcher.mods", revision); err != nil {
			return nil, err
		}
		return map[string]any{"revision": revision}, nil
	})
}

// Serialize against policy changes, including during recovery and first import.
func saveModManifest(ctx context.Context, tx *sql.Tx, m *mods.Manifest) error {
	var rules []mods.Rule
	var data []byte
	if err := tx.QueryRowContext(ctx, `SELECT p.rules_json FROM launcher_mod_state s JOIN launcher_mod_policies p ON s.revision=p.revision WHERE s.id=1 FOR UPDATE`).Scan(&data); err != nil {
		return err
	}
	if err := json.Unmarshal(data, &rules); err != nil {
		return err
	}
	if _, blocked, err := mods.Preview(m, rules); err != nil || blocked {
		return errors.New("当前禁止规则可能命中新版官方模组，请先调整规则")
	}
	raw, err := json.Marshal(m)
	if err != nil || len(raw) > 4<<20 {
		return errors.New("模组清单过大或无效")
	}
	digest := Digest(raw)
	if _, err = tx.ExecContext(ctx, `INSERT INTO launcher_mod_manifests(digest,resource_label,payload,created_at)
 VALUES(?,?,?,UTC_TIMESTAMP(6)) ON DUPLICATE KEY UPDATE digest=digest`, digest, m.Version, raw); err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, "UPDATE launcher_mod_state SET manifest_digest=? WHERE id=1", digest)
	return err
}

func (s *Store) ImportModManifest(ctx context.Context, index []byte, m *mods.Manifest) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var previous []byte
	if err = tx.QueryRowContext(ctx, "SELECT published_index FROM desktop_launcher_settings WHERE id=1 FOR UPDATE").Scan(&previous); err != nil {
		return err
	}
	if string(previous) != string(index) {
		return ErrSocialVersion
	}
	if err = saveModManifest(ctx, tx, m); err != nil {
		return err
	}
	return tx.Commit()
}
