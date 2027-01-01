package store

import (
	"fmt"
	"strings"
)

const WarzonePoints = "warzone_points"

var zoneCatalog = []ShopCatalogTemplate{
	{CatalogKey: "warzone_0", ItemID: "deuterium_pve:weapon_module_critical", ItemRef: "", Name: "致命红字", Description: "", Icon: "deuterium_pve:textures/item/weapon_module_critical.png", Kind: "ITEM_TEMPLATE", TypeLabel: "普通模组", Rarity: 4, DefaultQty: 1, DefaultPrice: 32, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_1", ItemID: "deuterium_pve:weapon_module_weakpoint", ItemRef: "", Name: "弱点大师", Description: "", Icon: "deuterium_pve:textures/item/weapon_module_weakpoint.png", Kind: "ITEM_TEMPLATE", TypeLabel: "普通模组", Rarity: 4, DefaultQty: 1, DefaultPrice: 32, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_2", ItemID: "deuterium_pve:weapon_module_opener", ItemRef: "", Name: "先发制人", Description: "", Icon: "deuterium_pve:textures/item/weapon_module_focus.png", Kind: "ITEM_TEMPLATE", TypeLabel: "普通模组", Rarity: 4, DefaultQty: 1, DefaultPrice: 32, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_3", ItemID: "deuterium_pve:weapon_module_shield_ripper", ItemRef: "", Name: "撕盾手", Description: "", Icon: "deuterium_pve:textures/item/weapon_module_chain.png", Kind: "ITEM_TEMPLATE", TypeLabel: "普通模组", Rarity: 4, DefaultQty: 1, DefaultPrice: 32, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_4", ItemID: "deuterium_pve:weapon_module_part_breaker", ItemRef: "", Name: "碎骨者", Description: "", Icon: "deuterium_pve:textures/item/weapon_module_magazine.png", Kind: "ITEM_TEMPLATE", TypeLabel: "普通模组", Rarity: 4, DefaultQty: 1, DefaultPrice: 32, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_5", ItemID: "deuterium_pve:weapon_module_demolitions", ItemRef: "", Name: "爆破专家", Description: "", Icon: "deuterium_pve:textures/item/weapon_module_blast.png", Kind: "ITEM_TEMPLATE", TypeLabel: "普通模组", Rarity: 4, DefaultQty: 1, DefaultPrice: 32, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_6", ItemID: "deuterium_pve:weapon_module_reload", ItemRef: "", Name: "战术快手", Description: "", Icon: "deuterium_pve:textures/item/weapon_module_reload.png", Kind: "ITEM_TEMPLATE", TypeLabel: "普通模组", Rarity: 4, DefaultQty: 1, DefaultPrice: 32, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_7", ItemID: "deuterium_pve:weapon_module_close_quarters", ItemRef: "", Name: "贴身压制", Description: "", Icon: "deuterium_pve:textures/item/weapon_module_spread.png", Kind: "ITEM_TEMPLATE", TypeLabel: "普通模组", Rarity: 4, DefaultQty: 1, DefaultPrice: 32, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_8", ItemID: "deuterium_pve:weapon_module_skewer", ItemRef: "", Name: "串糖葫芦", Description: "", Icon: "deuterium_pve:textures/item/weapon_module_pierce.png", Kind: "ITEM_TEMPLATE", TypeLabel: "普通模组", Rarity: 4, DefaultQty: 1, DefaultPrice: 32, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_9", ItemID: "deuterium_pve:weapon_module_split", ItemRef: "", Name: "多重分裂弹", Description: "", Icon: "deuterium_pve:textures/item/weapon_module_split.png", Kind: "ITEM_TEMPLATE", TypeLabel: "特殊模组", Rarity: 5, DefaultQty: 1, DefaultPrice: 32, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_10", ItemID: "deuterium_pve:weapon_module_blast", ItemRef: "", Name: "高爆榴弹头", Description: "", Icon: "deuterium_pve:textures/item/weapon_module_blast.png", Kind: "ITEM_TEMPLATE", TypeLabel: "特殊模组", Rarity: 5, DefaultQty: 1, DefaultPrice: 32, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_11", ItemID: "deuterium_pve:weapon_module_pierce", ItemRef: "", Name: "钻芯跳弹", Description: "", Icon: "deuterium_pve:textures/item/weapon_module_pierce.png", Kind: "ITEM_TEMPLATE", TypeLabel: "特殊模组", Rarity: 5, DefaultQty: 1, DefaultPrice: 32, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_12", ItemID: "tacz:attachment", ItemRef: "tacz:sight_coyote", Name: "Coyote 红点瞄准镜", Description: "适配枪械可在军械库中装配此瞄具。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/sight_coyote.png", Kind: "ITEM_TEMPLATE", TypeLabel: "瞄具", Rarity: 2, DefaultQty: 1, DefaultPrice: 32, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_13", ItemID: "tacz:attachment", ItemRef: "tacz:grip_troy", Name: "TROY 模块化斜角握把", Description: "适配枪械可在军械库中装配此握把。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/grip_troy.png", Kind: "ITEM_TEMPLATE", TypeLabel: "握把", Rarity: 2, DefaultQty: 1, DefaultPrice: 32, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_14", ItemID: "tacz:attachment", ItemRef: "tacz:extended_mag_1", Name: "重型扩容弹匣 I", Description: "适配枪械可在军械库中装配此扩容弹匣。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/extended_mag_1.png", Kind: "ITEM_TEMPLATE", TypeLabel: "扩容弹匣", Rarity: 2, DefaultQty: 1, DefaultPrice: 32, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_15", ItemID: "tacz:attachment", ItemRef: "tacz:light_extended_mag_1", Name: "轻型扩容弹匣 I", Description: "适配枪械可在军械库中装配此扩容弹匣。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/light_extended_mag_1.png", Kind: "ITEM_TEMPLATE", TypeLabel: "扩容弹匣", Rarity: 2, DefaultQty: 1, DefaultPrice: 32, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_16", ItemID: "tacz:attachment", ItemRef: "tacz:stock_hk_slim_line", Name: "KS 战术枪托", Description: "适配枪械可在军械库中装配此枪托。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/stock_hk_slim_line.png", Kind: "ITEM_TEMPLATE", TypeLabel: "枪托", Rarity: 2, DefaultQty: 1, DefaultPrice: 32, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_17", ItemID: "tacz:attachment", ItemRef: "tacz:muzzle_brake_pioneer", Name: "先锋 A3 制退器", Description: "适配枪械可在军械库中装配此枪口。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/muzzle_brake_pioneer.png", Kind: "ITEM_TEMPLATE", TypeLabel: "枪口", Rarity: 2, DefaultQty: 1, DefaultPrice: 32, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_18", ItemID: "tacz:attachment", ItemRef: "tacz:grip_magpul_afg", Name: "Magpul AFG 斜握把", Description: "适配枪械可在军械库中装配此握把。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/grip_magpul_afg.png", Kind: "ITEM_TEMPLATE", TypeLabel: "握把", Rarity: 3, DefaultQty: 1, DefaultPrice: 40, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_19", ItemID: "tacz:attachment", ItemRef: "tacz:sight_552", Name: "EOTECH 552 全息瞄具", Description: "适配枪械可在军械库中装配此瞄具。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/sight_552.png", Kind: "ITEM_TEMPLATE", TypeLabel: "瞄具", Rarity: 3, DefaultQty: 1, DefaultPrice: 40, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_20", ItemID: "tacz:attachment", ItemRef: "tacz:stock_heavy_ctr", Name: "CTR 重型枪托", Description: "适配枪械可在军械库中装配此枪托。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/stock_heavy_ctr.png", Kind: "ITEM_TEMPLATE", TypeLabel: "枪托", Rarity: 3, DefaultQty: 1, DefaultPrice: 40, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_21", ItemID: "tacz:attachment", ItemRef: "tacz:extended_mag_2", Name: "重型扩容弹匣 II", Description: "适配枪械可在军械库中装配此扩容弹匣。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/extended_mag_2.png", Kind: "ITEM_TEMPLATE", TypeLabel: "扩容弹匣", Rarity: 3, DefaultQty: 1, DefaultPrice: 40, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_22", ItemID: "tacz:attachment", ItemRef: "tacz:sniper_extended_mag_1", Name: "狙击扩容弹匣 I", Description: "适配枪械可在军械库中装配此扩容弹匣。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/sniper_extended_mag_1.png", Kind: "ITEM_TEMPLATE", TypeLabel: "扩容弹匣", Rarity: 3, DefaultQty: 1, DefaultPrice: 40, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_23", ItemID: "tacz:attachment", ItemRef: "tacz:shotgun_extended_mag_1", Name: "霰弹扩容弹匣 I", Description: "适配枪械可在军械库中装配此扩容弹匣。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/shotgun_extended_mag_1.png", Kind: "ITEM_TEMPLATE", TypeLabel: "扩容弹匣", Rarity: 3, DefaultQty: 1, DefaultPrice: 40, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_24", ItemID: "tacz:attachment", ItemRef: "tacz:laser_ngal", Name: "NGAL 激光指示器", Description: "适配枪械可在军械库中装配此镭射。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/laser_ngal.png", Kind: "ITEM_TEMPLATE", TypeLabel: "镭射", Rarity: 4, DefaultQty: 1, DefaultPrice: 48, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_25", ItemID: "tacz:attachment", ItemRef: "tacz:scope_acog_ta31", Name: "TA31 2 倍瞄具", Description: "适配枪械可在军械库中装配此瞄具。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/scope_acog_ta31.png", Kind: "ITEM_TEMPLATE", TypeLabel: "瞄具", Rarity: 4, DefaultQty: 1, DefaultPrice: 48, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_26", ItemID: "tacz:attachment", ItemRef: "tacz:muzzle_silencer_phantom_s1", Name: "幽影 S1 消音器", Description: "适配枪械可在军械库中装配此枪口。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/muzzle_silencer_phantom_s1.png", Kind: "ITEM_TEMPLATE", TypeLabel: "枪口", Rarity: 4, DefaultQty: 1, DefaultPrice: 48, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_27", ItemID: "tacz:attachment", ItemRef: "tacz:light_extended_mag_2", Name: "轻型扩容弹匣 II", Description: "适配枪械可在军械库中装配此扩容弹匣。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/light_extended_mag_2.png", Kind: "ITEM_TEMPLATE", TypeLabel: "扩容弹匣", Rarity: 4, DefaultQty: 1, DefaultPrice: 48, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_28", ItemID: "tacz:attachment", ItemRef: "tacz:sniper_extended_mag_2", Name: "狙击扩容弹匣 II", Description: "适配枪械可在军械库中装配此扩容弹匣。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/sniper_extended_mag_2.png", Kind: "ITEM_TEMPLATE", TypeLabel: "扩容弹匣", Rarity: 4, DefaultQty: 1, DefaultPrice: 48, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_29", ItemID: "tacz:attachment", ItemRef: "tacz:shotgun_extended_mag_2", Name: "霰弹扩容弹匣 II", Description: "适配枪械可在军械库中装配此扩容弹匣。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/shotgun_extended_mag_2.png", Kind: "ITEM_TEMPLATE", TypeLabel: "扩容弹匣", Rarity: 4, DefaultQty: 1, DefaultPrice: 48, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_30", ItemID: "tacz:attachment", ItemRef: "tacz:scope_lpvo_1_6", Name: "LPVO 1–6 倍瞄具", Description: "适配枪械可在军械库中装配此瞄具。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/scope_lpvo_1_6.png", Kind: "ITEM_TEMPLATE", TypeLabel: "瞄具", Rarity: 5, DefaultQty: 1, DefaultPrice: 64, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_31", ItemID: "tacz:attachment", ItemRef: "tacz:scope_standard_8x", Name: "斥候 4–10 倍瞄具", Description: "适配枪械可在军械库中装配此瞄具。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/scope_standard_8x.png", Kind: "ITEM_TEMPLATE", TypeLabel: "瞄具", Rarity: 5, DefaultQty: 1, DefaultPrice: 64, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_32", ItemID: "tacz:attachment", ItemRef: "tacz:extended_mag_3", Name: "重型扩容弹匣 III", Description: "适配枪械可在军械库中装配此扩容弹匣。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/extended_mag_3.png", Kind: "ITEM_TEMPLATE", TypeLabel: "扩容弹匣", Rarity: 5, DefaultQty: 1, DefaultPrice: 64, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_33", ItemID: "tacz:attachment", ItemRef: "tacz:light_extended_mag_3", Name: "轻型扩容弹匣 III", Description: "适配枪械可在军械库中装配此扩容弹匣。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/light_extended_mag_3.png", Kind: "ITEM_TEMPLATE", TypeLabel: "扩容弹匣", Rarity: 5, DefaultQty: 1, DefaultPrice: 64, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_34", ItemID: "tacz:attachment", ItemRef: "tacz:sniper_extended_mag_3", Name: "狙击扩容弹匣 III", Description: "适配枪械可在军械库中装配此扩容弹匣。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/sniper_extended_mag_3.png", Kind: "ITEM_TEMPLATE", TypeLabel: "扩容弹匣", Rarity: 5, DefaultQty: 1, DefaultPrice: 64, DeliveryMode: "INVENTORY"},
	{CatalogKey: "warzone_35", ItemID: "tacz:attachment", ItemRef: "tacz:shotgun_extended_mag_3", Name: "霰弹扩容弹匣 III", Description: "适配枪械可在军械库中装配此扩容弹匣。兑换前请确认枪型与插槽。", Icon: "tacz:textures/attachment/slot/shotgun_extended_mag_3.png", Kind: "ITEM_TEMPLATE", TypeLabel: "扩容弹匣", Rarity: 5, DefaultQty: 1, DefaultPrice: 64, DeliveryMode: "INVENTORY"},
}

// SetShopModels runs once at server startup. It extends the picker, never the active shelves.
func (s *Store) SetShopModels(models []ShopCatalogTemplate) {
	seen := make(map[string]bool)
	for _, item := range zoneCatalog {
		seen[item.ItemID+" "+item.ItemRef] = true
	}
	s.shopModels = nil
	for _, model := range models {
		key := model.ItemID + " " + model.ItemRef
		if seen[key] || model.ItemRef == "" || (model.ItemID != "tacz:attachment" && model.ItemID != "tacz:modern_kinetic_gun") {
			continue
		}
		seen[key] = true
		s.shopModels = append(s.shopModels, model)
	}
}

func validateWarzoneOffer(o ShopOffer, channel string, models ...ShopCatalogTemplate) error {
	zone := strings.HasPrefix(o.ID, "warzone.") || strings.EqualFold(o.Channel, "warzone") || strings.EqualFold(o.Currency, WarzonePoints)
	if channel != "warzone" {
		if zone {
			return fmt.Errorf("%w: 战区点数只能在战区货架消费 (%s)", ErrShopInvalid, o.ID)
		}
		return nil
	}
	if strings.HasPrefix(o.ID, "warzone.") && o.Channel == "warzone" && o.Currency == WarzonePoints && o.Price > 0 && o.Quantity == 1 && o.BonusQuantity == 0 && len(o.Rewards) == 0 && o.Kind == "ITEM_TEMPLATE" && o.TemplateSnbt == "" {
		for _, t := range models {
			if o.ItemID == t.ItemID && o.ItemRef == t.ItemRef {
				return nil
			}
		}
		for _, t := range zoneCatalog {
			if o.ItemID == t.ItemID && o.ItemRef == t.ItemRef {
				return nil
			}
		}
	}
	return fmt.Errorf("%w: %s 仅支持以正数战区点数兑换单件枪械、模组或配件，不支持额外奖励", ErrShopInvalid, o.ID)
}
