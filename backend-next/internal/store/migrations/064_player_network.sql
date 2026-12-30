CREATE TABLE IF NOT EXISTS player_network_logins (
  player_uuid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  connection_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  source_kind VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  address VARCHAR(45) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  player_name VARCHAR(64) NOT NULL,
  observed_ms BIGINT NOT NULL,
  PRIMARY KEY (player_uuid, connection_id, source_kind),
  INDEX player_recent (player_uuid, observed_ms),
  INDEX address_recent (address, observed_ms, player_uuid),
  INDEX expiry (observed_ms)
) ENGINE=InnoDB;
