package httpapi

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

func TestSupplyOnly120CatalogAndDelta(t *testing.T) {
	srv := &Server{}
	var pools []store.SupplyPool
	for _, v := range store.SampleSupplyPools(time.Now().UTC()) {
		d := v.Definition
		if d.Kind != "LIMITED" {
			continue
		}
		d.LimitedScheme = "120"
		d.Labels.Rail = d.Name
		d.FreezeRules()
		pools = append(pools, store.SupplyPool{ID: v.ID, PublishedRevision: 2, Enabled: true, Definition: d})
	}
	if len(pools) != 2 {
		t.Fatal("expected two limited fixtures")
	}
	for _, known := range []map[string]int64{nil, {pools[0].ID: 2}} {
		cat, _, _, err := srv.publicSupplyCatalogDelta(context.Background(), pools, known, supplyPresentationVersion)
		if err != nil {
			t.Fatal(err)
		}
		ids := cat["order"].([]string)
		if len(ids) != 2 {
			t.Fatal(ids)
		}
		for i, p := range pools {
			if ids[i] != p.ID+"_120" {
				t.Fatal(ids)
			}
			if known[p.ID] == 2 {
				continue
			}
			page := cat["pools"].(map[string]any)[ids[i]].(map[string]any)
			if page["label"] != p.Definition.Name || page["scope"] != "limited:120" || page["scheme"] != "120" {
				t.Fatal(page)
			}
		}
	}
}

func TestSupplyMultipleMaterialsKeepQuantity(t *testing.T) {
	d := store.SupplyDelivery{ID: "sd_abc_01", OrderID: "sd_abc"}
	d.Reward.Quantity = 3
	d.Reward.ItemRef = "deuterium:ore"
	payload, err := supplyMailPayload(store.SupplyMail{ID: d.ID, Items: []store.SupplyDelivery{d}})
	if err != nil {
		t.Fatal(err)
	}
	var snap struct{ Attachments []struct{ Quantity int } }
	if err = json.Unmarshal([]byte(payload["snapshotJson"].(string)), &snap); err != nil || len(snap.Attachments) != 1 || snap.Attachments[0].Quantity != 3 {
		t.Fatal(err, snap)
	}
}
