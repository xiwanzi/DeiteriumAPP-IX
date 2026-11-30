package store

import (
	"context"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"
)

type BackupPlayerSnapshot struct {
	ID         string    `json:"snapshotId"`
	PlayerUUID string    `json:"-"`
	PlayerName string    `json:"-"`
	Domain     string    `json:"-"`
	Server     string    `json:"sourceServer"`
	Trigger    string    `json:"triggerReason"`
	History    string    `json:"syncHistoryRef"`
	SHA256     string    `json:"-"`
	Path       string    `json:"-"`
	Bytes      int       `json:"blobSizeBytes"`
	ExpLevel   int       `json:"expLevel"`
	Location   string    `json:"locationSummary"`
	Created    time.Time `json:"createdAt"`
	Expires    time.Time `json:"-"`
}

const backupSnapCols = `snapshot_id,player_uuid,player_name,inventory_domain,source_server,trigger_reason,
	sync_history_ref,content_sha256,blob_rel_path,blob_size_bytes,exp_level,location_summary,created_at,expires_at`

func scanBackupSnapshot(row interface{ Scan(...any) error }) (BackupPlayerSnapshot, error) {
	var v BackupPlayerSnapshot
	err := row.Scan(&v.ID, &v.PlayerUUID, &v.PlayerName, &v.Domain, &v.Server, &v.Trigger, &v.History,
		&v.SHA256, &v.Path, &v.Bytes, &v.ExpLevel, &v.Location, &v.Created, &v.Expires)
	return v, err
}

func (s *Store) FindBackupSnapshot(ctx context.Context, id string) (BackupPlayerSnapshot, error) {
	return scanBackupSnapshot(s.DB.QueryRowContext(ctx, "SELECT "+backupSnapCols+" FROM player_inventory_snapshots WHERE snapshot_id=?", id))
}

type PendingBackupRestore struct {
	Operation string    `json:"operationId"`
	Incident  string    `json:"incidentId"`
	Snapshot  string    `json:"sourceSnapshotId"`
	CreatedAt time.Time `json:"createdAt"`
}

type BackupPlayer struct {
	UUID      string                 `json:"playerUuid"`
	Name      string                 `json:"playerName"`
	Online    bool                   `json:"online"`
	Server    string                 `json:"currentServer,omitempty"`
	Domain    string                 `json:"inventoryDomain"`
	Pending   *PendingBackupRestore  `json:"pendingRestore"`
	Snapshots []BackupPlayerSnapshot `json:"snapshots"`
}

func (s *Store) BackupPlayerSnapshots(ctx context.Context, query, domain string) ([]BackupPlayer, error) {
	out := []BackupPlayer{}
	if domain == "mek" {
		return out, nil
	}
	uuids, err := s.DB.QueryContext(ctx, `SELECT player_uuid FROM player_inventory_snapshots
		WHERE inventory_domain=? AND (LOCATE(?,LOWER(player_name))>0 OR player_uuid=?)
		GROUP BY player_uuid ORDER BY MAX(created_at) DESC,player_uuid LIMIT 30`, domain, strings.ToLower(query), query)
	if err != nil {
		return nil, err
	}
	playerIDs := []string{}
	for uuids.Next() {
		var id string
		if err = uuids.Scan(&id); err != nil {
			uuids.Close()
			return nil, err
		}
		playerIDs = append(playerIDs, id)
	}
	err = uuids.Err()
	uuids.Close()
	if err != nil {
		return nil, err
	}
	for _, id := range playerIDs {
		rows, err := s.DB.QueryContext(ctx, "SELECT "+backupSnapCols+` FROM player_inventory_snapshots s
			WHERE player_uuid=? AND inventory_domain=? AND (expires_at>UTC_TIMESTAMP(3) OR EXISTS
			(SELECT 1 FROM pending_player_restores p WHERE p.source_snapshot_id=s.snapshot_id AND p.status='QUEUED'))
			ORDER BY created_at DESC,snapshot_id DESC LIMIT 30`, id, domain)
		if err != nil {
			return nil, err
		}
		player := BackupPlayer{UUID: id, Domain: domain, Snapshots: []BackupPlayerSnapshot{}}
		for rows.Next() {
			snap, scanErr := scanBackupSnapshot(rows)
			if scanErr != nil {
				rows.Close()
				return nil, scanErr
			}
			player.Snapshots = append(player.Snapshots, snap)
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return nil, err
		}
		if len(player.Snapshots) == 0 {
			continue
		}
		player.Name = player.Snapshots[0].PlayerName
		var pending PendingBackupRestore
		err = s.DB.QueryRowContext(ctx, `SELECT operation_id,incident_id,source_snapshot_id,created_at
			FROM pending_player_restores WHERE player_uuid=? AND inventory_domain=? AND status='QUEUED' ORDER BY created_at LIMIT 1`, id, domain).
			Scan(&pending.Operation, &pending.Incident, &pending.Snapshot, &pending.CreatedAt)
		if err == nil {
			player.Pending = &pending
		} else if !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
		out = append(out, player)
	}
	return out, nil
}

type BackupSnapshotIndex struct {
	ID               string    `json:"snapshotId"`
	PlayerUUID       string    `json:"playerUuid"`
	PlayerName       string    `json:"playerName"`
	Domain           string    `json:"domain"`
	Trigger          string    `json:"triggerReason"`
	History          string    `json:"syncHistoryRef"`
	SHA256           string    `json:"contentSha256"`
	Bytes            int       `json:"blobSizeBytes"`
	ExpLevel         int       `json:"expLevel"`
	Location         string    `json:"locationSummary"`
	Created          time.Time `json:"createdAt"`
	RestoreOperation string    `json:"restoreOperationId,omitempty"`
}

func backupSnapshotPath(sha string) (string, error) {
	raw, err := hex.DecodeString(sha)
	if err != nil || len(raw) != 32 || sha != strings.ToLower(sha) {
		return "", fmt.Errorf("invalid backup content hash")
	}
	return sha[:2] + "/" + sha + ".gz", nil
}

func (s *Store) AddBackupSnapshot(ctx context.Context, node string, in BackupSnapshotIndex) ([]string, error) {
	path, err := backupSnapshotPath(in.SHA256)
	if err != nil {
		return nil, err
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var enabled bool
	if err = tx.QueryRowContext(ctx, `SELECT backup_enabled FROM backup_asset_states WHERE asset_key='domain:survival' FOR UPDATE`).Scan(&enabled); err != nil {
		return nil, err
	}
	if !enabled {
		return nil, ErrBackupGate
	}
	prior, err := scanBackupSnapshot(tx.QueryRowContext(ctx, "SELECT "+backupSnapCols+" FROM player_inventory_snapshots WHERE snapshot_id=?", in.ID))
	if err == nil {
		if prior.PlayerUUID != in.PlayerUUID || prior.SHA256 != in.SHA256 || prior.Server != node || prior.Trigger != in.Trigger {
			return nil, ErrConflict
		}
		return []string{}, tx.Commit()
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO player_inventory_snapshots(`+backupSnapCols+`) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		in.ID, in.PlayerUUID, in.PlayerName, in.Domain, node, in.Trigger, in.History, in.SHA256, path, in.Bytes, in.ExpLevel, in.Location, in.Created, in.Created.Add(14*24*time.Hour))
	if err != nil {
		return nil, err
	}
	if in.RestoreOperation != "" {
		result, e := tx.ExecContext(ctx, `UPDATE player_recovery_operations SET pre_snapshot_id=?
			WHERE operation_id=? AND player_uuid=? AND inventory_domain=? AND pre_snapshot_id IS NULL
			AND finished_at IS NULL AND (target_server='' OR target_server=?)`,
			in.ID, in.RestoreOperation, in.PlayerUUID, in.Domain, node)
		if e != nil {
			return nil, e
		}
		count, e := result.RowsAffected()
		if e != nil {
			return nil, e
		}
		if count != 1 {
			return nil, ErrConflict
		}
	}
	var holds []string
	rows, err := tx.QueryContext(ctx, `SELECT source_snapshot_id FROM pending_player_restores
		WHERE player_uuid=? AND inventory_domain=? AND status='QUEUED'
		UNION SELECT pre_snapshot_id FROM player_recovery_operations
		WHERE player_uuid=? AND inventory_domain=? AND finished_at IS NULL AND pre_snapshot_id IS NOT NULL`, in.PlayerUUID, in.Domain, in.PlayerUUID, in.Domain)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			rows.Close()
			return nil, err
		}
		holds = append(holds, id)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	if in.Trigger == "pre_rollback" {
		holds = append(holds, in.ID)
	}
	rows, err = tx.QueryContext(ctx, "SELECT "+backupSnapCols+` FROM player_inventory_snapshots WHERE player_uuid=? AND inventory_domain=?
		ORDER BY created_at DESC,snapshot_id DESC`, in.PlayerUUID, in.Domain)
	if err != nil {
		return nil, err
	}
	var history []BackupPlayerSnapshot
	for rows.Next() {
		v, e := scanBackupSnapshot(rows)
		if e != nil {
			rows.Close()
			return nil, e
		}
		history = append(history, v)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	pruned := backupRetention(history, holds, time.Now().UTC())
	for _, id := range pruned {
		if _, err = tx.ExecContext(ctx, "DELETE FROM player_inventory_snapshots WHERE snapshot_id=?", id); err != nil {
			return nil, err
		}
	}
	if _, err = tx.ExecContext(ctx, `UPDATE backup_asset_states SET last_backup_at=GREATEST(COALESCE(last_backup_at,?),?),
		last_backup_status='SUCCEEDED',updated_at=UTC_TIMESTAMP(3) WHERE asset_key='domain:survival'`, in.Created, in.Created); err != nil {
		return nil, err
	}
	return pruned, tx.Commit()
}

// History is ordered newest first. Active references are included in the same budget.
func backupRetention(history []BackupPlayerSnapshot, holds []string, now time.Time) []string {
	keep := make(map[string]bool)
	for _, id := range holds {
		keep[id] = true
	}
	days := make(map[int]bool)
	for _, v := range history {
		age := now.Sub(v.Created)
		day := int(age / (24 * time.Hour))
		if day >= 1 && day < 14 && !days[day] && len(keep) < 30 {
			keep[v.ID], days[day] = true, true
		}
	}
	for _, v := range history {
		if now.Sub(v.Created) < 24*time.Hour && len(keep) < 30 {
			keep[v.ID] = true
		}
	}
	drop := []string{}
	for _, v := range history {
		if !keep[v.ID] {
			drop = append(drop, v.ID)
		}
	}
	return drop
}
