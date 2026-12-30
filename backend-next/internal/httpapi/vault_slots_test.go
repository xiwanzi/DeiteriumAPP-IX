package httpapi

import (
	"crypto/rand"
	"fmt"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
	"testing"
)

func TestVaultSlotCount(t *testing.T) {
	for _, n := range []int{0, 41, 54, 67, 68, 69, 94, 95, 96} {
		if validBackupSlotCount(n) != (n == 68 || n == 95) {
			t.Errorf("wrong preview length %d", n)
		}
	}
	var seed [16]byte
	if _, err := rand.Read(seed[:]); err != nil {
		t.Fatal(err)
	}
	seed[6], seed[8] = (seed[6]&0x0f)|0x40, (seed[8]&0x3f)|0x80
	id := fmt.Sprintf("%x-%x-%x-%x-%x", seed[:4], seed[4:6], seed[6:8], seed[8:10], seed[10:])
	for _, n := range []int{-1, 0, 68, 69, 95, 96} {
		receipt := store.BackupPlayerReceipt{Operation: id, Player: id, Stage: "FAILED", Skipped: n}
		if validBackupPlayerReceipt(receipt) != (n >= 0 && n <= 95) {
			t.Errorf("wrong skipped count %d", n)
		}
	}
}
