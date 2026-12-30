//go:build integration

package store_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/testdb"
	"os"
	"sync"
	"testing"
)

func TestShopClaimCrossNodeTicket(t *testing.T) {
	s := testdb.New(t)
	ctx := context.Background()
	in := store.SupplyAdjustment{ClientRequestID: "pass_tkt_" + store.Digest([]byte("monthly fixture"))[:32],
		PlayerUUID: supplyPlayer, Currency: "LIMITED", Amount: 1, Action: "add", Reason: "月卡配给"}
	var group sync.WaitGroup
	for i := 0; i < 16; i++ {
		node := []string{"pass:arena", "pass:research"}[i%2]
		group.Add(1)
		go func() {
			defer group.Done()
			if _, err := s.ApplyShopTicket(ctx, node, in); err != nil {
				t.Errorf("retry rejected %T", err)
			}
		}()
	}
	group.Wait()
	var balance, count int
	if err := s.DB.QueryRowContext(ctx, "SELECT limited_tickets FROM supply_accounts WHERE player_uuid=?", supplyPlayer).Scan(&balance); err != nil || balance != 1 {
		t.Fatal("ticket balance differs")
	}
	if err := s.DB.QueryRowContext(ctx, "SELECT COUNT(*) FROM supply_ledger WHERE business_id=?", in.ClientRequestID).Scan(&count); err != nil || count != 1 {
		t.Fatal("expected one original ticket receipt")
	}
	in.Amount = 2
	if _, err := s.ApplyShopTicket(ctx, "pass:other", in); !errors.Is(err, store.ErrConflict) {
		t.Fatal("amount conflict accepted")
	}
	in.Amount = 1
	in.Currency = "STANDARD"
	if _, err := s.ApplyShopTicket(ctx, "pass:other", in); !errors.Is(err, store.ErrConflict) {
		t.Fatal("currency conflict accepted")
	}
	in.ClientRequestID = "pass_tkt_" + store.Digest([]byte("legacy"))[:32]
	if _, err := s.AdjustSupplyTickets(ctx, "pass:legacy_node", in, false); err != nil {
		t.Fatal("legacy seed")
	}
	if _, err := s.ApplyShopTicket(ctx, "pass:other", in); err != nil {
		t.Fatal("legacy replay")
	}
	in.ClientRequestID = "pass_tkt_" + store.Digest([]byte("first conflict"))[:32]
	for i := 0; i < 16; i++ {
		req := in
		req.Currency = []string{"LIMITED", "STANDARD"}[i%2]
		node := []string{"pass:arena", "pass:research"}[i%2]
		group.Add(1)
		go func() {
			defer group.Done()
			if _, err := s.ApplyShopTicket(ctx, node, req); err != nil && !errors.Is(err, store.ErrConflict) {
				t.Errorf("unexpected response %T", err)
			}
		}()
	}
	group.Wait()
	if err := s.DB.QueryRowContext(ctx, "SELECT COUNT(*) FROM supply_ledger WHERE player_uuid=?", supplyPlayer).Scan(&count); err != nil || count != 3 {
		t.Fatal("cross-currency duplicate")
	}
}
func TestShopIssuedMonthlyRevision(t *testing.T) {
	path := os.Getenv("D9_TEST_SHOP_REVISION")
	if path == "" {
		t.Skip("provide a copy of the issued revision")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var cfg store.ShopConfig
	if err = json.Unmarshal(data, &cfg); err != nil {
		t.Fatal(err)
	}
	b, err := json.Marshal(cfg)
	if err != nil || !bytes.Equal(data, b) {
		t.Fatal("published bundle differs from the Go response")
	}
	got, err := store.NormalizeAndValidateShopConfig(cfg)
	if err != nil {
		t.Fatal(err)
	}
	if got.Monthly.ClaimResetHour != 4 || got.Monthly.ClaimMode != "MANUAL" || got.Monthly.DailyResetHour != 7 {
		t.Fatal("reset contract")
	}
	got.Monthly.ClaimResetHour = 7
	if _, err = store.NormalizeAndValidateShopConfig(got); err == nil {
		t.Fatal("invalid claim time accepted")
	}
}
