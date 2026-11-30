package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

type BackupRegionBox struct {
	X1 int `json:"x1"`
	Z1 int `json:"z1"`
	X2 int `json:"x2"`
	Z2 int `json:"z2"`
}

type BackupRestoreScope struct {
	Type          string           `json:"jobType"`
	Target        string           `json:"targetNode,omitempty"`
	RunID         string           `json:"sourceRunId,omitempty"`
	BatchID       string           `json:"sourceBatchId,omitempty"`
	Region        *BackupRegionBox `json:"regionBox,omitempty"`
	IncludeWorlds bool             `json:"includeWorlds,omitempty"`
}

type BackupRestoreStep struct {
	Key    string     `json:"key"`
	Label  string     `json:"label"`
	Status string     `json:"status"`
	At     *time.Time `json:"at"`
}

type BackupRestoreJob struct {
	ID         string              `json:"jobId"`
	Operation  string              `json:"operationId"`
	Incident   string              `json:"incidentId"`
	ActorID    string              `json:"-"`
	ActorName  string              `json:"operatorName"`
	Type       string              `json:"jobType"`
	Target     string              `json:"targetNode"`
	Scope      BackupRestoreScope  `json:"-"`
	RunID      *string             `json:"sourceRunId"`
	BatchID    *string             `json:"sourceBatchId"`
	PreBackup  *string             `json:"preBackupRunId"`
	Status     string              `json:"status"`
	Step       string              `json:"currentStep"`
	Progress   int                 `json:"progressPercent"`
	Steps      []BackupRestoreStep `json:"steps"`
	Logs       []string            `json:"logs"`
	Reconcile  json.RawMessage     `json:"reconcileReport"`
	Reason     string              `json:"reason"`
	Error      *string             `json:"errorMessage,omitempty"`
	CreatedAt  time.Time           `json:"createdAt"`
	FinishedAt *time.Time          `json:"finishedAt"`
}

const backupRestoreCols = `job_id,operation_id,incident_id,operator_id,operator_name,job_type,
	target_scope_json,source_run_id,source_batch_id,pre_backup_run_id,status,current_step,progress_percent,
	steps_json,COALESCE(reconcile_report_json,'null'),reason,error_message,created_at,finished_at`

type backupRestoreJournal struct {
	Steps []BackupRestoreStep `json:"steps"`
	Logs  []string            `json:"logs"`
}

func scanBackupRestore(row interface{ Scan(...any) error }) (BackupRestoreJob, error) {
	var r BackupRestoreJob
	var scope, journal []byte
	err := row.Scan(&r.ID, &r.Operation, &r.Incident, &r.ActorID, &r.ActorName, &r.Type, &scope,
		&r.RunID, &r.BatchID, &r.PreBackup, &r.Status, &r.Step, &r.Progress, &journal, &r.Reconcile, &r.Reason, &r.Error, &r.CreatedAt, &r.FinishedAt)
	if err != nil {
		return r, err
	}
	err = json.Unmarshal(scope, &r.Scope)
	if err != nil {
		return r, err
	}
	var data backupRestoreJournal
	if err = json.Unmarshal(journal, &data); err != nil {
		return r, err
	}
	r.Target = r.Scope.Target
	r.Steps, r.Logs = data.Steps, data.Logs
	if r.Steps == nil {
		r.Steps = []BackupRestoreStep{}
	}
	if r.Logs == nil {
		r.Logs = []string{}
	}
	return r, nil
}

func (s *Store) BackupRestoreJob(ctx context.Context, id string) (BackupRestoreJob, error) {
	return scanBackupRestore(s.DB.QueryRowContext(ctx, "SELECT "+backupRestoreCols+" FROM system_restore_jobs WHERE job_id=?", id))
}

func (s *Store) BackupRestoreJobs(ctx context.Context, offset int) ([]BackupRestoreJob, error) {
	rows, err := s.DB.QueryContext(ctx, "SELECT "+backupRestoreCols+" FROM system_restore_jobs ORDER BY created_at DESC,job_id DESC LIMIT 50 OFFSET ?", offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []BackupRestoreJob{}
	for rows.Next() {
		job, e := scanBackupRestore(rows)
		if e != nil {
			return nil, e
		}
		items = append(items, job)
	}
	return items, rows.Err()
}

func (s *Store) BackupClusterRuns(ctx context.Context, batch string) ([]BackupRun, error) {
	rows, err := s.DB.QueryContext(ctx, "SELECT "+backupRunColumns+` FROM backup_runs
		WHERE batch_id=? AND status='SUCCEEDED' AND asset_key IN ('db:linux-mariadb','db:win-mysql80','sqlite:login-pvp','world:amiya','world:odyssey')
		ORDER BY started_at DESC,run_id DESC`, batch)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []BackupRun{}
	for rows.Next() {
		run, e := scanBackupRun(rows)
		if e != nil {
			return nil, e
		}
		items = append(items, run)
	}
	return items, rows.Err()
}

func (s *Store) CreateSystemBackupRestore(ctx context.Context, job BackupRestoreJob) (BackupRestoreJob, bool, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return BackupRestoreJob{}, false, err
	}
	defer tx.Rollback()
	var clusterEnabled bool
	if err = tx.QueryRowContext(ctx, "SELECT online_rollback_enabled FROM backup_asset_states WHERE asset_key='system:cluster' FOR UPDATE").Scan(&clusterEnabled); err != nil {
		return BackupRestoreJob{}, false, err
	}
	prior, err := scanBackupRestore(tx.QueryRowContext(ctx, "SELECT "+backupRestoreCols+" FROM system_restore_jobs WHERE operation_id=?", job.Operation))
	if err == nil {
		expected, _ := json.Marshal(job.Scope)
		actual, _ := json.Marshal(prior.Scope)
		if job.ActorID != prior.ActorID || job.Reason != prior.Reason || job.Incident != prior.Incident || string(expected) != string(actual) {
			return BackupRestoreJob{}, false, ErrConflict
		}
		return prior, false, tx.Commit()
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return BackupRestoreJob{}, false, err
	}
	if job.Type == "CLUSTER_BATCH" {
		if !clusterEnabled {
			return BackupRestoreJob{}, false, ErrBackupGate
		}
	} else {
		var enabled bool
		if err = tx.QueryRowContext(ctx, "SELECT online_rollback_enabled FROM backup_asset_states WHERE asset_key=? FOR UPDATE", "world:"+job.Scope.Target).Scan(&enabled); err != nil {
			return BackupRestoreJob{}, false, err
		}
		if !enabled {
			return BackupRestoreJob{}, false, ErrBackupGate
		}
	}
	var active int
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM system_restore_jobs WHERE status IN ('PENDING','RUNNING','AWAITING_APPROVAL')").Scan(&active); err != nil {
		return BackupRestoreJob{}, false, err
	}
	if active != 0 {
		return BackupRestoreJob{}, false, ErrConflict
	}
	raw, _ := json.Marshal(job.Scope)
	journal, _ := json.Marshal(backupRestoreJournal{Steps: job.Steps, Logs: []string{}})
	job.ID, job.Status, job.CreatedAt = ID("job_"), "PENDING", time.Now().UTC()
	_, err = tx.ExecContext(ctx, `INSERT INTO system_restore_jobs(job_id,operation_id,incident_id,operator_id,operator_name,job_type,
		target_scope_json,source_run_id,source_batch_id,status,steps_json,reason,created_at)
		VALUES(?,?,?,?,?,?,?,?,?,'PENDING',?,?,?)`, job.ID, job.Operation, job.Incident, job.ActorID, job.ActorName, job.Type,
		string(raw), job.RunID, job.BatchID, string(journal), job.Reason, job.CreatedAt)
	if err != nil {
		return BackupRestoreJob{}, false, err
	}
	return job, true, tx.Commit()
}

func (s *Store) UpdateBackupRestore(ctx context.Context, previous string, job BackupRestoreJob) error {
	journal, err := json.Marshal(backupRestoreJournal{Steps: job.Steps, Logs: job.Logs})
	if err != nil {
		return err
	}
	var reconcile any
	if len(job.Reconcile) > 0 && string(job.Reconcile) != "null" {
		reconcile = string(job.Reconcile)
	}
	out, err := s.DB.ExecContext(ctx, `UPDATE system_restore_jobs SET pre_backup_run_id=?,status=?,current_step=?,progress_percent=?,
		steps_json=?,reconcile_report_json=?,error_message=?,finished_at=? WHERE job_id=? AND status=?`,
		job.PreBackup, job.Status, job.Step, job.Progress, string(journal), reconcile, job.Error, job.FinishedAt, job.ID, previous)
	if err != nil {
		return err
	}
	n, err := out.RowsAffected()
	if err == nil && n != 1 {
		return ErrConflict
	}
	return err
}
