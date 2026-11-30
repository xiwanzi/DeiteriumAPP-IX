-- 053_backup_and_player_snapshots.sql (V2.4 定稿 · 7 张表)

-- 1. 备份代理与全盘水位表 (Linux + Windows Backup Agent)
CREATE TABLE IF NOT EXISTS backup_agents (
    agent_id                  VARCHAR(64) PRIMARY KEY,
    host_kind                 VARCHAR(16) NOT NULL,          -- 'linux' | 'windows'
    os_version                VARCHAR(64) NOT NULL DEFAULT '',
    status                    VARCHAR(16) NOT NULL,          -- 'ONLINE' | 'OFFLINE' | 'DEGRADED'
    backup_drive              VARCHAR(32) NOT NULL DEFAULT '',
    drive_total_bytes         BIGINT NOT NULL DEFAULT 0,
    drive_free_bytes          BIGINT NOT NULL DEFAULT 0,
    backup_used_bytes         BIGINT NOT NULL DEFAULT 0,
    discovered_manifest_json  MEDIUMTEXT NULL,
    s3_last_sync_at           DATETIME(3) NULL,
    s3_last_day_bytes         BIGINT NOT NULL DEFAULT 0,
    last_heartbeat_at         DATETIME(3) NOT NULL,
    updated_at                DATETIME(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 2. 资产保护能力与最后恢复验证时间表
CREATE TABLE IF NOT EXISTS backup_asset_states (
    asset_key                 VARCHAR(64) PRIMARY KEY,
    layer                     VARCHAR(16) NOT NULL,          -- 'L1_PLAYER' | 'L1_SQLITE' | 'L2_DB' | 'L3_WORLD' | 'L4_CONFIG' | 'S3_COLD'
    backup_enabled            TINYINT(1) NOT NULL DEFAULT 1,
    online_rollback_enabled   TINYINT(1) NOT NULL DEFAULT 0, -- 默认全 0，MEK 固定 0
    capability_note           VARCHAR(255) NOT NULL DEFAULT '',
    last_backup_at            DATETIME(3) NULL,
    last_backup_status        VARCHAR(24) NOT NULL DEFAULT 'NEVER',
    last_verified_restore_at  DATETIME(3) NULL,
    last_verified_note        VARCHAR(255) NOT NULL DEFAULT '',
    updated_at                DATETIME(3) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3. 统一批次备份运行记录表 (L1.5 / L2 / L3 / L4 / S3)
CREATE TABLE IF NOT EXISTS backup_runs (
    run_id                    VARCHAR(40) PRIMARY KEY,
    batch_id                  VARCHAR(40) NOT NULL DEFAULT '',
    agent_id                  VARCHAR(64) NOT NULL,
    asset_key                 VARCHAR(64) NOT NULL,
    layer                     VARCHAR(16) NOT NULL,
    trigger_source            VARCHAR(16) NOT NULL,          -- 'schedule' | 'manual' | 'pre_release' | 'pre_rollback'
    triggered_by              VARCHAR(64) NULL,
    status                    VARCHAR(24) NOT NULL,          -- 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'REJECTED_LOW_SPACE'
    kopia_snapshot_id         VARCHAR(128) NULL,
    pinned                    TINYINT(1) NOT NULL DEFAULT 0,
    pin_note                  VARCHAR(255) NOT NULL DEFAULT '',
    freeze_ms                 INT NOT NULL DEFAULT 0,
    mspt_p95_ms               DECIMAL(8,2) NULL,
    mspt_p99_ms               DECIMAL(8,2) NULL,
    vss_peak_bytes            BIGINT NOT NULL DEFAULT 0,
    duration_ms               INT NOT NULL DEFAULT 0,
    logical_bytes             BIGINT NOT NULL DEFAULT 0,
    delta_bytes               BIGINT NOT NULL DEFAULT 0,
    db_log_position           VARCHAR(255) NOT NULL DEFAULT '',
    sha256                    VARCHAR(64) NOT NULL DEFAULT '',
    verified_at               DATETIME(3) NULL,
    error_message             TEXT NULL,
    started_at                DATETIME(3) NOT NULL,
    finished_at               DATETIME(3) NULL,
    INDEX idx_br_batch (batch_id, asset_key),
    INDEX idx_br_asset_time (asset_key, started_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 4. L1 玩家自身背包快照轻索引表 (不含精妙背包外部存储与保险库, 每人封顶 ≤ 30 份)
CREATE TABLE IF NOT EXISTS player_inventory_snapshots (
    snapshot_id               VARCHAR(40) PRIMARY KEY,
    player_uuid               CHAR(36) NOT NULL,
    player_name               VARCHAR(32) NOT NULL,
    inventory_domain          VARCHAR(32) NOT NULL,          -- 'survival' | 'mek'
    source_server             VARCHAR(32) NOT NULL,
    trigger_reason            VARCHAR(24) NOT NULL,          -- 'death' | 'switch' | 'quit' | 'periodic' | 'pre_rollback'
    sync_history_ref          VARCHAR(128) NOT NULL DEFAULT '',
    content_sha256            CHAR(64) NOT NULL,
    blob_rel_path             VARCHAR(128) NOT NULL,         -- E 盘快照二进制路径
    blob_size_bytes           INT NOT NULL,
    exp_level                 INT NOT NULL DEFAULT 0,
    location_summary          VARCHAR(128) NOT NULL DEFAULT '',
    created_at                DATETIME(3) NOT NULL,
    expires_at                DATETIME(3) NOT NULL,
    INDEX idx_pis_player_domain_time (player_uuid, inventory_domain, created_at DESC),
    INDEX idx_pis_name_time (player_name, created_at DESC),
    INDEX idx_pis_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 5. 离线玩家待生效背包恢复队列 (下次登录加载前原子应用)
CREATE TABLE IF NOT EXISTS pending_player_restores (
    operation_id              CHAR(36) PRIMARY KEY,
    player_uuid               CHAR(36) NOT NULL,
    inventory_domain          VARCHAR(32) NOT NULL,          -- 仅允许 'survival'
    source_snapshot_id        VARCHAR(40) NOT NULL,
    incident_id               VARCHAR(64) NOT NULL,
    operator_name             VARCHAR(64) NOT NULL,
    status                    VARCHAR(24) NOT NULL,          -- 'QUEUED' | 'APPLIED' | 'CANCELLED' | 'FAILED'
    applied_server            VARCHAR(32) NULL,
    pre_snapshot_id           VARCHAR(40) NULL,
    skipped_backpack_items    INT NOT NULL DEFAULT 0,
    sync_save_receipt         VARCHAR(255) NULL,
    created_at                DATETIME(3) NOT NULL,
    applied_at                DATETIME(3) NULL,
    INDEX idx_ppr_player_status (player_uuid, inventory_domain, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 6. 玩家背包恢复与 GM 核查审计表
CREATE TABLE IF NOT EXISTS player_recovery_operations (
    operation_id              CHAR(36) PRIMARY KEY,
    incident_id               VARCHAR(64) NOT NULL,
    operator_id               VARCHAR(64) NOT NULL,
    operator_name             VARCHAR(64) NOT NULL,
    player_uuid               CHAR(36) NOT NULL,
    player_name               VARCHAR(32) NOT NULL,
    inventory_domain          VARCHAR(32) NOT NULL,
    target_server             VARCHAR(32) NOT NULL,
    mode                      VARCHAR(32) NOT NULL,          -- 'INVENTORY_RESTORE_ONLINE' | 'INVENTORY_RESTORE_QUEUED' | 'GM_IN_GAME_INSPECT'
    source_snapshot_id        VARCHAR(40) NOT NULL,
    pre_snapshot_id           VARCHAR(40) NULL,
    skipped_backpack_items    INT NOT NULL DEFAULT 0,
    stage                     VARCHAR(32) NOT NULL,          -- 'SYNC_COMMITTED' | 'QUEUED_FOR_NEXT_LOGIN' | 'PUSHED_TO_GM' | 'FAILED'
    receipt_ref               VARCHAR(255) NOT NULL DEFAULT '',
    reason                    VARCHAR(255) NOT NULL,
    error_message             TEXT NULL,
    created_at                DATETIME(3) NOT NULL,
    finished_at               DATETIME(3) NULL,
    INDEX idx_pro_incident (incident_id),
    INDEX idx_pro_player_time (player_uuid, created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 7. 地图回档与全服跨库回档编排任务表 (保持不变)
CREATE TABLE IF NOT EXISTS system_restore_jobs (
    job_id                    VARCHAR(40) PRIMARY KEY,
    operation_id              CHAR(36) NOT NULL,
    incident_id               VARCHAR(64) NOT NULL,
    operator_id               VARCHAR(64) NOT NULL,
    operator_name             VARCHAR(64) NOT NULL,
    job_type                  VARCHAR(24) NOT NULL,          -- 'MAP_FULL' | 'MAP_REGION' | 'CLUSTER_BATCH'
    target_scope_json         TEXT NOT NULL,
    source_run_id             VARCHAR(40) NULL,
    source_batch_id           VARCHAR(40) NULL,
    pre_backup_run_id         VARCHAR(40) NULL,
    status                    VARCHAR(24) NOT NULL,          -- 'PENDING' | 'RUNNING' | 'AWAITING_APPROVAL' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED'
    current_step              VARCHAR(64) NOT NULL DEFAULT '',
    progress_percent          TINYINT UNSIGNED NOT NULL DEFAULT 0,
    steps_json                MEDIUMTEXT NOT NULL,
    reconcile_report_json     MEDIUMTEXT NULL,
    reason                    VARCHAR(255) NOT NULL,
    error_message             TEXT NULL,
    created_at                DATETIME(3) NOT NULL,
    finished_at               DATETIME(3) NULL,
    UNIQUE KEY uk_srj_operation (operation_id),
    INDEX idx_srj_status_time (status, created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO backup_asset_states(asset_key,layer,backup_enabled,online_rollback_enabled,capability_note,updated_at) VALUES
('db:win-mysql80','L2_DB',1,0,'Windows MySQL 8.0.45 三库',UTC_TIMESTAMP(3)),
('db:linux-mariadb','L2_DB',1,0,'Linux 业务 MariaDB',UTC_TIMESTAMP(3)),
('sqlite:login-pvp','L1_SQLITE',1,0,'Login PVP SQLite',UTC_TIMESTAMP(3)),
('world:amiya','L3_WORLD',1,0,'Amiya 世界',UTC_TIMESTAMP(3)),
('world:odyssey','L3_WORLD',1,0,'Odyssey 世界',UTC_TIMESTAMP(3)),
('config:windows','L4_CONFIG',1,0,'Windows 节点和插件配置',UTC_TIMESTAMP(3)),
('domain:survival','L1_PLAYER',1,0,'主背包、装备、副手、末影箱',UTC_TIMESTAMP(3)),
('domain:mek','L3_WORLD',1,0,'仅文件保护，禁止玩家恢复',UTC_TIMESTAMP(3)),
('system:cluster','L2_DB',1,0,'全服同批次恢复',UTC_TIMESTAMP(3));
