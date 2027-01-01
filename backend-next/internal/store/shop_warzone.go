package store

import (
	"fmt"
	"strings"
)

// This is an allow-list of registered module templates. Prices and stock belong to the publication.
var warzoneModules = []ShopCatalogTemplate{
	{CatalogKey: "weapon_module_critical", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_pve:weapon_module_critical", Name: "致命红字", TypeLabel: "普通模组", Icon: "deuterium_pve:textures/item/weapon_module_critical.png", Rarity: 4, DefaultQty: 1, DeliveryMode: "INVENTORY"},
	{CatalogKey: "weapon_module_weakpoint", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_pve:weapon_module_weakpoint", Name: "弱点大师", TypeLabel: "普通模组", Icon: "deuterium_pve:textures/item/weapon_module_weakpoint.png", Rarity: 4, DefaultQty: 1, DeliveryMode: "INVENTORY"},
	{CatalogKey: "weapon_module_opener", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_pve:weapon_module_opener", Name: "先发制人", TypeLabel: "普通模组", Icon: "deuterium_pve:textures/item/weapon_module_focus.png", Rarity: 4, DefaultQty: 1, DeliveryMode: "INVENTORY"},
	{CatalogKey: "weapon_module_shield_ripper", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_pve:weapon_module_shield_ripper", Name: "撕盾手", TypeLabel: "普通模组", Icon: "deuterium_pve:textures/item/weapon_module_chain.png", Rarity: 4, DefaultQty: 1, DeliveryMode: "INVENTORY"},
	{CatalogKey: "weapon_module_part_breaker", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_pve:weapon_module_part_breaker", Name: "碎骨者", TypeLabel: "普通模组", Icon: "deuterium_pve:textures/item/weapon_module_magazine.png", Rarity: 4, DefaultQty: 1, DeliveryMode: "INVENTORY"},
	{CatalogKey: "weapon_module_demolitions", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_pve:weapon_module_demolitions", Name: "爆破专家", TypeLabel: "普通模组", Icon: "deuterium_pve:textures/item/weapon_module_blast.png", Rarity: 4, DefaultQty: 1, DeliveryMode: "INVENTORY"},
	{CatalogKey: "weapon_module_reload", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_pve:weapon_module_reload", Name: "战术快手", TypeLabel: "普通模组", Icon: "deuterium_pve:textures/item/weapon_module_reload.png", Rarity: 4, DefaultQty: 1, DeliveryMode: "INVENTORY"},
	{CatalogKey: "weapon_module_close_quarters", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_pve:weapon_module_close_quarters", Name: "贴身压制", TypeLabel: "普通模组", Icon: "deuterium_pve:textures/item/weapon_module_spread.png", Rarity: 4, DefaultQty: 1, DeliveryMode: "INVENTORY"},
	{CatalogKey: "weapon_module_skewer", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_pve:weapon_module_skewer", Name: "串糖葫芦", TypeLabel: "普通模组", Icon: "deuterium_pve:textures/item/weapon_module_pierce.png", Rarity: 4, DefaultQty: 1, DeliveryMode: "INVENTORY"},
	{CatalogKey: "weapon_module_split", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_pve:weapon_module_split", Name: "多重分裂弹", TypeLabel: "特殊模组", Icon: "deuterium_pve:textures/item/weapon_module_split.png", Rarity: 5, DefaultQty: 1, DeliveryMode: "INVENTORY"},
	{CatalogKey: "weapon_module_blast", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_pve:weapon_module_blast", Name: "高爆榴弹头", TypeLabel: "特殊模组", Icon: "deuterium_pve:textures/item/weapon_module_blast.png", Rarity: 5, DefaultQty: 1, DeliveryMode: "INVENTORY"},
	{CatalogKey: "weapon_module_pierce", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_pve:weapon_module_pierce", Name: "钻芯跳弹", TypeLabel: "特殊模组", Icon: "deuterium_pve:textures/item/weapon_module_pierce.png", Rarity: 5, DefaultQty: 1, DeliveryMode: "INVENTORY"},
}

// The item is always the registered attachment. Only the in-pack model reference varies.
// Reference prices correspond to the four outpost difficulty budgets. Published prices remain authoritative.
var warzoneAttachments = []ShopCatalogTemplate{
	warzoneAttachment("sight_coyote", "Coyote 红点瞄准镜", "瞄具", 2, 32),
	warzoneAttachment("grip_troy", "TROY 模块化斜角握把", "握把", 2, 32),
	warzoneAttachment("extended_mag_1", "重型扩容弹匣 I", "扩容弹匣", 2, 32),
	warzoneAttachment("light_extended_mag_1", "轻型扩容弹匣 I", "扩容弹匣", 2, 32),
	warzoneAttachment("stock_hk_slim_line", "KS 战术枪托", "枪托", 2, 32),
	warzoneAttachment("muzzle_brake_pioneer", "先锋 A3 制退器", "枪口", 2, 32),
	warzoneAttachment("grip_magpul_afg", "Magpul AFG 斜握把", "握把", 3, 40),
	warzoneAttachment("sight_552", "EOTECH 552 全息瞄具", "瞄具", 3, 40),
	warzoneAttachment("stock_heavy_ctr", "CTR 重型枪托", "枪托", 3, 40),
	warzoneAttachment("extended_mag_2", "重型扩容弹匣 II", "扩容弹匣", 3, 40),
	warzoneAttachment("sniper_extended_mag_1", "狙击扩容弹匣 I", "扩容弹匣", 3, 40),
	warzoneAttachment("shotgun_extended_mag_1", "霰弹扩容弹匣 I", "扩容弹匣", 3, 40),
	warzoneAttachment("laser_ngal", "NGAL 激光指示器", "镭射", 4, 48),
	warzoneAttachment("scope_acog_ta31", "TA31 2 倍瞄具", "瞄具", 4, 48),
	warzoneAttachment("muzzle_silencer_phantom_s1", "幽影 S1 消音器", "枪口", 4, 48),
	warzoneAttachment("light_extended_mag_2", "轻型扩容弹匣 II", "扩容弹匣", 4, 48),
	warzoneAttachment("sniper_extended_mag_2", "狙击扩容弹匣 II", "扩容弹匣", 4, 48),
	warzoneAttachment("shotgun_extended_mag_2", "霰弹扩容弹匣 II", "扩容弹匣", 4, 48),
	warzoneAttachment("scope_lpvo_1_6", "LPVO 1–6 倍瞄具", "瞄具", 5, 64),
	warzoneAttachment("scope_standard_8x", "斥候 4–10 倍瞄具", "瞄具", 5, 64),
	warzoneAttachment("extended_mag_3", "重型扩容弹匣 III", "扩容弹匣", 5, 64),
	warzoneAttachment("light_extended_mag_3", "轻型扩容弹匣 III", "扩容弹匣", 5, 64),
	warzoneAttachment("sniper_extended_mag_3", "狙击扩容弹匣 III", "扩容弹匣", 5, 64),
	warzoneAttachment("shotgun_extended_mag_3", "霰弹扩容弹匣 III", "扩容弹匣", 5, 64),
}

func warzoneAttachment(model, name, slot string, rarity int, price int64) ShopCatalogTemplate {
	return ShopCatalogTemplate{
		CatalogKey: "attachment_" + model, Kind: "ITEM_TEMPLATE", Name: name, TypeLabel: slot,
		ItemID: "tacz:attachment", ItemRef: "tacz:" + model, Rarity: rarity, DefaultQty: 1,
		Icon: "tacz:textures/attachment/slot/" + model + ".png", DeliveryMode: "INVENTORY",
		DefaultPrice: price, Description: "适配枪械可在军械库中装配此" + slot + "。兑换前请确认枪型与插槽。",
	}
}

// SetShopModels runs once at server startup. It extends the picker, never the active shelves.
func (s *Store) SetShopModels(models []ShopCatalogTemplate) {
	seen := make(map[string]bool)
	for _, item := range warzoneAttachments {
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

func validateWarzoneOffer(o ShopOffer, shelf string, models ...ShopCatalogTemplate) error {
	channel := strings.EqualFold(o.Channel, "warzone")
	id := strings.HasPrefix(o.ID, "warzone.")
	currency := strings.EqualFold(o.Currency, WarzonePoints)
	if shelf != "warzone" {
		if channel || id || currency {
			return fmt.Errorf("%w: 战区点数只能在战区货架消费 (%s)", ErrShopInvalid, o.ID)
		}
		return nil
	}
	if o.Channel == "warzone" && id && o.Currency == WarzonePoints && o.Price > 0 && o.Kind == "ITEM_TEMPLATE" &&
		o.TemplateSnbt == "" && len(o.Rewards) == 0 && o.BonusQuantity == 0 && o.Quantity == 1 {
		catalog := warzoneModules
		if o.ItemID == "tacz:attachment" {
			catalog = warzoneAttachments
		}
		for _, item := range catalog {
			if item.ItemID == o.ItemID && item.ItemRef == o.ItemRef {
				return nil
			}
		}
		for _, model := range models {
			if model.ItemID == o.ItemID && model.ItemRef == o.ItemRef {
				return nil
			}
		}
	}
	return fmt.Errorf("%w: %s 仅支持以正数战区点数兑换单件枪械、模组或配件，不支持额外奖励", ErrShopInvalid, o.ID)
}
