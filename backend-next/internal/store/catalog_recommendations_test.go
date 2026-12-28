package store

import (
	"slices"
	"testing"
)

func TestHomeDiscovery(t *testing.T) {
	for _, n := range []int{0, 1, 2, 3, 6, 9, 40, 3085} {
		for _, sales := range []int{0, 1, 5, n} {
			var snap storefrontSnapshot
			for i := 0; i < n; i++ {
				snap.items = append(snap.items, storefrontItem{seq: int64(i + 1), units: int64(max(0, sales-i))})
			}
			snap.items = append(snap.items, storefrontItem{seq: 0, units: 999, soldOut: true})
			ids, available := snap.order(7)
			replay, _ := snap.order(7)
			if available != n || len(ids) != n+1 || ids[n] != 0 || !slices.Equal(ids, replay) {
				t.Fatalf("invalid replay for n=%d sales=%d", n, sales)
			}
			for i := 0; i < min(sales, (n+1)/2); i++ {
				if ids[2*i] != int64(i+1) {
					t.Fatalf("hot item %d misplaced: %v", i, ids)
				}
			}
			slices.Sort(ids)
			for i, id := range ids {
				if int64(i) != id {
					t.Fatal("missing or duplicate product")
				}
			}
		}
	}
}

func TestHomeRandomizesTiesAndColdStart(t *testing.T) {
	for _, units := range []int64{0, 8} {
		var snap storefrontSnapshot
		for i := 0; i < 200; i++ {
			snap.items = append(snap.items, storefrontItem{seq: int64(i), units: units})
		}
		a, _ := snap.order(1)
		b, _ := snap.order(2)
		if slices.Equal(a[:6], b[:6]) || slices.Equal(a[6:40], b[6:40]) {
			t.Fatal("fixed storefront")
		}
	}
}
