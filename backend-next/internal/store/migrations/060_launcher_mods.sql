CREATE TABLE IF NOT EXISTS launcher_mod_manifests (
    digest CHAR(64) PRIMARY KEY,
    resource_label VARCHAR(100) COLLATE utf8mb4_bin NOT NULL,
    payload MEDIUMBLOB NOT NULL,
    created_at DATETIME(6) NOT NULL,
    INDEX launcher_mod_label(resource_label, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS launcher_mod_policies (
    revision BIGINT PRIMARY KEY,
    rules_json MEDIUMBLOB NOT NULL,
    actor_id VARCHAR(64) NOT NULL,
    restored_from BIGINT NULL,
    created_at DATETIME(6) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS launcher_mod_state (
    id TINYINT PRIMARY KEY,
    manifest_digest CHAR(64) NULL,
    revision BIGINT NOT NULL DEFAULT 1
) ENGINE=InnoDB;
INSERT IGNORE INTO launcher_mod_policies(revision,rules_json,actor_id,created_at) VALUES(1,'[]','system',UTC_TIMESTAMP(6));
INSERT IGNORE INTO launcher_mod_state(id) VALUES(1);
