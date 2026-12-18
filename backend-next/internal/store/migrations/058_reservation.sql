-- Public beta campaign. Times are UTC. No production bookings are seeded.
CREATE TABLE IF NOT EXISTS reservation_campaign (
 id VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 phase VARCHAR(12) CHARACTER SET ascii NOT NULL,
 cutoff DATETIME(6) NOT NULL,
 frozen_at DATETIME(6) NULL,
 frozen_count INT UNSIGNED NULL,
 rules_version VARCHAR(32) CHARACTER SET ascii NOT NULL,
 rules_json LONGTEXT NOT NULL
) ENGINE=InnoDB;

INSERT IGNORE INTO reservation_campaign (id, phase, cutoff, rules_version, rules_json)
VALUES ('openbeta_20261231', 'draft', '2026-12-31 04:00:00', 'openbeta-v1',
'{"milestones":[{"at":1,"reward":"信用点 × 1,000"},{"at":10,"reward":"限定补给券 × 5"},{"at":20,"reward":"信用点 × 5,000"},{"at":50,"reward":"限定补给券 × 6"},{"at":100,"reward":"永久头衔 · 拓荒者"},{"at":150,"reward":"限定补给券 × 10"},{"at":200,"reward":"彗星印花集 · 限定外观"}],"squad":[{"at":2,"reward":"信用点 × 5,000"},{"at":3,"reward":"高级武器经验卡 × 10"},{"at":4,"reward":"进阶通行证"},{"at":4,"reward":"中级武器经验卡 × 20"}]}');

CREATE TABLE IF NOT EXISTS reservation_squads (
 id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 campaign VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 leader VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 created_at DATETIME(6) NOT NULL,
 closed_at DATETIME(6) NULL,
 KEY ix_reservation_squads (campaign,closed_at,leader),
 FOREIGN KEY (campaign) REFERENCES reservation_campaign(id),
 FOREIGN KEY (leader) REFERENCES identities(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS reservation_invites (
 id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 squad_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
 target VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NULL,
 friendship_at DATETIME(6) NULL,
 status VARCHAR(12) CHARACTER SET ascii NOT NULL,
 created_at DATETIME(6) NOT NULL,
 expires_at DATETIME(6) NOT NULL,
 updated_at DATETIME(6) NOT NULL,
 KEY ix_reservation_links (squad_id,status,expires_at),
 KEY ix_reservation_targets (target,status),
 FOREIGN KEY (squad_id) REFERENCES reservation_squads(id),
 FOREIGN KEY (target) REFERENCES identities(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS reservation_players (
 campaign VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 user_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 profile_uuid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 game_id VARCHAR(32) NOT NULL,
 booked_at DATETIME(6) NOT NULL,
 squad_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NULL,
 seat TINYINT UNSIGNED NULL,
 invite_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NULL,
 avatar TINYINT UNSIGNED NOT NULL DEFAULT 1,
 frozen_valid BOOLEAN NULL,
 PRIMARY KEY (campaign,user_id),
 UNIQUE KEY uq_reservation_profile (campaign,profile_uuid),
 UNIQUE KEY uq_reservation_seat (squad_id,seat),
 UNIQUE KEY uq_reservation_invite (invite_id),
 KEY ix_reservation_player_time (campaign,booked_at),
 FOREIGN KEY (campaign) REFERENCES reservation_campaign(id),
 FOREIGN KEY (user_id) REFERENCES identities(id),
 FOREIGN KEY (squad_id) REFERENCES reservation_squads(id),
 FOREIGN KEY (invite_id) REFERENCES reservation_invites(id),
 CONSTRAINT ck_reservation_seat CHECK (
  (squad_id IS NULL AND seat IS NULL AND invite_id IS NULL) OR
  (squad_id IS NOT NULL AND seat IS NOT NULL AND
    ((seat=1 AND invite_id IS NULL) OR (seat BETWEEN 2 AND 4 AND invite_id IS NOT NULL)))
 )
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS reservation_actions (
 campaign VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 actor_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 request_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 action VARCHAR(16) CHARACTER SET ascii NOT NULL,
 object_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 created_at DATETIME(6) NOT NULL,
 PRIMARY KEY (campaign,actor_id,request_id),
 KEY ix_reservation_actor_time (actor_id,created_at),
 KEY ix_reservation_history (campaign,created_at)
) ENGINE=InnoDB;
