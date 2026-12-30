-- One durable job per campaign. All timestamps refer to UTC.
CREATE TABLE IF NOT EXISTS reservation_job (
 campaign VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 opens_at DATETIME(6) NOT NULL,
 closes_at DATETIME(6) NOT NULL,
 paused BOOLEAN NOT NULL DEFAULT FALSE,
 last_check DATETIME(6),
 next_check DATETIME(6) NOT NULL,
 status VARCHAR(32) CHARACTER SET ascii NOT NULL DEFAULT 'SCHEDULED',
 FOREIGN KEY (campaign) REFERENCES reservation_campaign(id)
) ENGINE=InnoDB;

INSERT IGNORE INTO reservation_job(campaign,opens_at,closes_at,next_check)
 VALUES ('openbeta_20261231','2026-12-31 04:00:00','2027-01-30 04:00:00','2026-12-31 04:00:00');

CREATE TABLE IF NOT EXISTS reservation_snapshot (
 campaign VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 cutoff DATETIME(6) NOT NULL, created_at DATETIME(6) NOT NULL,
 rules_version VARCHAR(32) CHARACTER SET ascii NOT NULL,
 rules_json LONGTEXT NOT NULL,
 rules_hash CHAR(64) CHARACTER SET ascii NOT NULL,
 actual_count INT UNSIGNED NOT NULL, official_count INT UNSIGNED NOT NULL,
 unlocked_json TEXT NOT NULL,
 FOREIGN KEY (campaign) REFERENCES reservation_campaign(id)
) ENGINE=InnoDB;

-- Preserve the pre-mutation result if an account changes after the cutoff but before freeze.
CREATE TABLE IF NOT EXISTS reservation_cutoff_guard (
 campaign VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 user_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 valid BOOLEAN NOT NULL, verified BOOLEAN NOT NULL,
 PRIMARY KEY (campaign,user_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS reservation_roster (
 campaign VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 user_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 profile_uuid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 squad_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NULL,
 seat TINYINT UNSIGNED NULL, verified BOOLEAN NOT NULL,
 PRIMARY KEY (campaign,user_id),
 UNIQUE KEY uq_reservation_roster_uuid (campaign,profile_uuid),
 KEY ix_reservation_roster_squad (campaign,squad_id),
 FOREIGN KEY (campaign) REFERENCES reservation_snapshot(campaign)
) ENGINE=InnoDB;

-- Verification may follow the first login. Never use last_seen to infer either timestamp.
CREATE TABLE IF NOT EXISTS reservation_verification (
 campaign VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 user_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 profile_uuid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 verified_at DATETIME(6) NOT NULL,
 PRIMARY KEY (campaign,user_id,profile_uuid)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS reservation_arrival (
 sequence_id BIGINT AUTO_INCREMENT PRIMARY KEY,
 campaign VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 profile_uuid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 node_id VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 session_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 arrived_at DATETIME(6) NOT NULL, received_at DATETIME(6) NOT NULL,
 UNIQUE KEY uq_reservation_arrival (campaign,profile_uuid),
 UNIQUE KEY uq_reservation_session (campaign,session_hash)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS reservation_rewards (
 business_id VARCHAR(48) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 campaign VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 user_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 profile_uuid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 source VARCHAR(16) CHARACTER SET ascii NOT NULL,
 tier SMALLINT UNSIGNED NOT NULL,
 reward VARCHAR(32) CHARACTER SET ascii NOT NULL,
 quantity INT UNSIGNED NOT NULL,
 state VARCHAR(20) CHARACTER SET ascii NOT NULL,
 attempts INT UNSIGNED NOT NULL DEFAULT 0,
 next_attempt DATETIME(6) NULL,
 detail VARCHAR(64) CHARACTER SET ascii NOT NULL DEFAULT '',
 receipt VARCHAR(128) CHARACTER SET ascii NOT NULL DEFAULT '',
 created_at DATETIME(6) NOT NULL, updated_at DATETIME(6) NOT NULL,
 UNIQUE KEY uq_reservation_earned (campaign,user_id,source,tier,reward),
 UNIQUE KEY uq_reservation_benefit (campaign,profile_uuid,source,tier,reward),
 KEY ix_reservation_lease (campaign,next_attempt),
 FOREIGN KEY (campaign,user_id) REFERENCES reservation_roster(campaign,user_id)
) ENGINE=InnoDB;
