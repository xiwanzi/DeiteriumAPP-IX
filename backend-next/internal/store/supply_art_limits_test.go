package store

import (
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/supply"
	"testing"
)

func TestSupplyImageLimitsOnLibrarySelection(t *testing.T) {
	a := supply.Artwork{Hero: "h", Rail: "r", TitleImage: "t"}
	for id, size := range map[string]int64{"h": 160 << 10, "r": 20 << 10, "t": 64 << 10} {
		if checkPoolArtSize(a, supply.Artwork{}, id, size) != nil || checkPoolArtSize(a, supply.Artwork{}, id, size+1) == nil {
			t.Fatalf("limit for %s", id)
		}
		if checkPoolArtSize(a, a, id, size+1) != nil {
			t.Fatal("unrelated edit to legacy data rejected")
		}
	}
}
