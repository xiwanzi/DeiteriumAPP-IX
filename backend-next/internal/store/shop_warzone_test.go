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
