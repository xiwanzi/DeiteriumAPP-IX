CREATE TABLE IF NOT EXISTS vehicle_nodes (
 node_id VARCHAR(32) NOT NULL, world_id CHAR(36) NOT NULL,
 seen_ms BIGINT NOT NULL, PRIMARY KEY(node_id,world_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS vehicle_catalog (
 node_id VARCHAR(32) NOT NULL, world_id CHAR(36) NOT NULL,
 catalog_id CHAR(64) NOT NULL, definition MEDIUMTEXT NOT NULL,
 PRIMARY KEY(node_id,world_id,catalog_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS vehicle_fleet (
 scope_id VARCHAR(108) NOT NULL PRIMARY KEY, node_id VARCHAR(32) NOT NULL, world_id CHAR(36) NOT NULL,
 vehicle_id CHAR(36) NOT NULL, owner_id CHAR(36) NOT NULL, owner_name VARCHAR(80) NOT NULL,
 plate VARCHAR(48) NOT NULL, plate_key VARCHAR(48) NOT NULL, model VARCHAR(160) NOT NULL, label VARCHAR(100) NOT NULL,
 status VARCHAR(16) NOT NULL, version_id CHAR(36) NOT NULL, catalog_id VARCHAR(64) NOT NULL,
 state_json TEXT NOT NULL, updated_ms BIGINT NOT NULL,
 KEY vehicle_owner(owner_id), KEY vehicle_owner_name(owner_name), KEY vehicle_plate(plate_key),
 KEY vehicle_model(model), KEY vehicle_seen(updated_ms,scope_id), KEY vehicle_node(node_id,world_id,status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS vehicle_activity (
 seq BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, request_id CHAR(36) NOT NULL UNIQUE,
 scope_id VARCHAR(108) NOT NULL, node_id VARCHAR(32) NOT NULL, world_id CHAR(36) NOT NULL,
 actor_id VARCHAR(128) NOT NULL, kind VARCHAR(32) NOT NULL, reason VARCHAR(320) NOT NULL,
 payload TEXT NOT NULL, stage VARCHAR(16) NOT NULL, message VARCHAR(512) NOT NULL,
 active_scope VARCHAR(108) NULL UNIQUE, created_ms BIGINT NOT NULL, changed_ms BIGINT NOT NULL,
 KEY vehicle_history(scope_id,seq), KEY vehicle_pending(node_id,world_id,stage,seq)
) ENGINE=InnoDB;
