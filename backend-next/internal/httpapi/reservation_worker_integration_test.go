//go:build integration

package httpapi

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/bridge"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/config"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/testdb"
)

var reserveStart = time.Date(2026, 12, 31, 4, 0, 0, 0, time.UTC)

type reserveLab struct {
	t     *testing.T
	ctx   context.Context
	s     *store.Store
	api   *Server
	squad string
	users []store.User
}

func (l *reserveLab) exec(query string, params ...any) {
	l.t.Helper()
	if _, err := l.s.DB.ExecContext(l.ctx, query, params...); err != nil {
		l.t.Fatal(err)
	}
}
func (l *reserveLab) integer(want int, query string, params ...any) {
	l.t.Helper()
	var got int
	if err := l.s.DB.QueryRowContext(l.ctx, query, params...).Scan(&got); err != nil {
		l.t.Fatal(err)
	}
	if want != got {
		l.t.Fatalf("unexpected count %d, wanted %d", got, want)
	}
}

// Connection-local MariaDB clock on testdb.New's disposable, loopback-only schema.
func (l *reserveLab) at(when time.Time) { l.t.Helper(); l.exec("SET timestamp=?", when.Unix()) }
func reserveProfile(n int) string {
	return fmt.Sprintf("%08x-%04x-%04x-%04x-%012x", n+100, 10, 0x4040, 0x8844, n+200)
}
func newReserveLab(t *testing.T, n, boost int) *reserveLab {
	t.Helper()
	ctx := context.Background()
	s := testdb.New(t)
	s.DB.SetMaxOpenConns(1)
	s.DB.SetMaxIdleConns(1)
	if err := s.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	if err := s.Ready(ctx); err != nil {
		t.Fatal(err)
	}
	l := &reserveLab{t: t, ctx: ctx, s: s}
	l.api = &Server{Store: s, ctx: ctx, Core: bridge.NewRuntime(), Config: config.Config{Nodes: []config.Node{
		{ID: "amiya", InventoryDomain: "survival", ItemPrefix: "d9:", MailCluster: "deuterium-production", ClaimEnabled: true},
		{ID: "login"},
		{ID: "odyssey", InventoryDomain: "survival", ItemPrefix: "d9:", MailCluster: "deuterium-production", ClaimEnabled: true},
	}}}
	l.api.CommerceCore = &commerceCoreAdapter{server: l.api}
	l.at(reserveStart.Add(-time.Hour))
	l.exec("UPDATE reservation_campaign SET phase='open'")
	for i := 0; i < n; i++ {
		u := store.User{ID: fmt.Sprintf("lab_%d", i), GameID: fmt.Sprintf("Lab%d", i), ProfileUUID: reserveProfile(i), ServerUUID: reserveProfile(i)}
		l.users = append(l.users, u)
		l.exec(`INSERT INTO identities(id,player_ref,server_uuid,profile_uuid,game_id,qq,password_hash,status,created_at,updated_at,legacy_fingerprint) VALUES(?,?,?,?,?,?,'unused','active',UTC_TIMESTAMP(6),UTC_TIMESTAMP(6),'native')`, u.ID, "p_"+u.ID, u.ProfileUUID, u.ProfileUUID, u.GameID, fmt.Sprint(71000+i))
		if _, err := s.ApplyReservation(ctx, u.ID, "book", store.ReservationCommand{RequestID: store.ID("qa_")}); err != nil {
			t.Fatal(err)
		}
	}
	if boost > 0 {
		if err := s.Grant(ctx, l.users[0].ID, "platform.admin"); err != nil {
			t.Fatal(err)
		}
		for i := 0; i < boost; i += 10 {
			if _, err := s.ApplyReservation(ctx, l.users[0].ID, "boost10", store.ReservationCommand{RequestID: store.ID("qa_")}); err != nil {
				t.Fatal(err)
			}
		}
	}
	return l
}
func (l *reserveLab) team() {
	l.t.Helper()
	if _, err := l.s.ApplyReservation(l.ctx, l.users[0].ID, "create", store.ReservationCommand{RequestID: store.ID("qa_")}); err != nil {
		l.t.Fatal(err)
	}
	mine, err := l.s.MyReservation(l.ctx, l.users[0])
	if err != nil {
		l.t.Fatal(err)
	}
	l.squad = mine.SquadID
	for i := 1; i < 4; i++ {
		if _, err = l.s.ApplyReservation(l.ctx, l.users[i].ID, "accept", store.ReservationCommand{RequestID: store.ID("qa_"), Token: mine.ShareToken}); err != nil {
			l.t.Fatal(err)
		}
	}
}
func (l *reserveLab) plan() {
	l.t.Helper()
	l.exec("UPDATE reservation_job SET next_check=UTC_TIMESTAMP(6)")
	run, err := l.s.PlanReservationRewards(l.ctx)
	if err != nil || !run {
		l.t.Fatalf("settlement unavailable %v %v", run, err)
	}
}
func (l *reserveLab) arrival(user, epoch int, when time.Time) {
	l.t.Helper()
	v := store.ReservationArrival{PlayerUUID: l.users[user].ProfileUUID, SessionEpoch: reserveProfile(100 + epoch), ArrivedAt: when.UnixMilli()}
	body, _ := json.Marshal(v)
	e := bridge.Envelope{Type: "reservation.arrived", EventID: "arrival_" + store.Digest([]byte(v.SessionEpoch))[:32], Payload: body}
	if _, _, err := l.api.acceptReservationArrival(l.ctx, l.api.Config.Nodes[epoch%2], e); err != nil {
		l.t.Fatal(err)
	}
}
func (l *reserveLab) bind(idx int) {
	l.t.Helper()
	u := l.users[idx]
	v := store.GameVerification{ID: store.ID("v_"), PlayerUUID: u.ProfileUUID, GameID: u.GameID, UserID: u.ID, QQ: fmt.Sprint(71000 + idx), CodeHash: store.Digest([]byte("qa")), Purpose: "game_verify"}
	l.exec(`INSERT INTO game_verifications(verification_id,token_hash,code_hash,purpose,player_uuid,game_id,qq,user_id,node_id,state,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,'amiya','ACTIVE',DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 6 HOUR),UTC_TIMESTAMP(6))`, v.ID, store.Digest([]byte(v.ID)), v.CodeHash, v.Purpose, u.ProfileUUID, u.GameID, v.QQ, u.ID)
	if err := l.s.BindGameIdentity(l.ctx, u.ID, v); err != nil {
		l.t.Fatal(err)
	}
}

func TestReservationSettlementThresholds(t *testing.T) {
	for _, n := range []int{149, 150, 199, 200} {
		t.Run(fmt.Sprint(n), func(t *testing.T) {
			t.Parallel()
			actual, boost := n%10+10, n-(n%10+10)
			l := newReserveLab(t, actual, boost)
			if run, err := l.s.PlanReservationRewards(l.ctx); err != nil || run {
				t.Fatal("before opening", err)
			}
			l.integer(0, "SELECT COUNT(*) FROM reservation_rewards")
			l.integer(1, "SELECT COUNT(*) FROM reservation_job WHERE next_check=opens_at AND status='SCHEDULED' AND last_check IS NOT NULL")
			l.at(reserveStart)
			start := make(chan struct{})
			frozen := make(chan error, 5)
			for range 5 {
				go func() { <-start; frozen <- l.s.FreezeReservations(l.ctx) }()
			}
			close(start)
			_, err := l.s.ApplyReservation(l.ctx, l.users[0].ID, "cancel", store.ReservationCommand{RequestID: store.ID("qa_")})
			if !errors.Is(err, store.ErrReservationFrozen) {
				t.Fatal("cutoff cancellation escaped")
			}
			for range 5 {
				if e := <-frozen; e != nil {
					t.Fatal(e)
				}
			}
			l.plan()
			l.plan()
			l.integer(1, "SELECT COUNT(*) FROM reservation_snapshot WHERE actual_count=? AND official_count=?", actual, boost)
			l.integer(actual, "SELECT COUNT(*) FROM reservation_roster")
			l.integer(actual, "SELECT COUNT(DISTINCT user_id) FROM reservation_rewards")
			l.integer(actual*6000, "SELECT SUM(quantity) FROM reservation_rewards WHERE reward='credit'")
			tickets := 21
			if n == 149 {
				tickets = 11
			}
			l.integer(actual*tickets, "SELECT SUM(quantity) FROM reservation_rewards WHERE reward='limited'")
			l.integer(actual, "SELECT COUNT(*) FROM reservation_rewards WHERE reward='pioneer'")
			skin := 0
			if n >= 200 {
				skin = actual
			}
			l.integer(skin, "SELECT COUNT(*) FROM reservation_rewards WHERE reward='printstream_skin' AND state='PENDING'")
			l.exec("UPDATE identities SET status='disabled',game_id=CONCAT('New',game_id)")
			l.exec("UPDATE reservation_campaign SET rules_version='changed',rules_json='{}'")
			l.exec("DELETE FROM reservation_actions WHERE action='boost10'")
			pub, e := l.s.PublicReservations(l.ctx)
			if e != nil || pub.Count != n || pub.RulesVersion != "openbeta-v1" {
				t.Fatal("snapshot changed", e)
			}
			l.plan()
			report, e := l.s.ReservationReport(l.ctx, "", 1)
			if e != nil || report.Actual != actual || report.Official != boost || report.Settlement.Counts["MAPPING"] != 0 || len(report.Players[0].Rewards) < 5 {
				t.Fatal("reconciliation missing", e)
			}
			raw, _ := json.Marshal(report)
			if strings.Contains(string(raw), l.users[0].ProfileUUID) || strings.Contains(string(raw), l.users[0].ID) {
				t.Fatal("internal identity in admin response")
			}
		})
	}
}

func TestReservationSettlementSquadAndRestart(t *testing.T) {
	t.Parallel()
	l := newReserveLab(t, 5, 150)
	l.team()
	l.exec("UPDATE identities SET game_verified=FALSE,server_uuid=NULL WHERE id IN ('lab_2','lab_3')")
	l.at(reserveStart.Add(24 * time.Hour))
	l.plan()
	l.arrival(0, 0, reserveStart.Add(-time.Millisecond))
	l.integer(0, "SELECT COUNT(*) FROM reservation_arrival")
	l.arrival(0, 0, reserveStart)
	l.arrival(0, 0, reserveStart)
	l.arrival(0, 1, reserveStart.Add(time.Minute))
	l.arrival(4, 2, reserveStart)
	l.arrival(2, 3, reserveStart.Add(2*time.Hour))
	l.plan()
	l.integer(0, "SELECT COUNT(*) FROM reservation_rewards WHERE source='squad'")
	l.exec("UPDATE identities SET game_id='ChangedName' WHERE id='lab_0'")
	l.bind(2)
	l.plan()
	l.integer(2, "SELECT COUNT(*) FROM reservation_rewards WHERE source='squad' AND tier=2 AND quantity=5000 AND user_id IN ('lab_0','lab_2')")
	l.arrival(1, 4, reserveStart.Add(24*time.Hour))
	l.plan()
	l.integer(6, "SELECT COUNT(*) FROM reservation_rewards WHERE source='squad'")
	l.integer(3, "SELECT COUNT(*) FROM reservation_rewards WHERE reward='weapon_xp_card_rare' AND quantity=10")
	end := reserveStart.Add(30 * 24 * time.Hour)
	l.at(end.Add(-time.Second))
	l.bind(3)
	l.at(end.Add(2 * time.Hour))
	l.arrival(3, 5, end)
	l.plan()
	l.integer(0, "SELECT COUNT(*) FROM reservation_rewards WHERE tier=4")
	// Original outbox event arrived after the deadline. The event time is authoritative.
	l.arrival(3, 6, end.Add(-time.Millisecond))
	l.s = &store.Store{DB: l.s.DB}
	l.api.Store = l.s
	l.plan()
	l.plan()
	l.integer(4, "SELECT COUNT(*) FROM reservation_rewards WHERE reward='pass_ration' AND quantity=1")
	l.integer(4, "SELECT COUNT(*) FROM reservation_rewards WHERE reward='weapon_xp_card_advanced' AND quantity=20")
	l.integer(16, "SELECT COUNT(*) FROM reservation_rewards WHERE source='squad'")
	l.integer(0, "SELECT COUNT(*) FROM reservation_rewards WHERE source='squad' AND user_id='lab_4'")
	l.integer(5, "SELECT COUNT(*) FROM reservation_arrival")
	l.integer(0, "SELECT COUNT(*) FROM identity_permissions WHERE permission<>'platform.admin'")
	l.integer(0, "SELECT COUNT(*) FROM admission_entries")
	if err := l.s.EnsureReservationTitle(l.ctx); err != nil {
		t.Fatal(err)
	}
	if err := l.s.EnsureReservationTitle(l.ctx); err != nil {
		t.Fatal(err)
	}
	l.integer(1, "SELECT COUNT(*) FROM game_title_catalog WHERE status='PUBLISHED' AND internal_id='thz' AND display_name='拓荒者'")
	l.integer(0, "SELECT COUNT(*) FROM game_title_players")
}
func TestReservationSettlementTicketRecovery(t *testing.T) {
	t.Parallel()
	l := newReserveLab(t, 1, 150)
	l.at(reserveStart)
	l.plan()
	l.exec("UPDATE reservation_rewards SET next_attempt=DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 1 DAY) WHERE reward<>'limited'")
	for i := 0; i < 3; i++ {
		original, err := l.s.LeaseReservationReward(l.ctx)
		if err != nil {
			t.Fatal(err)
		}
		var wg sync.WaitGroup
		for range 5 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				if e := l.s.DeliverReservationTickets(l.ctx, original); e != nil {
					t.Error(e)
				}
			}()
		}
		wg.Wait()
		// Crash after the real supply transaction, before the result was recorded.
		l.s = &store.Store{DB: l.s.DB}
		l.exec("UPDATE reservation_rewards SET next_attempt=DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 1 HOUR) WHERE state='PENDING'")
		l.at(reserveStart.Add(time.Duration(i+1) * 2 * time.Minute))
		recovered, err := l.s.LeaseReservationReward(l.ctx)
		if err != nil || recovered.ID != original.ID || recovered.Attempts != 2 {
			t.Fatal("lease recovery failed", err)
		}
		if err = l.s.DeliverReservationTickets(l.ctx, recovered); err != nil {
			t.Fatal(err)
		}
		if err = l.s.FinishReservationReward(l.ctx, recovered, "DONE", "LIMITED", recovered.ID); err != nil {
			t.Fatal(err)
		}
		if !errors.Is(l.s.FinishReservationReward(l.ctx, original, "RETRY", "STALE", ""), store.ErrConflict) {
			t.Fatal("stale result overwrote receipt")
		}
		l.exec("UPDATE reservation_rewards SET next_attempt=UTC_TIMESTAMP(6) WHERE reward='limited' AND state='PENDING'")
	}
	l.integer(3, "SELECT COUNT(*) FROM supply_ledger")
	l.integer(21, "SELECT SUM(limited_tickets) FROM supply_accounts")
	l.integer(3, "SELECT COUNT(*) FROM reservation_rewards WHERE state='DONE' AND next_attempt IS NULL")
	if _, err := l.s.LeaseReservationReward(l.ctx); !errors.Is(err, sql.ErrNoRows) {
		t.Fatal("unexpected issue", err)
	}
}

func TestReservationSettlementConflictAndGuard(t *testing.T) {
	t.Parallel()
	l := newReserveLab(t, 2, 0)
	l.exec("UPDATE reservation_campaign SET cutoff=DATE_SUB(cutoff,INTERVAL 1 HOUR)")
	l.at(reserveStart.Add(-30 * time.Minute))
	if run, err := l.s.PlanReservationRewards(l.ctx); err != nil || run {
		t.Fatal("time mismatch paid", err)
	}
	l.integer(1, "SELECT COUNT(*) FROM reservation_job WHERE status='TIME_CONFLICT'")
	l.integer(0, "SELECT COUNT(*) FROM reservation_rewards")
	l.integer(2, "SELECT COUNT(*) FROM reservation_roster")
	l.at(reserveStart.Add(time.Minute))
	l.arrival(0, 7, reserveStart)
	l.integer(1, "SELECT COUNT(*) FROM reservation_arrival")
	if _, _, err := l.api.acceptReservationArrival(l.ctx, config.Node{ID: "test"}, bridge.Envelope{}); !errors.Is(err, bridge.ErrProtocol) {
		t.Fatal("unknown node accepted")
	}
}

func TestReservationSettlementLateBinding(t *testing.T) {
	t.Parallel()
	l := newReserveLab(t, 4, 0)
	l.team()
	l.exec("UPDATE identities SET game_verified=FALSE,server_uuid=NULL WHERE id='lab_0'")
	l.at(reserveStart.Add(31 * 24 * time.Hour))
	// The service was down at cutoff. This verification must not be backdated.
	l.bind(0)
	l.arrival(0, 2, reserveStart.Add(time.Second))
	l.arrival(1, 3, reserveStart.Add(time.Second))
	l.plan()
	l.integer(1, "SELECT COUNT(*) FROM reservation_cutoff_guard WHERE user_id='lab_0' AND valid=TRUE AND verified=FALSE")
	l.integer(0, "SELECT COUNT(*) FROM reservation_rewards WHERE source='squad'")
	l.integer(4, "SELECT COUNT(*) FROM reservation_rewards WHERE source='milestone'")
}

func TestReservationPreserveLaunchCatalog(t *testing.T) {
	t.Parallel()
	l := newReserveLab(t, 1, 150)
	_, err := l.s.DB.ExecContext(l.ctx, `INSERT INTO game_title_catalog(id,internal_id,display_name,weight,status,publish_sequence,version,description,is_public) VALUES('launch_fixture','thz','#ffffff拓#fafdff荒#f5faff者',0,'DRAFT',0,1,'公测预约活动获取',1)`)
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 3; i++ {
		if err := l.s.EnsureReservationTitle(l.ctx); err != nil {
			t.Fatal(err)
		}
	}
	l.integer(1, "SELECT COUNT(*) FROM game_title_catalog WHERE id='launch_fixture' AND internal_id='thz' AND display_name='#ffffff拓#fafdff荒#f5faff者' AND status='PUBLISHED' AND version=2 AND publish_sequence>0")
	if !l.s.ReservationPioneerReady(l.ctx) {
		t.Fatal("published title not available")
	}
	if _, err := l.s.DB.ExecContext(l.ctx, "UPDATE game_title_catalog SET display_name='另一头衔' WHERE internal_id='thz'"); err != nil {
		t.Fatal(err)
	}
	if l.s.ReservationPioneerReady(l.ctx) {
		t.Fatal("renamed title was accepted")
	}
	result := l.api.reservationEntitlement(l.ctx, store.ReservationReward{Kind: "pioneer"})
	if result.detail != "TITLE_CATALOG" {
		t.Fatal("renamed title must stay pending")
	}
	l.integer(0, "SELECT COUNT(*) FROM game_title_players")
	l.integer(0, "SELECT COUNT(*) FROM reservation_rewards")
	_, err = l.s.DB.ExecContext(l.ctx, "UPDATE game_title_catalog SET status='DISABLED' WHERE internal_id='thz'")
	if err != nil {
		t.Fatal(err)
	}
	if err = l.s.EnsureReservationTitle(l.ctx); err == nil {
		t.Fatal("must not re-enable a withdrawn title")
	}
}
