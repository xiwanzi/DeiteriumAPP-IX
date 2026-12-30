//go:build integration

package store_test

import (
	"context"
	"encoding/json"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/supply"
	"testing"
)

func TestSupply120QuotaAtomicAndStackMail(t *testing.T) {
	s, actor := supplyFixture(t)
	ctx := context.Background()
	d := supplyDefinition("LIMITED")
	d.LimitedScheme = "120"
	d.Rewards[1] = supply.Reward{Key: "quota10", Name: "武库配额", QuotaAmount: 10, Weight: 100, Stars: 4}
	p := supplyPublish(t, s, actor, "quota120", d)
	supplyFund(t, s, actor, 30)
	draw := store.SupplyDrawRequest{ClientRequestID: "only120check", PoolID: p.ID, Revision: p.PublishedRevision, Scheme: "80", Quantity: 10, AwaitReveal: true}
	if _, err := s.DrawSupply(ctx, supplyPlayer, "SupplyPlayer", draw); err == nil {
		t.Fatal("80 accepted")
	}
	draw.Scheme = "120"
	draw.ClientRequestID = "test_atomic"
	if _, err := s.DB.Exec("CREATE TRIGGER reject_credit BEFORE INSERT ON liveops_quota_ledger FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='mock failure'"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.DrawSupply(ctx, supplyPlayer, "SupplyPlayer", draw); err == nil {
		t.Fatal("quota failure must roll back draw")
	}
	if _, err := s.DB.Exec("DROP TRIGGER reject_credit"); err != nil {
		t.Fatal(err)
	}
	var count int
	check := func(query string, expected int) {
		t.Helper()
		if err := s.DB.QueryRow(query).Scan(&count); err != nil || count != expected {
			t.Fatalf("%s: %d != %d (%v)", query, count, expected, err)
		}
	}
	check("SELECT COUNT(*) FROM supply_orders", 0)
	check("SELECT COUNT(*) FROM supply_pity", 0)
	check("SELECT COUNT(*) FROM supply_ledger WHERE business_type='DRAW'", 0)
	check("SELECT COUNT(*) FROM liveops_quota_accounts", 0)
	var order store.SupplyOrder
	for i := 0; i < 2; i++ {
		raw, err := s.DrawSupply(ctx, supplyPlayer, "SupplyPlayer", draw)
		if err != nil {
			t.Fatal(err)
		}
		if err = json.Unmarshal(raw, &order); err != nil {
			t.Fatal(err)
		}
	}
	n := 0
	for _, roll := range order.Rolls {
		if roll.Reward.QuotaAmount == 10 {
			n++
		}
	}
	if n == 0 {
		t.Fatal("missing test quota")
	}
	check("SELECT COUNT(*) FROM supply_orders", 1)
	check("SELECT COUNT(*) FROM supply_ledger WHERE business_type='DRAW'", 1)
	check("SELECT COUNT(*) FROM liveops_quota_ledger WHERE source='SUPPLY' AND asset_key='weapon_chip_credit'", n)
	check("SELECT balance FROM liveops_quota_accounts WHERE asset_key='weapon_chip_credit'", 10*n)
	check("SELECT COUNT(*) FROM supply_deliveries WHERE state='QUOTA' AND reveal_until IS NULL AND receipt_json IS NOT NULL", n)
	check("SELECT COUNT(*) FROM supply_pity WHERE scope='limited:120'", 1)
	if _, err := s.DB.Exec("UPDATE item_versions SET metadata=JSON_SET(metadata,'$.maxQuantity',64)"); err != nil {
		t.Fatal(err)
	}
	d = supplyDefinition("LIMITED")
	d.LimitedScheme = "120"
	d.Rewards[1].Stars = 3
	d.Rewards[1].Quantity = 3
	d.Rewards[1].GunID = ""
	d.DeliveryMode = "MAIL"
	p = supplyPublish(t, s, actor, "stack120", d)
	draw.PoolID = p.ID
	draw.Revision = p.PublishedRevision
	draw.ClientRequestID = "second120test"
	draw.AwaitReveal = false
	raw, err := s.DrawSupply(ctx, supplyPlayer, "SupplyPlayer", draw)
	if err != nil {
		t.Fatal(err)
	}
	if err = json.Unmarshal(raw, &order); err != nil {
		t.Fatal(err)
	}
	mails, err := s.SupplyOrderMail(ctx, order.ID)
	if err != nil {
		t.Fatal(err)
	}
	total, stacks := 0, 0
	for _, m := range mails {
		for _, i := range m.Items {
			total++
			if i.Reward.Stars == 3 {
				stacks++
				if i.Reward.Units() != 3 || len(m.Items) != 10 || m.ID == i.ID {
					t.Fatal("stack mail mismatch")
				}
			}
		}
	}
	if len(mails) != 1 || total != 10 || stacks == 0 {
		t.Fatalf("mail total %d stacks %d", total, stacks)
	}
	check("SELECT COUNT(*) FROM supply_pity", 1)
}
