-- File recovery only. MEK player inventories remain locked under domain:mek.
INSERT IGNORE INTO backup_asset_states(asset_key,layer,backup_enabled,online_rollback_enabled,capability_note,updated_at) VALUES
('world:login','L3_WORLD',1,0,'Login 地图与同批 SQLite',UTC_TIMESTAMP(3)),
('world:mek','L3_WORLD',1,0,'MEK 世界与维度，不覆盖独立玩家域',UTC_TIMESTAMP(3));
