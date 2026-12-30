CREATE TABLE IF NOT EXISTS world_travel_points (
  point_id VARCHAR(48) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  revision BIGINT NOT NULL,
  record_json JSON NOT NULL,
  changed_by VARCHAR(100) NOT NULL,
  updated_at DATETIME(6) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS world_travel_history (
  point_id VARCHAR(48) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  revision BIGINT NOT NULL,
  action_name VARCHAR(16) NOT NULL,
  record_json JSON NOT NULL,
  changed_by VARCHAR(100) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  PRIMARY KEY(point_id,revision)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
