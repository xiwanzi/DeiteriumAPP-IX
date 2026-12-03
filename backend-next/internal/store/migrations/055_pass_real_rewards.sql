-- 055_pass_real_rewards.sql (Real weapon XP cards, official credit/ticket icons, and Endfield material presets)

ALTER TABLE liveops_pass_virtual_assets
  ADD COLUMN IF NOT EXISTS item_id VARCHAR(128) NOT NULL DEFAULT '' AFTER default_rarity;

UPDATE liveops_pass_virtual_assets
SET display_name='信用点', default_icon='credit_card', tooltip='直接入账玩家 XConomy 信用点钱包', updated_at=UTC_TIMESTAMP(6)
WHERE asset_key='credit';

UPDATE liveops_pass_virtual_assets
SET display_name='常驻补给兑换券', default_icon='ticket_standard', tooltip='真实入账玩家常驻武器补给券余额（可直接抽卡）', updated_at=UTC_TIMESTAMP(6)
WHERE asset_key='supply_ticket_standard';

UPDATE liveops_pass_virtual_assets
SET display_name='限定补给兑换券', default_icon='ticket_limited', tooltip='真实入账玩家限定武器补给券余额（可直接抽卡）', updated_at=UTC_TIMESTAMP(6)
WHERE asset_key='supply_ticket_limited';

INSERT INTO liveops_pass_virtual_assets
  (asset_key, kind, display_name, default_icon, default_rarity, item_id, currency, unit_cents, permission_node, tooltip, enabled, updated_at)
VALUES
  ('weapon_xp_card_basic', 'ITEM_TEMPLATE', '初级武器经验卡', 'weapon_xp_card_basic', 2, 'deuterium_pve:weapon_xp_card_basic', 'CREDIT', 0, '', '真物品：每张提供 2,000 武器经验，可用于军械库升级', TRUE, UTC_TIMESTAMP(6)),
  ('weapon_xp_card_advanced', 'ITEM_TEMPLATE', '中级武器经验卡', 'weapon_xp_card_advanced', 3, 'deuterium_pve:weapon_xp_card_advanced', 'CREDIT', 0, '', '真物品：每张提供 10,000 武器经验，可用于军械库升级', TRUE, UTC_TIMESTAMP(6)),
  ('weapon_xp_card_rare', 'ITEM_TEMPLATE', '高级武器经验卡', 'weapon_xp_card_rare', 4, 'deuterium_pve:weapon_xp_card_rare', 'CREDIT', 0, '', '真物品：每张提供 50,000 武器经验，可用于军械库升级', TRUE, UTC_TIMESTAMP(6)),
  ('mat_weapon_exp_module', 'ITEM_TEMPLATE', '武器经验模块', 'wexp', 3, 'deuterium_materials:weapon_exp_module', 'CREDIT', 0, '', '真物品：终末地协议材料 · 武器培养素材', TRUE, UTC_TIMESTAMP(6)),
  ('mat_weapon_exp_module_high', 'ITEM_TEMPLATE', '高级武器经验模块', 'wexp_yellow', 5, 'deuterium_materials:weapon_exp_module_high', 'CREDIT', 0, '', '真物品：终末地协议材料 · 高阶武器培养素材', TRUE, UTC_TIMESTAMP(6)),
  ('mat_weapon_inspector', 'ITEM_TEMPLATE', '武器检查装置', 'probe', 4, 'deuterium_materials:weapon_inspector', 'CREDIT', 0, '', '真物品：终末地协议材料 · 武器培养与突破素材', TRUE, UTC_TIMESTAMP(6)),
  ('mat_weapon_inspector_high', 'ITEM_TEMPLATE', '高级武器检查装置', 'wbox', 4, 'deuterium_materials:weapon_inspector_high', 'CREDIT', 0, '', '真物品：终末地协议材料 · 武器高阶突破素材', TRUE, UTC_TIMESTAMP(6)),
  ('mat_blue_iron_ore', 'ITEM_TEMPLATE', '蓝铁矿', 'ore_blue', 3, 'deuterium_materials:blue_iron_ore', 'CREDIT', 0, '', '真物品：终末地协议材料 · 工业与装备制造素材', TRUE, UTC_TIMESTAMP(6)),
  ('mat_advanced_promotion_material', 'ITEM_TEMPLATE', '高级晋升材料', 'wbox', 4, 'deuterium_materials:advanced_promotion_material', 'CREDIT', 0, '', '真物品：终末地协议材料 · 高阶晋升突破素材', TRUE, UTC_TIMESTAMP(6)),
  ('mat_skill_mastery_material', 'ITEM_TEMPLATE', '技能专精材料', 'wbox', 5, 'deuterium_materials:skill_mastery_material', 'CREDIT', 0, '', '真物品：终末地协议材料 · 技能高阶专精素材', TRUE, UTC_TIMESTAMP(6))
ON DUPLICATE KEY UPDATE
  kind=VALUES(kind),
  display_name=VALUES(display_name),
  default_icon=VALUES(default_icon),
  default_rarity=VALUES(default_rarity),
  item_id=VALUES(item_id),
  tooltip=VALUES(tooltip),
  enabled=TRUE,
  updated_at=UTC_TIMESTAMP(6);
