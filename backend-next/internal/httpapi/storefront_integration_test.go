//go:build integration

package httpapi

import (
	"context"
	"fmt"
	"testing"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

func TestStorefrontRecommendations(t *testing.T) {
	f := newCatalogFixture(t)
	ctx := context.Background()
	base, content := catalogProductFixture(t, f)
	content["inventoryPolicy"] = "UNLIMITED"
	content["stock"] = 0
	products := []store.CatalogRecordV2{}
	for i := 0; i < 10; i++ {
		products = append(products, quoteReviewProductV2(t, f, content, base.StoreID, fmt.Sprintf("featured-%d", i)))
	}
	for index, state := range []string{"HELD", "SETTLED", "PAID", "REFUNDED", "UNKNOWN", "HELD"} {
		quantity := []int{3, 2, 1, 5, 5, 5}[index]
		product := products[index]
		key := fmt.Sprintf("order-%d", index)
		quote := quoteReviewAcceptedV2(t, f, key+"-quote", []store.CatalogRecordV2{product}, []int{quantity})
		order, err := f.s.PrepareOrderV2(ctx, f.buyer.ID, key, fmt.Sprint(quote["quoteId"]), 1, "OFFICIAL_STORE", true, map[string]store.CatalogNodePolicyV2{"amiya": {InventoryDomain: "survival", ClaimEnabled: true}})
		if err != nil {
			t.Fatal(err)
		}
		if _, err = f.s.DB.Exec("UPDATE commerce_resources_v2 SET funds_state=?, state='COMPLETED',created_at=UTC_TIMESTAMP()-INTERVAL ? DAY WHERE resource_id=?", state, index/5*40, order.ResourceID); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := f.s.DB.Exec("UPDATE catalog_records_v2 SET available_stock=0 WHERE resource_id=?", base.ID); err != nil {
		t.Fatal(err)
	}
	available, err := f.s.CatalogListV2(ctx, f.buyer.ID, store.CatalogFilterV2{Kind: "product", InStock: true, Limit: 100})
	if err != nil || len(available) != len(products) {
		t.Fatalf("available products: %d, error: %v", len(available), err)
	}
	for _, record := range available {
		if record.ID == base.ID {
			t.Fatal("sold-out product in the available catalogue")
		}
	}
	// Unlisting during a browse must not expose stale content, move an
	// earlier product onto a later page, or change the heat snapshot.
	first, cursor, err := f.s.StorefrontPage(ctx, "buyer", "", 1)
	if err != nil || len(first) != 1 || first[0].ID != products[0].ID || cursor == "" {
		t.Fatalf("first home page: %v %v", first, err)
	}
	restarted := &store.Store{DB: f.s.DB}
	if _, _, err := restarted.StorefrontPage(ctx, "buyer", cursor, 2); err == nil || err.Error() != "STOREFRONT_EXPIRED" {
		t.Fatalf("missing restart signal: %v", err)
	}
	if _, _, err := f.s.StorefrontPage(ctx, "other", cursor, 2); err == nil {
		t.Fatal("cross-account cursor accepted")
	}
	if _, err := f.s.DB.Exec("UPDATE catalog_records_v2 SET state='UNLISTED' WHERE resource_id=?", products[1].ID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.s.DB.Exec("UPDATE commerce_resources_v2 SET funds_state='REFUNDED' WHERE funds_state='PAID'"); err != nil {
		t.Fatal(err)
	}
	seenHome := map[string]bool{first[0].ID: true}
	for cursor != "" {
		current := cursor
		part, next, err := f.s.StorefrontPage(ctx, "buyer", current, 2)
		if err != nil || len(part) == 0 {
			t.Fatalf("home pagination: %v %v", part, err)
		}
		retry, retryCursor, err := f.s.StorefrontPage(ctx, "buyer", current, 2)
		if err != nil || next != retryCursor || len(part) != len(retry) {
			t.Fatal("unstable retry")
		}
		for i, p := range part {
			if p.ID != retry[i].ID || seenHome[p.ID] || p.ID == products[1].ID {
				t.Fatal("unexpected product", p.ID)
			}
			seenHome[p.ID] = true
			if len(seenHome) == 4 && p.ID != products[2].ID {
				t.Fatal("ranking changed between pages")
			}
			if p.ID == base.ID && len(seenHome) != 10 {
				t.Fatal("sold out product not last")
			}
		}
		cursor = next
	}
	if len(seenHome) != 10 {
		t.Fatalf("catalog coverage: %d", len(seenHome))
	}
	if _, err := f.s.DB.Exec("UPDATE catalog_records_v2 SET state='ACTIVE' WHERE resource_id=?", products[1].ID); err != nil {
		t.Fatal(err)
	}
	for attempt := 0; attempt < 4; attempt++ {
		rows, err := f.s.CatalogRecommendations(ctx)
		if err != nil || len(rows) != 6 {
			t.Fatalf("recommendations: %v %v", len(rows), err)
		}
		seen := map[string]bool{}
		for pos, row := range rows {
			if seen[row.ID] || row.ID == base.ID {
				t.Fatal("duplicate or sold out recommendation", row.ID)
			}
			if pos%2 == 0 && row.ID != products[pos/2].ID {
				t.Fatalf("incorrect popular product at %d", pos)
			}
			seen[row.ID] = true
		}
	}
}
