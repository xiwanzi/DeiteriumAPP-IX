package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

type BackupHeartbeat struct {
	OS        string          `json:"osVersion"`
	Drive     string          `json:"backupDrive"`
	Total     int64           `json:"driveTotalBytes"`
	Free      int64           `json:"driveFreeBytes"`
	Used      int64           `json:"backupUsedBytes"`
	Manifest  json.RawMessage `json:"discoveredManifest"`
	ColdAt    *time.Time      `json:"s3LastSyncAt"`
	ColdBytes int64           `json:"s3LastDayBytes"`
	Degraded  bool            `json:"degraded"`
}

func (s *Store) RecordBackupHeartbeat(ctx context.Context, id, host string, h BackupHeartbeat) error {
	state := "ONLINE"
	if h.Degraded {
		state = "DEGRADED"
	}
	_, err := s.DB.ExecContext(ctx, `INSERT INTO backup_agents(agent_id,host_kind,os_version,status,
		backup_drive,drive_total_bytes,drive_free_bytes,backup_used_bytes,discovered_manifest_json,
		s3_last_sync_at,s3_last_day_bytes,last_heartbeat_at,updated_at)
		VALUES(?,?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))
		ON DUPLICATE KEY UPDATE os_version=VALUES(os_version),status=VALUES(status),
		backup_drive=VALUES(backup_drive),drive_total_bytes=VALUES(drive_total_bytes),
		drive_free_bytes=VALUES(drive_free_bytes),backup_used_bytes=VALUES(backup_used_bytes),
		discovered_manifest_json=VALUES(discovered_manifest_json),s3_last_sync_at=VALUES(s3_last_sync_at),
		s3_last_day_bytes=VALUES(s3_last_day_bytes),last_heartbeat_at=VALUES(last_heartbeat_at),
		updated_at=VALUES(updated_at)`, id, host, h.OS, state, h.Drive, h.Total, h.Free, h.Used,
		string(h.Manifest), h.ColdAt, h.ColdBytes)
	return err
}

func (s *Store) CreateBackupRun(ctx context.Context, agent, asset, actor, batch string, pin bool, note string) (BackupRun, bool, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return BackupRun{}, false, err
	}
	defer tx.Rollback()
	var layer string
	var enabled bool
	err = tx.QueryRowContext(ctx, "SELECT layer,backup_enabled FROM backup_asset_states WHERE asset_key=? FOR UPDATE", asset).Scan(&layer, &enabled)
	if err != nil {
		return BackupRun{}, false, err
	}
	if !enabled {
		return BackupRun{}, false, ErrBackupGate
	}
	current, err := scanBackupRun(tx.QueryRowContext(ctx, "SELECT "+backupRunColumns+
		" FROM backup_runs WHERE agent_id=? AND asset_key=? AND status='RUNNING' ORDER BY started_at DESC LIMIT 1", agent, asset))
	if err == nil {
		return current, false, tx.Commit()
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return BackupRun{}, false, err
	}
	id := ID("run_")
	if _, err = tx.ExecContext(ctx, `INSERT INTO backup_runs(run_id,batch_id,agent_id,asset_key,layer,trigger_source,
		triggered_by,status,pinned,pin_note,started_at) VALUES(?,?,?,?,?,'manual',?,'RUNNING',?,?,UTC_TIMESTAMP(3))`,
		id, batch, agent, asset, layer, actor, pin, note); err != nil {
		return BackupRun{}, false, err
	}
	result, err := scanBackupRun(tx.QueryRowContext(ctx, "SELECT "+backupRunColumns+" FROM backup_runs WHERE run_id=?", id))
	if err != nil {
		return BackupRun{}, false, err
	}
	return result, true, tx.Commit()
}

func (s *Store) RecordBackupRun(ctx context.Context, agent string, in BackupRun) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var layer string
	if err = tx.QueryRowContext(ctx, "SELECT layer FROM backup_asset_states WHERE asset_key=? FOR UPDATE", in.Asset).Scan(&layer); err != nil {
		return err
	}
	r, err := scanBackupRun(tx.QueryRowContext(ctx, "SELECT "+backupRunColumns+" FROM backup_runs WHERE run_id=? FOR UPDATE", in.ID))
	if errors.Is(err, sql.ErrNoRows) {
		if in.Source != "schedule" {
			return ErrConflict
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO backup_runs(run_id,batch_id,agent_id,asset_key,layer,trigger_source,status,started_at)
			VALUES(?,?,?,?,?,'schedule','RUNNING',?)`, in.ID, in.Batch, agent, in.Asset, layer, in.StartedAt)
	} else if err == nil {
		if r.Agent != agent || r.Asset != in.Asset || r.Batch != in.Batch {
			return ErrConflict
		}
		if r.Status != "RUNNING" {
			if r.Status != in.Status || !sameBackupID(r.KopiaID, in.KopiaID) {
				return ErrConflict
			}
			return tx.Commit()
		}
	}
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `UPDATE backup_runs SET status=?,kopia_snapshot_id=?,freeze_ms=?,mspt_p95_ms=?,
		mspt_p99_ms=?,vss_peak_bytes=?,duration_ms=?,logical_bytes=?,delta_bytes=?,db_log_position=?,sha256=?,
		error_message=?,started_at=?,finished_at=? WHERE run_id=?`, in.Status, in.KopiaID, in.FreezeMS, in.MSPTP95, in.MSPTP99,
		in.VSSPeak, in.DurationMS, in.LogicalBytes, in.DeltaBytes, in.DBLogPosition, in.SHA256, in.Error, in.StartedAt,
		in.FinishedAt, in.ID)
	if err != nil {
		return err
	}
	if in.Status != "RUNNING" {
		_, err = tx.ExecContext(ctx, `UPDATE backup_asset_states SET last_backup_status=?,last_backup_at=?,updated_at=UTC_TIMESTAMP(3)
			WHERE asset_key=? AND (last_backup_at IS NULL OR last_backup_at<=?)`, in.Status, in.FinishedAt, in.Asset, in.FinishedAt)
		if err != nil {
			return err
		}
	}
	return tx.Commit()
}

func sameBackupID(a, b *string) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

func (s *Store) PinBackupRun(ctx context.Context, run BackupRun, pin bool, note string) (BackupRun, error) {
	res, err := s.DB.ExecContext(ctx, "UPDATE backup_runs SET pinned=?,pin_note=? WHERE run_id=? AND agent_id=? AND status='SUCCEEDED' AND kopia_snapshot_id=?",
		pin, note, run.ID, run.Agent, run.KopiaID)
	if err != nil {
		return BackupRun{}, err
	}
	count, err := res.RowsAffected()
	if err != nil {
		return BackupRun{}, err
	}
	latest, err := s.BackupRun(ctx, run.ID)
	if err != nil {
		return BackupRun{}, err
	}
	if count == 0 && (latest.Pinned != pin || latest.PinNote != note) {
		return BackupRun{}, ErrConflict
	}
	return latest, nil
}
