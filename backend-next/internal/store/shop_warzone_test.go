package store

import (
	"reflect"
	"testing"
)

func TestShopPackModelsPreserveExistingConfigAndEnforceType(t *testing.T) {
	s := &Store{}
	gun := ShopCatalogTemplate{ItemID: "tacz:modern_kinetic_gun", ItemRef: "emxarms:emx_enforcer"}
	part := ShopCatalogTemplate{ItemID: "tacz:attachment", ItemRef: "addon:optic"}
	s.SetShopModels([]ShopCatalogTemplate{gun, part, part, zoneCatalog[len(zoneCatalog)-1]})
	if len(s.shopModels) != 2 {
		t.Fatalf("duplicate models: %v", s.shopModels)
	}
	original, err := NormalizeAndValidateShopConfig(NewDefaultShopConfig())
	if err != nil {
		t.Fatal(err)
	}
	actual, err := normalizeShopConfig(NewDefaultShopConfig(), s.shopModels)
	if err != nil || !reflect.DeepEqual(original, actual) {
		t.Fatalf("original shelves changed: %v", err)
	}
	for _, model := range s.shopModels {
		o := ShopOffer{ID: "warzone.test", Channel: "warzone", Currency: WarzonePoints,
			Name: "样例", Price: 57, Kind: "ITEM_TEMPLATE", ItemID: model.ItemID, ItemRef: model.ItemRef, Quantity: 1, Enabled: true}
		cfg := NewDefaultShopConfig()
		cfg.Warzone.Offers = []ShopOffer{o}
		clean, err := normalizeShopConfig(cfg, s.shopModels)
		if err != nil || clean.Warzone.Offers[0].ItemRef != model.ItemRef {
			t.Fatalf("pack not preserved: %v", err)
		}
		for _, invalid := range []string{"unknown:item", "", "../bad", "addon:optic", "emxarms:emx_enforcer"} {
			if invalid == model.ItemRef {
				continue
			}
			o.ItemRef = invalid
			if validateWarzoneOffer(o, "warzone", s.shopModels...) == nil {
				t.Fatalf("accepted mismatched model: %+v", o)
			}
		}
	}
}

func TestWarzoneAttachmentTemplatesAreSingleRegisteredItems(t *testing.T) {
	seen := map[string]bool{}
	prices := map[int64]int{}
	for _, fit := range zoneCatalog {
		if fit.ItemID != "tacz:attachment" {
			continue
		}
		if seen[fit.ItemRef] || fit.ItemRef == "" || fit.ItemID != "tacz:attachment" || fit.DefaultQty != 1 {
			t.Fatalf("invalid catalog model %q", fit.ItemRef)
		}
		seen[fit.ItemRef] = true
		prices[fit.DefaultPrice]++
		o := ShopOffer{ID: "warzone." + fit.CatalogKey, Channel: "warzone", Name: fit.Name,
			Currency: WarzonePoints, Price: fit.DefaultPrice, Kind: fit.Kind, ItemID: fit.ItemID,
			ItemRef: fit.ItemRef, Quantity: 1, DeliveryMode: fit.DeliveryMode, Enabled: true}
		if _, err := validateShopOffers([]ShopOffer{o}, "warzone", WarzonePoints, map[string]bool{}); err != nil {
			t.Fatal(err)
		}
		if validateWarzoneOffer(o, "credit") == nil {
			t.Fatal("wrong wallet")
		}
		for _, edit := range []func(*ShopOffer){
			func(b *ShopOffer) { b.ItemRef = "tacz:unlisted" },
			func(b *ShopOffer) { b.ItemRef = "" },
			func(b *ShopOffer) { b.ItemID = "deuterium_pve:weapon_module_critical" },
			func(b *ShopOffer) { b.ItemID = "minecraft:diamond" },
			func(b *ShopOffer) { b.TemplateSnbt = "{}" },
			func(b *ShopOffer) { b.Quantity = 2 },
			func(b *ShopOffer) { b.Currency = DefaultQuotaAssetKey },
			func(b *ShopOffer) { b.Price = 0 },
			func(b *ShopOffer) { b.BonusQuantity = 1 },
		} {
			bad := o
			edit(&bad)
			if validateWarzoneOffer(bad, "warzone") == nil {
				t.Fatalf("invalid item accepted %+v", bad)
			}
		}
	}
	for _, price := range []int64{32, 40, 48, 64} {
		if prices[price] != 6 {
			t.Fatal("missing difficulty offers", price)
		}
	}
}
