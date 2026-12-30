CREATE TABLE IF NOT EXISTS game_title_permission_checks (
 player_uuid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 session_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 last_sequence BIGINT NOT NULL DEFAULT 0,
 missing_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
 missing_since DATETIME(6) NULL,
 last_missing DATETIME(6) NULL,
 report_count INT NOT NULL DEFAULT 0,
 CONSTRAINT fk_game_title_check_player FOREIGN KEY (player_uuid) REFERENCES game_title_players(player_uuid) ON DELETE CASCADE
) ENGINE=InnoDB;
