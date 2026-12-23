//go:build integration

package httpapi

import (
	"context"
	"encoding/json"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
	"testing"
)

func TestSupplyOriginsAreAuthenticatedOrderedAndNeverGuessedFromTheFirstOrdinal(t *testing.T) {
	f := newSupplyHTTPFixture(t, "")
	ctx := context.Background()
	path := "/bridge/v1/supply/deliveries/mail-origins"
	player := f.player.ServerUUID
	query := map[string]string{"playerUuid": player, "sessionEpoch": "stale", "mailId": "31"}
	f.request(t, path, f.nodeToken, query, 401)
	query["sessionEpoch"] = "supply-session"
	f.request(t, path, f.playerToken, query, 401)
	lookup := func() store.MailOrigins {
		out := f.request(t, path, f.nodeToken, query, 200)
		var info store.MailOrigins
		if err := json.Unmarshal(mustJSON(out["data"]), &info); err != nil {
			t.Fatal(err)
		}
		return info
	}
	if lookup().Status != "ORDINARY" {
		t.Fatal("ordinary mail")
	}
	pool := f.pool(t, "overflow", "LIMITED", "printstream")
	_, err := f.store.AdjustSupplyTickets(ctx, f.admin.ID, store.SupplyAdjustment{ClientRequestID: "fund", PlayerUUID: player, Currency: "LIMITED", Action: "add", Amount: 10, Reason: "isolated"}, true)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := f.store.DrawSupply(ctx, player, f.player.GameID, store.SupplyDrawRequest{ClientRequestID: "ten", PoolID: pool.ID, Revision: pool.PublishedRevision, Scheme: "80", Quantity: 10})
	if err != nil {
		t.Fatal(err)
	}
	var order store.SupplyOrder
	if err = json.Unmarshal(raw, &order); err != nil {
		t.Fatal(err)
	}
	if _, err = f.store.DB.Exec("UPDATE supply_deliveries SET state=IF(ordinal IN (2,5,9),'MAIL_PENDING','INVENTORY'), inventory_epoch=IF(ordinal=9,'','loaded') WHERE order_id=?", order.ID); err != nil {
		t.Fatal(err)
	}
	if lookup().Status != "PENDING" {
		t.Fatal("receipt in flight mistaken for ordinary mail")
	}
	batches, err := f.store.SupplyOrderMail(ctx, order.ID)
	if err != nil || len(batches) != 1 {
		t.Fatal(err)
	}
	batch := batches[0]
	receipt := map[string]string{"mailId": "31", "recipientUuid": player, "orderId": order.ID, "deliveryId": batch.ID}
	if err = f.store.CompleteSupplyOrderMail(ctx, batch, receipt); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		info := lookup()
		if info.Status != "SUPPLY" || len(info.Items) != 3 {
			t.Fatal(info)
		}
		for i, suffix := range []string{"_02", "_05", "_09"} {
			if info.Items[i].DeliveryID != order.ID+suffix || info.Items[i].Prepared != (i < 2) {
				t.Fatal(info)
			}
		}
	}
	if _, err = f.store.SupplyMailOrigins(ctx, "other", player, "31"); err == nil {
		t.Fatal("wrong node")
	}
	if _, err = f.store.DB.Exec("UPDATE supply_deliveries SET mail_operation='different' WHERE order_id=? AND ordinal=5", order.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = f.store.SupplyMailOrigins(ctx, "amiya", player, "31"); err == nil {
		t.Fatal("conflicting receipt")
	}
	if _, err = f.store.DB.Exec("UPDATE supply_deliveries SET receipt_json=NULL WHERE order_id=? AND ordinal=5", order.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = f.store.SupplyMailOrigins(ctx, "amiya", player, "44"); err == nil {
		t.Fatal("an incomplete receipt cannot prove ordinary mail")
	}
}
