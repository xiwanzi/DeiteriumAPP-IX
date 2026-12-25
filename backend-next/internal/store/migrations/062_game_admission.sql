CREATE TABLE IF NOT EXISTS game_admission_runtime (
    cluster_id TINYINT PRIMARY KEY,
    revision BIGINT NOT NULL,
    snapshot MEDIUMBLOB NOT NULL,
    updated_at DATETIME(3) NOT NULL
) ENGINE=InnoDB;
INSERT IGNORE INTO game_admission_runtime(cluster_id,revision,snapshot,updated_at) VALUES (1,0,'{}',UTC_TIMESTAMP(3));
CREATE TABLE IF NOT EXISTS game_admission_history (
    revision BIGINT PRIMARY KEY,
    actor_id VARCHAR(128) NOT NULL,
    change_json TEXT NOT NULL,
    created_at DATETIME(3) NOT NULL
) ENGINE=InnoDB;
