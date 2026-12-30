//go:build integration

package store_test

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
	"testing"
)

func TestSupplyStackOverflowPerTenDraw(t *testing.T) {
	s, actor := supplyFixture(t)
	ctx := context.Background()
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := s.DB.Exec(query, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec("UPDATE item_versions SET metadata=JSON_SET(metadata,'$.maxQuantity',64)")
	d := supplyDefinition("LIMITED")
	for i := range d.Rewards {
		d.Rewards[i].GunID = ""
		d.Rewards[i].Quantity = 2
	}
	p := supplyPublish(t, s, actor, "stackmail", d)
	supplyFund(t, s, actor, 40)
	seen := map[string]bool{}
	for n, spaces := range []int{3, 0, 10, 3} {
		draw := store.SupplyDrawRequest{ClientRequestID: fmt.Sprintf("overflow_%d", n), PoolID: p.ID, Revision: p.PublishedRevision, Scheme: "80", Quantity: 10}
		raw, err := s.DrawSupply(ctx, supplyPlayer, "SupplyPlayer", draw)
		if err != nil {
			t.Fatal(err)
		}
		var order store.SupplyOrder
		if err = json.Unmarshal(raw, &order); err != nil {
			t.Fatal(err)
		}
		check := func() []store.SupplyMail {
			t.Helper()
			m, err := s.SupplyOrderMail(ctx, order.ID)
			if err != nil {
				t.Fatal(err)
			}
			return m
		}
		var pending int
		if err = s.DB.QueryRow("SELECT count(*) FROM supply_deliveries WHERE order_id=? AND state='PENDING'", order.ID).Scan(&pending); err != nil || pending != 10 {
			t.Fatal("not inventory-first", pending, err)
		}
		if _, err = s.ClaimSupplyDelivery(ctx, order.ID+"_01", "amiya", supplyPlayer, "test"); err == nil {
			t.Fatal("old node accepted stack")
		}
		if _, err = s.ClaimSupplyDeliveryForNode(ctx, order.ID+"_01", "amiya", supplyPlayer, "test", true); err != nil {
			t.Fatal(err)
		}
		exec("UPDATE supply_deliveries SET state=IF(ordinal<=?,'INVENTORY','MAIL_PENDING'), reward_json=JSON_SET(reward_json,'$.quantity',IF(ordinal=9,3,2)) WHERE order_id=? AND ordinal<>1", spaces, order.ID)
		if len(check()) != 0 {
			t.Fatal("mailed before final inventory outcome")
		}
		exec("UPDATE supply_deliveries SET state=IF(ordinal<=?,'INVENTORY','MAIL_PENDING') WHERE order_id=? AND ordinal=1", spaces, order.ID)
		m := check()
		if spaces == 10 {
			if len(m) != 0 {
				t.Fatal("mailed despite space")
			}
			continue
		}
		if len(m) != 1 || len(m[0].Items) != 10-spaces || seen[m[0].ID] {
			t.Fatal("incorrect overflow", len(m))
		}
		b := m[0]
		seen[b.ID] = true
		for idx, it := range b.Items {
			q := 2
			if it.Ordinal == 9 {
				q = 3
			}
			if it.Ordinal != idx+spaces+1 || it.Reward.Units() != q {
				t.Fatal(it)
			}
		}
		if n == 3 {
			exec("UPDATE supply_orders SET grouped_mail=1 WHERE id=?", order.ID)
			if len(check()) != 7 {
				t.Fatal("old receipt regrouped")
			}
			exec("UPDATE supply_orders SET grouped_mail=2 WHERE id=?", order.ID)
		}
		if check()[0].ID != b.ID {
			t.Fatal("unstable retry")
		}
		mail := fmt.Sprintf("%d", 300+n)
		receipt := map[string]string{"mailId": mail, "deliveryId": b.ID, "orderId": order.ID, "recipientUuid": supplyPlayer}
		for retry := 0; retry < 2; retry++ {
			if err = s.CompleteSupplyOrderMail(ctx, b, receipt); err != nil {
				t.Fatal(err)
			}
		}
		if len(check()) != 0 {
			t.Fatal("already committed")
		}
		origins, err := s.SupplyMailOrigins(ctx, "amiya", supplyPlayer, mail)
		if err != nil || len(origins.Items) != 10-spaces {
			t.Fatal(origins, err)
		}
	}
}
