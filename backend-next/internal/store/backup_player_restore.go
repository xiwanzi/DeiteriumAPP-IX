package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

type BackupPlayerOperation struct {
	ID          string     `json:"operationId"`
	Incident    string     `json:"incidentId"`
	ActorID     string     `json:"-"`
	ActorName   string     `json:"operatorName"`
	Player      string     `json:"playerUuid"`
	Name        string     `json:"playerName"`
	Domain      string     `json:"inventoryDomain"`
	Node        string     `json:"targetServer"`
	Mode        string     `json:"mode"`
	Snapshot    string     `json:"sourceSnapshotId"`
	PreSnapshot *string    `json:"preSnapshotId"`
	Skipped     int        `json:"skippedBackpackItems"`
	Stage       string     `json:"stage"`
	Receipt     string     `json:"receiptRef"`
	Reason      string     `json:"reason"`
	Error       *string    `json:"errorMessage,omitempty"`
	CreatedAt   time.Time  `json:"createdAt"`
	FinishedAt  *time.Time `json:"finishedAt"`
}

const backupPlayerOpCols = `operation_id,incident_id,operator_id,operator_name,player_uuid,player_name,
	inventory_domain,target_server,mode,source_snapshot_id,pre_snapshot_id,skipped_backpack_items,
	stage,receipt_ref,reason,error_message,created_at,finished_at`

func scanBackupPlayerOperation(row interface{ Scan(...any) error }) (BackupPlayerOperation, error) {
	var op BackupPlayerOperation
	err := row.Scan(&op.ID, &op.Incident, &op.ActorID, &op.ActorName, &op.Player, &op.Name, &op.Domain, &op.Node, &op.Mode, &op.Snapshot,
		&op.PreSnapshot, &op.Skipped, &op.Stage, &op.Receipt, &op.Reason, &op.Error, &op.CreatedAt, &op.FinishedAt)
	return op, err
}

func (s *Store) BackupPlayerOperation(ctx context.Context, id string) (BackupPlayerOperation, error) {
	return scanBackupPlayerOperation(s.DB.QueryRowContext(ctx, "SELECT "+backupPlayerOpCols+" FROM player_recovery_operations WHERE operation_id=?", id))
}

func (s *Store) BackupPlayerAudits(ctx context.Context, q string, offset int) ([]BackupPlayerOperation, error) {
	rows, err := s.DB.QueryContext(ctx, "SELECT "+backupPlayerOpCols+` FROM player_recovery_operations
		WHERE (?='' OR LOCATE(?,LOWER(player_name))>0 OR incident_id=? OR operation_id=?)
		ORDER BY created_at DESC,operation_id DESC LIMIT 50 OFFSET ?`, q, q, q, q, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []BackupPlayerOperation{}
	for rows.Next() {
		item, e := scanBackupPlayerOperation(rows)
		if e != nil {
			return nil, e
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (s *Store) WriteBackupInspect(ctx context.Context, op BackupPlayerOperation) error {
	_, err := s.DB.ExecContext(ctx, `INSERT INTO player_recovery_operations(operation_id,incident_id,operator_id,
		operator_name,player_uuid,player_name,inventory_domain,target_server,mode,source_snapshot_id,stage,
		receipt_ref,reason,created_at,finished_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,? ,?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))`,
		op.ID, op.Incident, op.ActorID, op.ActorName, op.Player, op.Name, op.Domain, op.Node, "GM_IN_GAME_INSPECT", op.Snapshot, op.Stage,
		op.Receipt, op.Reason)
	return err
}

func (s *Store) BeginBackupPlayerRestore(ctx context.Context, op BackupPlayerOperation, online bool) (BackupPlayerOperation, bool, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return BackupPlayerOperation{}, false, err
	}
	defer tx.Rollback()
	var gate bool
	if err = tx.QueryRowContext(ctx, "SELECT online_rollback_enabled FROM backup_asset_states WHERE asset_key='domain:survival' FOR UPDATE").Scan(&gate); err != nil {
		return BackupPlayerOperation{}, false, err
	}
	prior, err := scanBackupPlayerOperation(tx.QueryRowContext(ctx, "SELECT "+backupPlayerOpCols+
		" FROM player_recovery_operations WHERE operation_id=?", op.ID))
	if err == nil {
		if prior.ActorID != op.ActorID || prior.Player != op.Player || prior.Domain != op.Domain || prior.Incident != op.Incident ||
			prior.Snapshot != op.Snapshot || prior.Reason != op.Reason || prior.Mode == "GM_IN_GAME_INSPECT" {
			return BackupPlayerOperation{}, false, ErrConflict
		}
		return prior, false, tx.Commit()
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return BackupPlayerOperation{}, false, err
	}
	if !gate || op.Domain != "survival" {
		return BackupPlayerOperation{}, false, ErrBackupGate
	}
	snap, err := scanBackupSnapshot(tx.QueryRowContext(ctx, "SELECT "+backupSnapCols+
		" FROM player_inventory_snapshots WHERE snapshot_id=? AND expires_at>UTC_TIMESTAMP(3) FOR UPDATE", op.Snapshot))
	if err != nil {
		return BackupPlayerOperation{}, false, err
	}
	if snap.PlayerUUID != op.Player || snap.Domain != op.Domain {
		return BackupPlayerOperation{}, false, ErrConflict
	}
	var count int
	if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM player_recovery_operations WHERE player_uuid=? AND inventory_domain=?
		AND mode IN ('INVENTORY_RESTORE_ONLINE','INVENTORY_RESTORE_QUEUED') AND finished_at IS NULL`, op.Player, op.Domain).Scan(&count); err != nil {
		return BackupPlayerOperation{}, false, err
	}
	if count != 0 {
		return BackupPlayerOperation{}, false, ErrConflict
	}
	op.Name, op.CreatedAt = snap.PlayerName, time.Now().UTC()
	op.Mode, op.Stage = "INVENTORY_RESTORE_ONLINE", "AWAITING_SYNC_PROOF"
	if !online {
		op.Mode, op.Stage, op.Node = "INVENTORY_RESTORE_QUEUED", "QUEUED_FOR_NEXT_LOGIN", ""
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO player_recovery_operations(operation_id,incident_id,operator_id,operator_name,
		player_uuid,player_name,inventory_domain,target_server,mode,source_snapshot_id,stage,reason,created_at)
		VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, op.ID, op.Incident, op.ActorID, op.ActorName, op.Player, op.Name, op.Domain, op.Node,
		op.Mode, op.Snapshot, op.Stage, op.Reason, op.CreatedAt)
	if err != nil {
		return BackupPlayerOperation{}, false, err
	}
	if !online {
		_, err = tx.ExecContext(ctx, `INSERT INTO pending_player_restores(operation_id,player_uuid,inventory_domain,
			source_snapshot_id,incident_id,operator_name,status,created_at) VALUES(?,?,?,?,?,?,'QUEUED',?)`,
			op.ID, op.Player, op.Domain, op.Snapshot, op.Incident, op.ActorName, op.CreatedAt)
		if err != nil {
			return BackupPlayerOperation{}, false, err
		}
	}
	return op, true, tx.Commit()
}

type BackupPlayerReceipt struct {
	Operation string `json:"operationId"`
	Player    string `json:"playerUuid"`
	Stage     string `json:"stage"`
	PreID     string `json:"preSnapshotId"`
	Skipped   int    `json:"skippedBackpackItems"`
	Receipt   string `json:"syncSaveReceipt"`
	Error     string `json:"error,omitempty"`
}

func (s *Store) FinishBackupPlayerRestore(ctx context.Context, node string, r BackupPlayerReceipt) (BackupPlayerOperation, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return BackupPlayerOperation{}, err
	}
	defer tx.Rollback()
	op, err := scanBackupPlayerOperation(tx.QueryRowContext(ctx, "SELECT "+backupPlayerOpCols+
		" FROM player_recovery_operations WHERE operation_id=? FOR UPDATE", r.Operation))
	if err != nil {
		return op, err
	}
	if op.Player != r.Player || op.Domain != "survival" || op.Mode == "GM_IN_GAME_INSPECT" || (op.Node != "" && op.Node != node) {
		return op, ErrConflict
	}
	if op.FinishedAt != nil {
		if op.Stage != r.Stage || op.Receipt != r.Receipt {
			return op, ErrConflict
		}
		return op, tx.Commit()
	}
	if r.Stage == "SYNC_COMMITTED" {
		snap, err := scanBackupSnapshot(tx.QueryRowContext(ctx, "SELECT "+backupSnapCols+" FROM player_inventory_snapshots WHERE snapshot_id=?", r.PreID))
		if err != nil {
			return op, err
		}
		if snap.PlayerUUID != op.Player || snap.Domain != op.Domain || snap.Server != node || snap.Trigger != "pre_rollback" || snap.Created.Before(op.CreatedAt.Add(-time.Second)) {
			return op, ErrConflict
		}
		op.PreSnapshot = &r.PreID
	}
	now := time.Now().UTC()
	op.Node, op.Stage, op.Receipt, op.Skipped, op.FinishedAt = node, r.Stage, r.Receipt, r.Skipped, &now
	if r.Error != "" {
		op.Error = &r.Error
	}
	_, err = tx.ExecContext(ctx, `UPDATE player_recovery_operations SET target_server=?,pre_snapshot_id=?,
		skipped_backpack_items=?,stage=?,receipt_ref=?,error_message=?,finished_at=? WHERE operation_id=?`,
		op.Node, op.PreSnapshot, op.Skipped, op.Stage, op.Receipt, op.Error, op.FinishedAt, op.ID)
	if err != nil {
		return op, err
	}
	if op.Mode == "INVENTORY_RESTORE_QUEUED" {
		state := "FAILED"
		if r.Stage == "SYNC_COMMITTED" {
			state = "APPLIED"
		}
		_, err = tx.ExecContext(ctx, `UPDATE pending_player_restores SET status=?,applied_server=?,pre_snapshot_id=?,
			skipped_backpack_items=?,sync_save_receipt=?,applied_at=? WHERE operation_id=? AND status='QUEUED'`,
			state, node, op.PreSnapshot, op.Skipped, op.Receipt, op.FinishedAt, op.ID)
		if err != nil {
			return op, err
		}
	}
	return op, tx.Commit()
}

func (s *Store) PendingBackupOperation(ctx context.Context, player string) (BackupPlayerOperation, error) {
	row := s.DB.QueryRowContext(ctx, "SELECT "+backupPlayerOpCols+` FROM player_recovery_operations WHERE player_uuid=?
		AND inventory_domain='survival' AND stage='QUEUED_FOR_NEXT_LOGIN' AND finished_at IS NULL
		AND EXISTS(SELECT 1 FROM backup_asset_states WHERE asset_key='domain:survival' AND online_rollback_enabled=1)
		ORDER BY created_at LIMIT 1`, player)
	return scanBackupPlayerOperation(row)
}
