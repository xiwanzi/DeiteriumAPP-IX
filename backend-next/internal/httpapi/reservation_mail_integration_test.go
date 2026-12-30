//go:build integration

package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/bridge"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

// Exercise the real HTTP server's Core dispatcher and SQL receipts. The isolated
// peer implements the wire contract only, so no real mailbox or player is used.
type betaNode struct {
	l                              *reserveLab
	sent, lookups, imports, grants int
	lost                           bool
	replies                        map[string]string
	credits                        int
	items                          map[string]int
}

func (b *betaNode) connect() {
	api := b.l.api
	api.Core.Connect("amiya", b.command)
	api.Core.Connect("login", b.command)
	api.Core.SetStatus("amiya", []byte(`{"storageHealthy":true,"mailbox":{"available":true,"commerceReady":true,"clusterId":"deuterium-production","apiVersion":3,"creditRewards":true}}`))
}
func (b *betaNode) command(ctx context.Context, event string, frame any) error {
	api := b.l.api
	id := frame.(map[string]any)["operationId"].(string)
	op, err := api.Store.CoreOperation(ctx, id)
	if err != nil {
		return err
	}
	var in map[string]any
	if err = json.Unmarshal(op.Payload, &in); err != nil {
		return err
	}
	var data any
	switch op.Command {
	case "mailbox.create":
		b.sent++
		var snap struct {
			CreditAmount int `json:"creditAmount"`
			Attachments  []struct {
				ItemRef       string
				Quantity      int
				Revision      int
				PayloadSHA256 string
			}
		}
		if err = json.Unmarshal([]byte(in["snapshotJson"].(string)), &snap); err != nil {
			return err
		}
		b.credits += snap.CreditAmount
		if snap.CreditAmount == 0 && len(snap.Attachments) != 1 {
			return errors.New("lost physical attachment")
		}
		for _, it := range snap.Attachments {
			if it.Revision != 1 || len(it.PayloadSHA256) != 64 {
				return errors.New("template not pinned")
			}
			b.items[it.ItemRef] += it.Quantity
		}
		r := store.MailReceipt{
			DeliveryID: in["deliveryId"].(string), OrderID: in["orderId"].(string), RecipientUUID: in["recipientUuid"].(string),
			Source: "deuterium-commerce", SnapshotSHA256: in["snapshotSha256"].(string), Status: "CREATED", Revision: 1,
			AllowedServerIDs: []string{"amiya"}, InventoryDomain: "survival",
		}
		data = map[string]any{"code": "OK", "message": "", "value": r}
	case "operation.query":
		b.lookups++
		original, ok := b.replies[in["operationId"].(string)]
		if !ok {
			return errors.New("unknown original order")
		}
		data = map[string]any{"acquired": false, "state": "COMPLETED", "result": original}
	case supplyEditorImport:
		b.imports++
		var input supplyEditorSelection
		_ = json.Unmarshal(op.Payload, &input)
		ref := input.reference("d9:")
		version := store.ItemVersion{ItemRef: ref, Revision: 1, DisplayName: input.Name, ItemID: input.ItemID,
			CompatibleServerIDs: []string{"amiya", "odyssey"}, RequiredMods: []string{"deuterium_pve"}, MaxQuantity: 64, Codec: "bukkit-bytes-v1", InventoryDomain: "survival", PayloadSHA256: store.Digest([]byte(ref))}
		data = map[string]any{"item": version, "head": store.CoreCatalog{ItemRef: ref, LatestRevision: 1, CatalogVersion: 1}}
	case reservationGrant:
		b.grants++
		if (op.NodeID == "login") != (in["reward"] == "printstream_skin") {
			return errors.New("blueprint authority mismatch")
		}
		data = map[string]any{"orderId": in["orderId"], "playerUuid": in["playerUuid"], "reward": in["reward"], "status": "GRANTED"}
	default:
		return fmt.Errorf("unexpected command %s", op.Command)
	}
	raw, _ := json.Marshal(data)
	body, _ := json.Marshal(map[string]any{"operationId": id, "status": "COMPLETED", "data": data})
	b.replies[id] = string(body)
	if op.Command == "mailbox.create" && b.lost {
		b.lost = false
		return context.DeadlineExceeded
	}
	if err = api.acceptCoreReceiptV2(ctx, api.Config.Nodes[0], op, "COMPLETED", raw); err != nil {
		return err
	}
	if err = api.Store.CoreReply(ctx, op.NodeID, id, "COMPLETED", body); err != nil {
		return err
	}
	api.Core.Notify(id)
	return nil
}

func TestReservationSettlementMailAndCore(t *testing.T) {
	t.Parallel()
	l := newReserveLab(t, 4, 200)
	l.team()
	l.at(reserveStart.Add(24 * time.Hour))
	for i := range 4 {
		l.arrival(i, i, reserveStart.Add(time.Minute))
	}
	if err := l.s.EnsureReservationTitle(l.ctx); err != nil {
		t.Fatal(err)
	}
	l.plan()
	l.exec(`INSERT INTO liveops_pass_revisions(bundle_json,checksum,published_by,changelog,published_at)
 VALUES(?,?,'lab','qa',UTC_TIMESTAMP(6))`, `{"liveSeasons":[{"seasonId":"s1_qicheng","startsAt":1,"endsAt":4000000000000,"offers":{"ration":{"title":"源石配给"},"custom":{"title":"协议定制"}}}]}`, strings.Repeat("a", 64))
	l.exec("UPDATE reservation_rewards SET next_attempt=DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 1 HOUR) WHERE reward<>'credit' OR tier<>1")
	l.exec("UPDATE reservation_rewards SET next_attempt=DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 1 HOUR) WHERE user_id<>'lab_0'")
	r, err := l.s.LeaseReservationReward(l.ctx)
	if err != nil {
		t.Fatal(err)
	}
	if result := l.api.dispatchReservationReward(l.ctx, r); result.state != "RETRY" {
		t.Fatal("offline peer was not deferred")
	}
	b := &betaNode{l: l, lost: true, items: map[string]int{}, replies: map[string]string{}}
	b.connect()
	if result := l.api.dispatchReservationReward(l.ctx, r); result.state != "RETRY" || b.sent != 1 {
		t.Fatal("unknown delivery did not pause", result.state, result.detail)
	}
	l.api.Store = &store.Store{DB: l.s.DB}
	v := l.api.dispatchReservationReward(l.ctx, r)
	if v.state != "MAILED" || b.lookups != 1 || b.sent != 1 {
		t.Fatal("lost receipt was not queried once", v.state, v.detail, b.lookups, b.sent)
	}
	if replay := l.api.dispatchReservationReward(l.ctx, r); replay != v || b.sent != 1 {
		t.Fatal("mail duplicate")
	}
	if err = l.s.FinishReservationReward(l.ctx, r, v.state, v.detail, v.receipt); err != nil {
		t.Fatal(err)
	}
	receipt, err := l.s.MailReceipt(l.ctx, r.ID)
	if err != nil {
		t.Fatal(err)
	}
	receipt.Revision++
	receipt.Status = "CLAIMED"
	if err = l.s.RememberMailReceipt(l.ctx, "deuterium-production", receipt); err != nil {
		t.Fatal(err)
	}
	l.plan()
	l.integer(1, "SELECT COUNT(*) FROM reservation_rewards WHERE state='DONE' AND detail='CLAIMED'")
	receipt.SnapshotSHA256 = strings.Repeat("0", 64)
	if reservationMailProof(r, v.receipt, receipt).state != "REVIEW" {
		t.Fatal("receipt mismatch accepted")
	}
	l.exec("UPDATE reservation_rewards SET next_attempt=UTC_TIMESTAMP(6) WHERE state='PENDING'")
	for i := 0; i < 43; i++ {
		next, e := l.s.LeaseReservationReward(l.ctx)
		if e != nil {
			t.Fatal("lease", i, e)
		}
		done := l.api.dispatchReservationReward(l.ctx, next)
		if done.state != "DONE" && done.state != "MAILED" {
			t.Fatal("dispatch", next.Kind, done.state, done.detail)
		}
		again := l.api.dispatchReservationReward(l.ctx, next)
		if done != again {
			t.Fatal("replay result changed")
		}
		if e = l.s.FinishReservationReward(l.ctx, next, done.state, done.detail, done.receipt); e != nil {
			t.Fatal(e)
		}
	}
	if b.imports != 2 || b.sent != 20 || b.credits != 44000 || b.grants != 12 {
		t.Fatalf("imports=%d mails=%d credits=%d grants=%d", b.imports, b.sent, b.credits, b.grants)
	}
	rare := supplyEditorSelection{ItemID: "deuterium_pve:weapon_xp_card_rare", Name: "高级武器经验卡"}
	advanced := supplyEditorSelection{ItemID: "deuterium_pve:weapon_xp_card_advanced", Name: "中级武器经验卡"}
	if b.items[rare.reference("d9:")] != 40 || b.items[advanced.reference("d9:")] != 80 {
		t.Fatal("attachment quantity mismatch")
	}
	l.integer(20, "SELECT COUNT(*) FROM core_mail_receipts")
	l.integer(44, "SELECT COUNT(*) FROM reservation_rewards WHERE state IN ('DONE','MAILED')")
	l.integer(84, "SELECT SUM(limited_tickets) FROM supply_accounts")
	l.integer(0, "SELECT COUNT(*) FROM core_operations WHERE command_type LIKE 'wallet.%'")
}

func TestReservationSettlementUnattended(t *testing.T) {
	t.Parallel()
	l := newReserveLab(t, 2, 0)
	l.at(reserveStart.Add(time.Second))
	l.exec("UPDATE reservation_job SET paused=TRUE")
	for range 2 {
		c, cancel := context.WithCancel(context.Background())
		l.api.ctx = c
		l.api.reservationDone = make(chan struct{})
		go l.api.reservationClock()
		for i := 0; i < 200; i++ {
			var count int
			if err := l.s.DB.QueryRow("SELECT COUNT(*) FROM reservation_rewards").Scan(&count); err != nil {
				t.Fatal(err)
			}
			if count == 2 {
				break
			}
			time.Sleep(10 * time.Millisecond)
		}
		cancel()
		<-l.api.reservationDone
	}
	l.integer(1, "SELECT COUNT(*) FROM reservation_snapshot")
	l.integer(2, "SELECT COUNT(*) FROM reservation_rewards WHERE state='PENDING' AND attempts=0")
	l.integer(0, "SELECT COUNT(*) FROM core_operations")
	l.exec("UPDATE reservation_job SET paused=FALSE")
	l.plan()
	if _, err := l.s.LeaseReservationReward(l.ctx); err != nil {
		t.Fatal("resume", err)
	}
}

func TestReservationSettlementRejectInvalidEvidence(t *testing.T) {
	t.Parallel()
	l := newReserveLab(t, 1, 0)
	at := reserveStart.Add(time.Hour)
	l.at(at)
	p := store.ReservationArrival{PlayerUUID: l.users[0].ProfileUUID, SessionEpoch: reserveProfile(232), ArrivedAt: reserveStart.UnixMilli()}
	data, _ := json.Marshal(p)
	e := bridge.Envelope{EventID: "invalid", Payload: data, Type: "reservation.arrived"}
	if _, _, err := l.api.acceptReservationArrival(l.ctx, l.api.Config.Nodes[0], e); !errors.Is(err, bridge.ErrProtocol) {
		t.Fatal("unbound event accepted")
	}
	l.integer(0, "SELECT COUNT(*) FROM reservation_arrival")
	l.exec("UPDATE reservation_campaign SET rules_version='unknown'")
	if run, err := l.s.PlanReservationRewards(l.ctx); run || err != nil {
		t.Fatal("unknown rules not paused", err)
	}
	l.integer(1, "SELECT COUNT(*) FROM reservation_job WHERE status='RULE_CONFLICT'")
	l.integer(0, "SELECT COUNT(*) FROM reservation_rewards")
}
