-- 057_shop_liveops.sql (Procurement Center LiveOps config, revisions, shared weapon_chip_credit quota ledger, and multi-channel monthly pass grants)

CREATE TABLE IF NOT EXISTS liveops_shop_config (
  config_id VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  schema_version INT NOT NULL DEFAULT 3,
  draft_json LONGTEXT NOT NULL,
  published_revision BIGINT NOT NULL DEFAULT 0,
  updated_by VARCHAR(64) NOT NULL DEFAULT '',
  updated_at DATETIME(6) NOT NULL,
  created_at DATETIME(6) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS liveops_shop_revisions (
  revision BIGINT AUTO_INCREMENT PRIMARY KEY,
  bundle_json LONGTEXT NOT NULL,
  checksum CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  published_by VARCHAR(64) NOT NULL,
  changelog VARCHAR(255) NOT NULL DEFAULT '',
  published_at DATETIME(6) NOT NULL,
  INDEX idx_shop_revisions_published_at (published_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS liveops_shop_bag_snapshots (
  operator_uuid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  operator_name VARCHAR(64) NOT NULL DEFAULT '',
  node_id VARCHAR(64) NOT NULL DEFAULT '',
  items_json MEDIUMTEXT NOT NULL,
  expires_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS liveops_shop_audit_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  operator_id VARCHAR(64) NOT NULL,
  action VARCHAR(48) NOT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  detail_json MEDIUMTEXT NOT NULL,
  created_at DATETIME(6) NOT NULL,
  INDEX idx_shop_audit_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS liveops_quota_accounts (
  player_uuid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  asset_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  balance BIGINT NOT NULL DEFAULT 0,
  lifetime_earned BIGINT NOT NULL DEFAULT 0,
  lifetime_spent BIGINT NOT NULL DEFAULT 0,
  updated_at DATETIME(6) NOT NULL,
  PRIMARY KEY (player_uuid, asset_key),
  INDEX idx_quota_accounts_asset_updated (asset_key, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS liveops_quota_ledger (
  entry_id VARCHAR(96) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  player_uuid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  asset_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  delta BIGINT NOT NULL,
  balance_after BIGINT NOT NULL,
  source VARCHAR(32) NOT NULL DEFAULT '',
  reason VARCHAR(255) NOT NULL DEFAULT '',
  operator_id VARCHAR(64) NOT NULL DEFAULT '',
  node_id VARCHAR(64) NOT NULL DEFAULT '',
  created_at DATETIME(6) NOT NULL,
  INDEX idx_quota_ledger_player (player_uuid, asset_key, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS liveops_shop_monthly_grants (
  grant_id VARCHAR(96) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  player_uuid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  player_name VARCHAR(64) NOT NULL DEFAULT '',
  days INT NOT NULL,
  include_instant BOOLEAN NOT NULL DEFAULT TRUE,
  source VARCHAR(32) NOT NULL DEFAULT 'ADMIN_WEB',
  reason VARCHAR(255) NOT NULL DEFAULT '',
  operator_id VARCHAR(64) NOT NULL DEFAULT '',
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
  applied_node VARCHAR(64) NOT NULL DEFAULT '',
  applied_days INT NOT NULL DEFAULT 0,
  result_note VARCHAR(255) NOT NULL DEFAULT '',
  created_at DATETIME(6) NOT NULL,
  applied_at DATETIME(6) NULL,
  INDEX idx_shop_monthly_pending (player_uuid, status, created_at),
  INDEX idx_shop_monthly_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
