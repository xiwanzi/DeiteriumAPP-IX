package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"
)

type BackupAgent struct {
	ID                 string          `json:"agentId"`
	HostKind           string          `json:"hostKind"`
	OSVersion          string          `json:"osVersion"`
	Status             string          `json:"status"`
	Drive              string          `json:"backupDrive"`
	TotalBytes         int64           `json:"driveTotalBytes"`
	FreeBytes          int64           `json:"driveFreeBytes"`
	UsedBytes          int64           `json:"backupUsedBytes"`
	TargetBytes        int64           `json:"targetLimitBytes"`
	HardBytes          int64           `json:"hardLimitBytes"`
	RootMinFreeBytes   int64           `json:"rootMinFreeBytes"`
	ColdBudget         int64           `json:"s3DayBudgetBytes"`
	ColdBytes          int64           `json:"s3LastDayBytes"`
	ColdLastSync       *time.Time      `json:"s3LastSyncAt"`
	LastHeartbeatAt    time.Time       `json:"lastHeartbeatAt"`
	DiscoveredManifest json.RawMessage `json:"discoveredManifest,omitempty"`
}

type BackupAsset struct {
	Key             string     `json:"assetKey"`
	Label           string     `json:"label"`
	Note            string     `json:"subLabel"`
	Layer           string     `json:"layer"`
	Frequency       string     `json:"frequency"`
	Enabled         bool       `json:"backupEnabled"`
	RollbackEnabled bool       `json:"onlineRollbackEnabled"`
	LockedDisabled  bool       `json:"lockedDisabled"`
	LastBackup      *time.Time `json:"lastBackupAt"`
	LastStatus      string     `json:"lastBackupStatus"`
	LastVerified    *time.Time `json:"lastVerifiedRestoreAt"`
	Verification    string     `json:"lastVerifiedNote"`
}

type BackupRun struct {
	ID            string     `json:"runId"`
	Batch         string     `json:"batchId"`
	Agent         string     `json:"agentId"`
	Asset         string     `json:"assetKey"`
	Layer         string     `json:"layer"`
	Source        string     `json:"triggerSource"`
	TriggeredBy   *string    `json:"triggeredBy"`
	Status        string     `json:"status"`
	KopiaID       *string    `json:"kopiaSnapshotId"`
	Pinned        bool       `json:"pinned"`
	PinNote       string     `json:"pinNote"`
	FreezeMS      int64      `json:"freezeMs"`
	MSPTP95       *float64   `json:"msptP95Ms"`
	MSPTP99       *float64   `json:"msptP99Ms"`
	VSSPeak       int64      `json:"vssPeakBytes"`
	DurationMS    int64      `json:"durationMs"`
	LogicalBytes  int64      `json:"logicalBytes"`
	DeltaBytes    int64      `json:"deltaBytes"`
	DBLogPosition string     `json:"dbLogPosition"`
	SHA256        string     `json:"sha256"`
	VerifiedAt    *time.Time `json:"verifiedAt"`
	Error         *string    `json:"errorMessage,omitempty"`
	StartedAt     time.Time  `json:"startedAt"`
	FinishedAt    *time.Time `json:"finishedAt"`
}

type BackupBatch struct {
	ID          string     `json:"batchId"`
	At          time.Time  `json:"startedAt"`
	LinuxDB     bool       `json:"hasLinuxDb"`
	WindowsDB   bool       `json:"hasWinDb"`
	LoginSQLite bool       `json:"hasLoginSqlite"`
	HasWorld    bool       `json:"hasWorld"`
	Verified    bool       `json:"verified"`
	LinuxAt     *time.Time `json:"linuxAt"`
	WindowsAt   *time.Time `json:"windowsAt"`
}

type BackupOverview struct {
	Agents     []BackupAgent `json:"agents"`
	Assets     []BackupAsset `json:"assets"`
	Pending    int           `json:"pendingPlayerRestores"`
	ActiveJobs int           `json:"activeRestoreJobs"`
	QAGates    []any         `json:"qaGates"`
	S3         struct {
		DayUsed     int64 `json:"dayUsedBytes"`
		DayLimit    int64 `json:"dayBudgetBytes"`
		BucketLimit int64 `json:"hardLimitBytes"`
	} `json:"s3"`
}

func (s *Store) BackupOverview(ctx context.Context) (BackupOverview, error) {
	out := BackupOverview{Agents: []BackupAgent{}, Assets: []BackupAsset{}, QAGates: []any{}}
	out.S3.DayLimit, out.S3.BucketLimit = 900_000_000, 5_000_000_000
	rows, err := s.DB.QueryContext(ctx, `SELECT agent_id,host_kind,os_version,
		IF(last_heartbeat_at<DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 75 SECOND),'OFFLINE',status),
		backup_drive,drive_total_bytes,drive_free_bytes,backup_used_bytes,
		IF(DATE(DATE_ADD(s3_last_sync_at,INTERVAL 8 HOUR))=DATE(DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 8 HOUR)),s3_last_day_bytes,0),
		s3_last_sync_at,last_heartbeat_at,COALESCE(discovered_manifest_json,'null')
		FROM backup_agents ORDER BY host_kind,agent_id`)
	if err != nil {
		return out, err
	}
	for rows.Next() {
		var a BackupAgent
		if err = rows.Scan(&a.ID, &a.HostKind, &a.OSVersion, &a.Status, &a.Drive, &a.TotalBytes,
			&a.FreeBytes, &a.UsedBytes, &a.ColdBytes, &a.ColdLastSync, &a.LastHeartbeatAt, &a.DiscoveredManifest); err != nil {
			rows.Close()
			return out, err
		}
		a.TargetBytes, a.HardBytes, a.RootMinFreeBytes, a.ColdBudget = 1<<30, 1<<30, 5<<30, 150_000_000
		if a.HostKind == "windows" {
			a.TargetBytes, a.HardBytes, a.RootMinFreeBytes, a.ColdBudget = 100<<30, 200<<30, 40<<30, 750_000_000
		}
		out.S3.DayUsed += a.ColdBytes
		out.Agents = append(out.Agents, a)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return out, err
	}
	rows, err = s.DB.QueryContext(ctx, `SELECT asset_key,layer,backup_enabled,online_rollback_enabled,capability_note,
		last_backup_at,last_backup_status,last_verified_restore_at,last_verified_note FROM backup_asset_states ORDER BY asset_key`)
	if err != nil {
		return out, err
	}
	for rows.Next() {
		var a BackupAsset
		if err = rows.Scan(&a.Key, &a.Layer, &a.Enabled, &a.RollbackEnabled, &a.Note,
			&a.LastBackup, &a.LastStatus, &a.LastVerified, &a.Verification); err != nil {
			rows.Close()
			return out, err
		}
		a.Label = a.Key
		switch a.Layer {
		case "L2_DB":
			a.Frequency = "每小时"
		case "L1_SQLITE":
			a.Frequency = "每 30 分钟"
		case "L1_PLAYER":
			a.Frequency = "关键事件与 1–2 小时"
		}
		if a.Key == "domain:mek" {
			a.RollbackEnabled, a.LockedDisabled = false, true
		}
		out.Assets = append(out.Assets, a)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return out, err
	}
	err = s.DB.QueryRowContext(ctx, `SELECT (SELECT COUNT(*) FROM pending_player_restores WHERE status='QUEUED'),
		(SELECT COUNT(*) FROM system_restore_jobs WHERE status IN ('PENDING','RUNNING','AWAITING_APPROVAL'))`).
		Scan(&out.Pending, &out.ActiveJobs)
	return out, err
}

const backupRunColumns = `run_id,batch_id,agent_id,asset_key,layer,trigger_source,triggered_by,status,
	kopia_snapshot_id,pinned,pin_note,freeze_ms,mspt_p95_ms,mspt_p99_ms,vss_peak_bytes,duration_ms,
	logical_bytes,delta_bytes,db_log_position,sha256,verified_at,error_message,started_at,finished_at`

func scanBackupRun(row interface{ Scan(...any) error }) (BackupRun, error) {
	var r BackupRun
	err := row.Scan(&r.ID, &r.Batch, &r.Agent, &r.Asset, &r.Layer, &r.Source, &r.TriggeredBy, &r.Status,
		&r.KopiaID, &r.Pinned, &r.PinNote, &r.FreezeMS, &r.MSPTP95, &r.MSPTP99, &r.VSSPeak, &r.DurationMS,
		&r.LogicalBytes, &r.DeltaBytes, &r.DBLogPosition, &r.SHA256, &r.VerifiedAt, &r.Error, &r.StartedAt, &r.FinishedAt)
	return r, err
}

func (s *Store) BackupRun(ctx context.Context, id string) (BackupRun, error) {
	return scanBackupRun(s.DB.QueryRowContext(ctx, "SELECT "+backupRunColumns+" FROM backup_runs WHERE run_id=?", id))
}

func (s *Store) BackupRuns(ctx context.Context, layer, asset, batch string, page int) ([]BackupRun, []BackupBatch, error) {
	rows, err := s.DB.QueryContext(ctx, "SELECT "+backupRunColumns+` FROM backup_runs
		WHERE (?='' OR layer=?) AND (?='' OR asset_key=?) AND (?='' OR batch_id=?)
		ORDER BY started_at DESC,run_id DESC LIMIT 50 OFFSET ?`, layer, layer, asset, asset, batch, batch, (page-1)*50)
	if err != nil {
		return nil, nil, err
	}
	items := []BackupRun{}
	for rows.Next() {
		item, scanErr := scanBackupRun(rows)
		if scanErr != nil {
			rows.Close()
			return nil, nil, scanErr
		}
		items = append(items, item)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, nil, err
	}
	batches := []BackupBatch{}
	rows, err = s.DB.QueryContext(ctx, `SELECT batch_id,MIN(started_at),
		MAX(asset_key='db:linux-mariadb'),MAX(asset_key='db:win-mysql80'),
		MAX(asset_key='sqlite:login-pvp'),MAX(layer='L3_WORLD'),
		MAX(verified_at IS NOT NULL AND asset_key='db:linux-mariadb') AND
		MAX(verified_at IS NOT NULL AND asset_key='db:win-mysql80') AND
		MAX(verified_at IS NOT NULL AND asset_key='sqlite:login-pvp'),
		MAX(IF(asset_key='db:linux-mariadb',started_at,NULL)),
		MAX(IF(asset_key='db:win-mysql80',started_at,NULL))
		FROM backup_runs WHERE status='SUCCEEDED' AND batch_id<>'' GROUP BY batch_id
		ORDER BY MIN(started_at) DESC LIMIT 50`)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var b BackupBatch
		if err := rows.Scan(&b.ID, &b.At, &b.LinuxDB, &b.WindowsDB, &b.LoginSQLite, &b.HasWorld, &b.Verified, &b.LinuxAt, &b.WindowsAt); err != nil {
			return nil, nil, err
		}
		batches = append(batches, b)
	}
	return items, batches, rows.Err()
}

var ErrBackupGate = errors.New("backup rollback gate is locked")

func (s *Store) BackupGate(ctx context.Context, key string) error {
	var enabled bool
	err := s.DB.QueryRowContext(ctx, "SELECT online_rollback_enabled FROM backup_asset_states WHERE asset_key=?", key).Scan(&enabled)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && (!enabled || strings.HasSuffix(key, ":mek"))) {
		return ErrBackupGate
	}
	return err
}
