-- 054_protocol_pass.sql (Protocol Pass LiveOps management, 60-level + loop seasons, virtual assets, and dual-channel bag snapshots)

CREATE TABLE IF NOT EXISTS liveops_pass_seasons (
  season_id VARCHAR(48) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  title VARCHAR(80) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
  starts_at BIGINT NOT NULL DEFAULT 0,
  sales_cutoff_at BIGINT NOT NULL DEFAULT 0,
  ends_at BIGINT NOT NULL DEFAULT 0,
  max_level INT NOT NULL DEFAULT 60,
  xp_per_level INT NOT NULL DEFAULT 1000,
  loop_xp_step INT NOT NULL DEFAULT 1000,
  daily_kill_xp_cap INT NOT NULL DEFAULT 4000,
  kill_xp_per_mob INT NOT NULL DEFAULT 100,
  preview_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  draft_json LONGTEXT NOT NULL,
  published_revision BIGINT NOT NULL DEFAULT 0,
  updated_by VARCHAR(64) NOT NULL DEFAULT '',
  updated_at DATETIME(6) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  INDEX idx_pass_seasons_schedule (status, starts_at, ends_at),
  INDEX idx_pass_seasons_preview (preview_enabled)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS liveops_pass_revisions (
  revision BIGINT AUTO_INCREMENT PRIMARY KEY,
  bundle_json LONGTEXT NOT NULL,
  checksum CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  published_by VARCHAR(64) NOT NULL,
  changelog VARCHAR(255) NOT NULL DEFAULT '',
  published_at DATETIME(6) NOT NULL,
  INDEX idx_pass_revisions_published_at (published_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS liveops_pass_virtual_assets (
  asset_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  kind VARCHAR(24) NOT NULL,
  display_name VARCHAR(80) NOT NULL,
  default_icon VARCHAR(64) NOT NULL DEFAULT '',
  default_rarity INT NOT NULL DEFAULT 4,
  currency VARCHAR(32) NOT NULL DEFAULT 'CREDIT',
  unit_cents BIGINT NOT NULL DEFAULT 100,
  permission_node VARCHAR(160) NOT NULL DEFAULT '',
  tooltip VARCHAR(255) NOT NULL DEFAULT '',
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at DATETIME(6) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS liveops_pass_bag_snapshots (
  operator_uuid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  operator_name VARCHAR(64) NOT NULL DEFAULT '',
  node_id VARCHAR(64) NOT NULL DEFAULT '',
  items_json MEDIUMTEXT NOT NULL,
  expires_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS liveops_pass_audit_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  operator_id VARCHAR(64) NOT NULL,
  action VARCHAR(48) NOT NULL,
  season_id VARCHAR(48) NOT NULL DEFAULT '',
  revision BIGINT NOT NULL DEFAULT 0,
  detail_json MEDIUMTEXT NOT NULL,
  created_at DATETIME(6) NOT NULL,
  INDEX idx_pass_audit_created (created_at),
  INDEX idx_pass_audit_season (season_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS liveops_pass_metric_events (
  event_id VARCHAR(96) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  player_uuid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  metric VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  delta INT NOT NULL,
  source_node VARCHAR(64) NOT NULL DEFAULT '',
  occurred_at BIGINT NOT NULL,
  consumed_at DATETIME(6) NULL,
  consumed_by_node VARCHAR(64) NOT NULL DEFAULT '',
  created_at DATETIME(6) NOT NULL,
  INDEX idx_pass_events_pending (player_uuid, consumed_at, occurred_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO liveops_pass_virtual_assets
  (asset_key, kind, display_name, default_icon, default_rarity, currency, unit_cents, permission_node, tooltip, enabled, updated_at)
VALUES
  ('credit', 'CURRENCY', '信用点', 'gold', 5, 'CREDIT', 100, '', '直接入账玩家 XConomy 信用点钱包', TRUE, UTC_TIMESTAMP(6)),
  ('player_xp', 'PLAYER_XP', 'MMO 玩家经验', 'exp', 3, 'CREDIT', 0, '', '直接入账 MMO 共享账户玩家经验', TRUE, UTC_TIMESTAMP(6)),
  ('supply_ticket_standard', 'VIRTUAL_ASSET', '常驻武器补给券', 'coupon', 5, 'CREDIT', 0, '', '用于常驻武器补给池抽取', TRUE, UTC_TIMESTAMP(6)),
  ('supply_ticket_limited', 'VIRTUAL_ASSET', '限定武器补给券', 'origin', 6, 'CREDIT', 0, '', '用于限定武器补给池抽取', TRUE, UTC_TIMESTAMP(6)),
  ('weapon_chip_credit', 'VIRTUAL_ASSET', '武器芯片配额', 'weapongold', 5, 'CREDIT', 0, '', '用于武器培养/配额兑换所的虚拟配额', TRUE, UTC_TIMESTAMP(6)),
  ('custom_permission', 'PERMISSION', 'LuckPerms 权限 / 称号', 'card', 6, 'CREDIT', 0, 'deuterium.title.', '发放指定 LuckPerms 权限节点（可用于限定称号/外观）', TRUE, UTC_TIMESTAMP(6));

INSERT IGNORE INTO liveops_pass_seasons
  (season_id, title, status, starts_at, sales_cutoff_at, ends_at, max_level, xp_per_level, loop_xp_step, daily_kill_xp_cap, kill_xp_per_mob, preview_enabled, draft_json, published_revision, updated_by, updated_at, created_at)
VALUES
  (
    's1_qicheng',
    '启程',
    'DRAFT',
    1798560000000,
    1803571200000,
    1803744000000,
    60,
    1000,
    1000,
    4000,
    100,
    FALSE,
    '{"seasonId":"s1_qicheng","title":"启程","startsAt":1798560000000,"salesCutoffAt":1803571200000,"endsAt":1803744000000,"maxLevel":60,"xpPerLevel":1000,"loopXpStep":1000,"dailyKillXpCap":4000,"killXpPerMob":100,"offers":{"ration":{"title":"源石配给","priceCents":2000000,"bonusXp":0,"xpBonusPercent":3},"custom":{"title":"协议定制","priceCents":6000000,"bonusXp":12500,"xpBonusPercent":3}},"tasks":[],"rewards":[],"loopRewards":{}}',
    0,
    'system_seed',
    UTC_TIMESTAMP(6),
    UTC_TIMESTAMP(6)
  );
