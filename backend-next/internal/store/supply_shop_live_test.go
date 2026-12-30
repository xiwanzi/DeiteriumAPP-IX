package store

import (
	"bytes"
	"encoding/json"
	"os"
	"testing"
)

func TestPublishedShopRoundTrip(t *testing.T) {
	p := os.Getenv("IX_SHOP_INPUT")
	if p == "" {
		t.Skip("no release fixture")
	}
	b, e := os.ReadFile(p)
	if e != nil {
		t.Fatal(e)
	}
	var cfg ShopConfig
	if e = json.Unmarshal(b, &cfg); e != nil {
		t.Fatal(e)
	}
	check := func(a ShopConfig) {
		_, raw, err := shopConfigChecksum(a)
		if err != nil || !bytes.Equal(raw, bytes.TrimSpace(b)) {
			for i, v := range raw {
				if i >= len(b) || v != b[i] {
					t.Fatalf("changed config at %d, old %.130s new %.130s", i, b[i:], raw[i:])
				}
			}
			t.Fatal(err)
		}
	}
	check(cfg)
	v, err := NormalizeAndValidateShopConfig(cfg)
	if err != nil {
		t.Fatal(err)
	}
	check(v)
	if len(v.Warzone.Offers) != 36 {
		t.Fatal("warzone missing")
	}
	v.Warzone.Offers[0].Quantity = 2
	if _, err = NormalizeAndValidateShopConfig(v); err == nil {
		t.Fatal("accepted invalid quantity")
	}
}
