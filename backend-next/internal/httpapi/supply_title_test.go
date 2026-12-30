package httpapi

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/supply"
)

func TestSupplyTitleImage(t *testing.T) {
	d := store.SampleSupplyPools(time.Now().UTC())[0].Definition
	b, err := json.Marshal(d.Art)
	if err != nil || strings.Contains(string(b), "titleImage") {
		t.Fatalf("old pool changed: %s %v", b, err)
	}
	d.Art.TitleImage = "https://invalid.invalid/art.png"
	if d.Art.Validate(true) == nil {
		t.Fatal("accepted arbitrary URL")
	}
	d.Art.TitleImage = "art_title_01"
	if err := d.Art.Validate(true); err != nil {
		t.Fatal(err)
	}
	if ids := store.SupplyAssetIDs(d); len(ids) != 1 || ids[0] != "art_title_01" {
		t.Fatalf("unbound title art: %v", ids)
	}
	d.Art.TitleImage = "builtin-rail-standard"
	pools := []store.SupplyPool{{ID: "title", Enabled: true, PublishedRevision: 3, Definition: d}}
	for _, known := range []map[string]int64{nil, {"title": 2}} {
		catalog, art, _, err := (&Server{}).publicSupplyCatalogDelta(context.Background(), pools, known, supplyPresentationVersion)
		if err != nil {
			t.Fatal(err)
		}
		if art[d.Art.TitleImage] == nil {
			t.Fatal("missing title descriptor")
		}
		for _, scheme := range []string{"80", "120"} {
			page := catalog["pools"].(map[string]any)["title_"+scheme].(map[string]any)
			if page["art"].(supply.Artwork).TitleImage != d.Art.TitleImage || strings.Join(page["title"].([]string), "") != d.Title {
				t.Fatal("image or text lost")
			}
		}
	}
}

func TestSupplyUploadBudget(t *testing.T) {
	in := assetUploadInputV2{ClientRequestID: "sample", Purpose: "SUPPLY_ART", BusinessType: "SUPPLY",
		FileName: "art.webp", ContentType: "image/webp", ContentMD5: "AAAAAAAAAAAAAAAAAAAAAA==", SizeBytes: 160 * 1024}
	if !validateAssetInputV2(in) {
		t.Fatal("compressed WebP rejected")
	}
	in.SizeBytes++
	if validateAssetInputV2(in) {
		t.Fatal("over-budget upload accepted")
	}
}
