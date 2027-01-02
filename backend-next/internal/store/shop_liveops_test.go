package store

import (
	"testing"
)

func TestNewDefaultShopConfigAndValidation(t *testing.T) {
	def := NewDefaultShopConfig()
	clean, err := NormalizeAndValidateShopConfig(def)
	if err != nil {
		t.Fatalf("default shop config failed validation: %v", err)
	}
	if len(clean.Tabs) != 7 {
		t.Fatalf("expected 7 tabs, got %d", len(clean.Tabs))
	}
	// Verify default visible tabs: only featured + quota
	visible := map[string]bool{}
	for _, tab := range clean.Tabs {
		if tab.Visible {
			visible[tab.Key] = true
		}
	}
	if len(visible) != 2 || !visible["featured"] || !visible["quota"] {
		t.Fatalf("unexpected default visible tabs: %+v", visible)
	}
	if clean.Tabs[0].Label != "精选" || clean.Tabs[4].Label != "武库配额交易" || clean.Tabs[5].Label != "团队交易所" {
		t.Fatalf("unexpected tab labels: %+v", clean.Tabs)
	}
	if clean.TeamExchange.ShowClaimButton || clean.TeamExchange.ShowHelpButton {
		t.Fatalf("team exchange claim/help buttons must remain permanently disabled")
	}
	if clean.Monthly.MaxStackDays != 180 || clean.Monthly.LpPermissionNode != "deuterium.shop.monthly_pass" {
		t.Fatalf("unexpected monthly defaults: %+v", clean.Monthly)
	}
	if len(clean.Quota.Offers) != 12 {
		t.Fatalf("expected 12 default quota offers, got %d", len(clean.Quota.Offers))
	}
	// Only featured.monthly is visible in Featured by default
	visibleFeatured := 0
	for _, f := range clean.FeaturedItems {
		if f.Visible {
			visibleFeatured++
			if f.Key != "featured.monthly" {
				t.Fatalf("unexpected visible featured item: %+v", f)
			}
		}
	}
	if visibleFeatured != 1 {
		t.Fatalf("expected exactly 1 visible featured item, got %d", visibleFeatured)
	}

	// Reject all tabs hidden
	noTabs := clean
	noTabs.Tabs = make([]ShopTabConfig, len(clean.Tabs))
	copy(noTabs.Tabs, clean.Tabs)
	for i := range noTabs.Tabs {
		noTabs.Tabs[i].Visible = false
	}
	if _, err := NormalizeAndValidateShopConfig(noTabs); err == nil {
		t.Fatalf("expected hiding all tabs to fail validation")
	}

	// Reject maxStackDays < durationDays
	badMonthly := clean
	badMonthly.Monthly.MaxStackDays = 15
	if _, err := NormalizeAndValidateShopConfig(badMonthly); err == nil {
		t.Fatalf("expected maxStackDays < durationDays to fail validation")
	}

	// Reject duplicate offer ID across channels
	dup := clean
	dup.TeamExchange.Offers = append([]ShopOffer(nil), clean.TeamExchange.Offers...)
	dup.TeamExchange.Offers[0].ID = clean.Quota.Offers[0].ID
	if _, err := NormalizeAndValidateShopConfig(dup); err == nil {
		t.Fatalf("expected duplicate offer ID to fail validation")
	}

	// Force team exchange legacy claim/help flags back to false even if tampered
	tampered := clean
	tampered.TeamExchange.ShowClaimButton = true
	tampered.TeamExchange.ShowHelpButton = true
	sanitized, err := NormalizeAndValidateShopConfig(tampered)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if sanitized.TeamExchange.ShowClaimButton || sanitized.TeamExchange.ShowHelpButton {
		t.Fatalf("expected team exchange claim/help flags to be forced off")
	}

	// Verify Monthly Pass daily reward set to 1x supply_ticket_limited (with stale fields stripped cleanly)
	limitedDaily := clean
	limitedDaily.Monthly.DailyRewards = []ShopRewardSpec{
		{
			Kind:         "VIRTUAL_ASSET",
			AssetKey:     "supply_ticket_limited",
			Name:         "限定武器补给券",
			Icon:         "item-item_ticketgacha_special_single.png",
			Rarity:       6,
			Count:        1,
			ItemID:       "deuterium_materials:blue_iron_ore",
			Currency:     "CREDIT",
			AmountCents:  20000,
			DeliveryMode: "INVENTORY",
		},
	}
	validatedDaily, err := NormalizeAndValidateShopConfig(limitedDaily)
	if err != nil {
		t.Fatalf("monthly daily supply_ticket_limited failed validation: %v", err)
	}
	if len(validatedDaily.Monthly.DailyRewards) != 1 {
		t.Fatalf("expected 1 daily reward, got %d", len(validatedDaily.Monthly.DailyRewards))
	}
	gotRw := validatedDaily.Monthly.DailyRewards[0]
	if gotRw.Kind != "VIRTUAL_ASSET" || gotRw.AssetKey != "supply_ticket_limited" || gotRw.Count != 1 {
		t.Fatalf("unexpected validated daily reward: %+v", gotRw)
	}
	if gotRw.ItemID != "" || gotRw.Currency != "" || gotRw.AmountCents != 0 {
		t.Fatalf("expected stale cross-kind fields to be cleared, got: %+v", gotRw)
	}
}

func TestWarzoneIsolation(t *testing.T) {
	c := NewDefaultShopConfig()
	c.Tabs = c.Tabs[:6]
	if clean, err := NormalizeAndValidateShopConfig(c); err != nil || len(clean.Tabs) != 7 || clean.Tabs[6].Visible {
		t.Fatal("old config must not open a new shelf", err)
	}
	for _, m := range zoneCatalog {
		if m.ItemID == "tacz:attachment" {
			continue
		}
		o := ShopOffer{ID: "warzone." + m.CatalogKey, Name: m.Name, Kind: m.Kind, ItemID: m.ItemID, Quantity: 1, Price: 17, Channel: "warzone", Currency: WarzonePoints}
		c.Warzone.Offers = []ShopOffer{o}
		if _, err := NormalizeAndValidateShopConfig(c); err != nil {
			t.Fatal(err)
		}
		if validateWarzoneOffer(o, "quota") == nil {
			t.Fatal("mixed shelf")
		}
		for _, edit := range []func(*ShopOffer){func(x *ShopOffer) { x.Currency = DefaultQuotaAssetKey }, func(x *ShopOffer) { x.ItemID = "minecraft:diamond" }, func(x *ShopOffer) { x.Price = 0 }, func(x *ShopOffer) { x.TemplateSnbt = "{}" }, func(x *ShopOffer) { x.Rewards = []ShopRewardSpec{{Kind: "CURRENCY"}} }} {
			bad := o
			edit(&bad)
			if validateWarzoneOffer(bad, "warzone") == nil {
				t.Fatalf("accepted %+v", bad)
			}
		}
	}
}
