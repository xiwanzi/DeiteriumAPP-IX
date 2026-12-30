package store

import "testing"

func TestWarzoneAttachmentTemplatesAreSingleRegisteredItems(t *testing.T) {
	seen := map[string]bool{}
	prices := map[int64]int{}
	for _, fit := range warzoneAttachments {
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
