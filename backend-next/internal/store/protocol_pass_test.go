package store

import (
	"testing"
)

func TestNormalizeAndValidatePassSeasonDefaultsAndInvariants(t *testing.T) {
	s := NewDefaultPassSeason("s1_qicheng", "启程")
	s.Tasks = nil // Deferred task wiring: empty tasks are allowed cleanly.
	clean, err := NormalizeAndValidatePassSeason(s, false)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if clean.MaxLevel != 60 {
		t.Fatalf("expected maxLevel 60, got %d", clean.MaxLevel)
	}
	if clean.Offers.Ration.PriceCents != 2000000 || clean.Offers.Custom.PriceCents != 6000000 {
		t.Fatalf("unexpected default prices: ration=%d custom=%d", clean.Offers.Ration.PriceCents, clean.Offers.Custom.PriceCents)
	}
	if clean.Tasks == nil || len(clean.Tasks) != 0 {
		t.Fatalf("expected empty non-nil tasks slice while tasks are deferred, got %#v", clean.Tasks)
	}

	// Reject out-of-range rarity.
	bad := clean
	bad.Rewards = []PassRewardDef{{Level: 1, Track: "free", Kind: "CURRENCY", Currency: "CREDIT", AmountCents: 10000, Name: "信用点", Count: 100, Rarity: 7}}
	if _, err := NormalizeAndValidatePassSeason(bad, false); err == nil {
		t.Fatalf("expected rarity 7 to fail validation")
	}

	// Allow itemRef-captured ITEM_TEMPLATE rewards.
	captured := clean
	captured.Rewards = []PassRewardDef{{Level: 1, Track: "free", Kind: "ITEM_TEMPLATE", ItemRef: "amiya:supply_abc", Name: "捕获枪械", Count: 1, Rarity: 6}}
	if _, err := NormalizeAndValidatePassSeason(captured, false); err != nil {
		t.Fatalf("expected itemRef reward to pass validation: %v", err)
	}

	// Require schedule when publishing.
	if _, err := NormalizeAndValidatePassSeason(clean, true); err == nil {
		t.Fatalf("expected missing schedule to fail publish validation")
	}
}

func TestComputePassEconomySummary(t *testing.T) {
	s := NewDefaultPassSeason("s1_test", "测试季")
	s.Rewards = []PassRewardDef{
		{Level: 1, Track: "free", Kind: "ITEM_TEMPLATE", ItemID: "minecraft:diamond", Name: "钻石", Count: 10, Rarity: 5},
		{Level: 1, Track: "ration", Kind: "CURRENCY", Currency: "CREDIT", AmountCents: 250000, Name: "信用点", Count: 2500, Rarity: 5},
		{Level: 10, Track: "custom", Kind: "PERMISSION", PermissionNode: "deuterium.title.s1", Name: "限定称号", Count: 1, Rarity: 6},
		{Level: 20, Track: "custom", Kind: "PLAYER_XP", PlayerXP: 5000, Name: "玩家经验", Count: 5000, Rarity: 4},
	}
	s.LoopRewards = map[string]PassRewardDef{
		"free":   {Level: 0, Track: "free", Kind: "CURRENCY", Currency: "CREDIT", AmountCents: 10000, Name: "循环信用点", Count: 100, Rarity: 3},
		"ration": {Level: 0, Track: "ration", Kind: "CURRENCY", Currency: "CREDIT", AmountCents: 20000, Name: "循环信用点", Count: 200, Rarity: 4},
		"custom": {Level: 0, Track: "custom", Kind: "CURRENCY", Currency: "CREDIT", AmountCents: 30000, Name: "循环信用点", Count: 300, Rarity: 5},
	}
	summary := ComputePassEconomySummary(s)
	if summary.Tracks["free"].TotalItemUnits != 10 || summary.Tracks["free"].FiveStarCount != 1 {
		t.Fatalf("unexpected free track summary: %+v", summary.Tracks["free"])
	}
	if summary.Tracks["ration"].TotalCreditCents != 250000 {
		t.Fatalf("unexpected ration credit total: %+v", summary.Tracks["ration"])
	}
	if summary.Tracks["custom"].SixStarCount != 1 || summary.Tracks["custom"].PermissionCount != 1 || summary.Tracks["custom"].TotalPlayerXP != 5000 {
		t.Fatalf("unexpected custom track summary: %+v", summary.Tracks["custom"])
	}
	if summary.LoopTracks != 3 {
		t.Fatalf("expected 3 loop tracks, got %d", summary.LoopTracks)
	}
}
