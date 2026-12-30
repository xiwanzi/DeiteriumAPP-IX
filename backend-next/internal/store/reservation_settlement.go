package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"
)

var betaOpens = time.Date(2026, 12, 31, 4, 0, 0, 0, time.UTC)

type ReservationReward struct {
	ID         string     `json:"orderId"`
	UserID     string     `json:"-"`
	PlayerUUID string     `json:"-"`
	Source     string     `json:"source"`
	Tier       int        `json:"tier"`
	Kind       string     `json:"item"`
	Quantity   int        `json:"quantity"`
	Attempts   int        `json:"attempts"`
	State      string     `json:"state"`
	Detail     string     `json:"detail"`
	Receipt    string     `json:"receipt"`
	Next       *time.Time `json:"retryAt,omitempty"`
}

func reservationKey(user string, a reservationAward) string {
	return "rs_" + Digest([]byte(fmt.Sprintf("%s|%s|%s|%d|%s", BetaCampaign, user, a.source, a.tier, a.kind)))[:32]
}

func (r ReservationReward) valid() bool {
	for _, a := range betaAwards {
		if a.source == r.Source && a.tier == r.Tier && a.kind == r.Kind && r.Quantity == a.quantity && reservationKey(r.UserID, a) == r.ID {
			return true
		}
	}
	return false
}

// Catalog edits use the same lock and counter as ChangeGameTitle. A disabled
// title or a conflicting internal ID is never silently republished.
func (s *Store) EnsureReservationTitle(ctx context.Context) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var rev int64
	if err = tx.QueryRowContext(ctx, "SELECT revision FROM game_title_revision WHERE id=1 FOR UPDATE").Scan(&rev); err != nil {
		return err
	}
	// Publish only the untouched, purpose-specific opening title. Its internal ID is immutable.
	var draftID string
	draftErr := tx.QueryRowContext(ctx, `SELECT id FROM game_title_catalog
       WHERE internal_id='thz' AND BINARY display_name=BINARY '#ffffff拓#fafdff荒#f5faff者'
         AND BINARY description=BINARY '公测预约活动获取' AND status='DRAFT'
         AND weight=0 AND version=1 AND is_public=1 AND publish_sequence=0 FOR UPDATE`).Scan(&draftID)
	if draftErr == nil {
		var others int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM game_title_catalog
             WHERE id<>? AND (internal_id='pioneer' OR display_name LIKE '%拓%荒%者%')`, draftID).Scan(&others); err != nil {
			return err
		}
		if others != 0 {
			return ErrConflict
		}
		if _, err = tx.ExecContext(ctx, `UPDATE game_title_catalog SET status='PUBLISHED', publish_sequence=?,version=version+1 WHERE id=?`, rev+1, draftID); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, "UPDATE game_title_revision SET revision=revision+1 WHERE id=1"); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO audit_events_next(actor_id,action,resource_id,created_at) VALUES('reservation','title.published',?,UTC_TIMESTAMP(6))", draftID); err != nil {
			return err
		}
		return tx.Commit()
	}
	if !errors.Is(draftErr, sql.ErrNoRows) {
		return draftErr
	}
	rows, err := tx.QueryContext(ctx, `SELECT internal_id,display_name,status FROM game_title_catalog WHERE internal_id='thz' OR id='title_pioneer' OR display_name LIKE '%拓%荒%者%'`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id, name, status string
		if err = rows.Scan(&id, &name, &status); err != nil {
			return err
		}
		if id == "thz" && titleColor.ReplaceAllString(name, "") == "拓荒者" && status == "PUBLISHED" {
			return nil
		}
		if id == "thz" || titleColor.ReplaceAllString(name, "") == "拓荒者" {
			return ErrConflict
		}
	}
	if err = rows.Err(); err != nil {
		return err
	}
	rows.Close()
	if _, err = tx.ExecContext(ctx, `INSERT INTO game_title_catalog (`+titleColumns+`)
 VALUES('title_pioneer','thz','拓荒者',0,'PUBLISHED',?,1,'公测预约里程碑永久头衔。',TRUE)`, rev+1); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "UPDATE game_title_revision SET revision=revision+1 WHERE id=1"); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO audit_events_next(actor_id,action,resource_id,created_at) VALUES('reservation','title.published','title_pioneer',UTC_TIMESTAMP(6))"); err != nil {
		return err
	}
	return tx.Commit()
}

type reservationMemberAtOpen struct {
	user, profile, team string
	arrived             bool
}

func planReservationRewards(ctx context.Context, tx *sql.Tx, unlocked []int) error {
	rows, err := tx.QueryContext(ctx, `SELECT r.user_id,r.profile_uuid,COALESCE(r.squad_id,''),
 (a.sequence_id IS NOT NULL AND (r.verified OR v.verified_at IS NOT NULL))
 FROM reservation_roster r JOIN reservation_job j ON j.campaign=r.campaign
 LEFT JOIN reservation_arrival a ON a.campaign=r.campaign AND a.profile_uuid=r.profile_uuid
 AND a.arrived_at>=j.opens_at AND a.arrived_at<j.closes_at
 LEFT JOIN reservation_verification v ON v.campaign=r.campaign AND v.user_id=r.user_id AND v.profile_uuid=r.profile_uuid AND v.verified_at<j.closes_at
 WHERE r.campaign=? ORDER BY r.user_id`, BetaCampaign)
	if err != nil {
		return err
	}
	defer rows.Close()
	var members []reservationMemberAtOpen
	counts := map[string]int{}
	for rows.Next() {
		var p reservationMemberAtOpen
		if err = rows.Scan(&p.user, &p.profile, &p.team, &p.arrived); err != nil {
			return err
		}
		members = append(members, p)
		if p.team != "" && p.arrived {
			counts[p.team]++
		}
	}
	if err = rows.Err(); err != nil {
		return err
	}
	rows.Close()
	rows, err = tx.QueryContext(ctx, "SELECT business_id FROM reservation_rewards WHERE campaign=?", BetaCampaign)
	if err != nil {
		return err
	}
	defer rows.Close()
	existing := map[string]bool{}
	for rows.Next() {
		var key string
		if err = rows.Scan(&key); err != nil {
			return err
		}
		existing[key] = true
	}
	if err = rows.Err(); err != nil {
		return err
	}
	rows.Close()
	for _, p := range members {
		for _, a := range betaAwards {
			if a.source == "squad" && (!p.arrived || p.team == "" || counts[p.team] < a.tier) {
				continue
			}
			if a.source == "milestone" && !slices.Contains(unlocked, a.tier) {
				continue
			}
			key := reservationKey(p.user, a)
			if existing[key] {
				continue
			}
			_, err = tx.ExecContext(ctx, `INSERT INTO reservation_rewards(business_id,campaign,user_id,profile_uuid,source,tier,reward,quantity,state,detail,next_attempt,created_at,updated_at)
   VALUES(?,?,?,?,?,?,?,?,'PENDING','',UTC_TIMESTAMP(6),UTC_TIMESTAMP(6),UTC_TIMESTAMP(6))`, key, BetaCampaign, p.user, p.profile, a.source, a.tier, a.kind, a.quantity)
			if err != nil {
				return err
			}
		}
	}
	return nil
}

// A single locked job is the serialization point for restart recovery and
// catch-up. It can run after the window: only evidence times determine eligibility.
func (s *Store) PlanReservationRewards(ctx context.Context) (bool, error) {
	if err := s.FreezeReservations(ctx); err != nil {
		return false, err
	}
	tx, err := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	var now, opens, closes, next, cutoff time.Time
	var paused bool
	var status string
	if err = tx.QueryRowContext(ctx, `SELECT UTC_TIMESTAMP(6),j.opens_at,j.closes_at,j.next_check,j.paused,j.status,c.cutoff
 FROM reservation_job j JOIN reservation_campaign c ON j.campaign=c.id WHERE j.campaign=? FOR UPDATE`, BetaCampaign).Scan(&now, &opens, &closes, &next, &paused, &status, &cutoff); err != nil {
		return false, err
	}
	save := func(state string, at time.Time) (bool, error) {
		if _, e := tx.ExecContext(ctx, "UPDATE reservation_job SET last_check=?,next_check=?,status=? WHERE campaign=?", now, at, state, BetaCampaign); e != nil {
			return false, e
		}
		return (state == "RUNNING" || state == "CATCH_UP") && !paused, tx.Commit()
	}
	if !opens.Equal(betaOpens) || !cutoff.Equal(opens) || !closes.Equal(opens.Add(30*24*time.Hour)) {
		return save("TIME_CONFLICT", now.Add(time.Minute))
	}
	if now.Before(opens) {
		return save("SCHEDULED", opens)
	}
	if now.Before(next) && (status == "RUNNING" || status == "CATCH_UP") {
		return !paused, nil
	}
	var version, digest string
	var raw, tiers []byte
	var locked time.Time
	var count int
	if err = tx.QueryRowContext(ctx, `SELECT cutoff,rules_version,rules_json,rules_hash,actual_count+official_count,unlocked_json FROM reservation_snapshot WHERE campaign=?`, BetaCampaign).Scan(&locked, &version, &raw, &digest, &count, &tiers); err != nil {
		return false, err
	}
	var snapshotTiers []int
	unlocked, known := reservationRuleCheck(version, raw, count)
	if !locked.Equal(opens) || digest != Digest(raw) || !known || json.Unmarshal(tiers, &snapshotTiers) != nil || !slices.Equal(unlocked, snapshotTiers) {
		return save("RULE_CONFLICT", now.Add(time.Minute))
	}
	if err = planReservationRewards(ctx, tx, unlocked); err != nil {
		return false, err
	}
	// A durable mailbox event may arrive after creation or while a lease was lost.
	_, err = tx.ExecContext(ctx, `UPDATE reservation_rewards r JOIN core_mail_receipts m ON m.delivery_id=r.business_id AND m.order_id=r.business_id AND m.recipient_uuid=r.profile_uuid AND m.snapshot_sha256=r.receipt
 SET r.state=IF(m.status='CLAIMED','DONE','REVIEW'),r.detail=m.status,r.updated_at=UTC_TIMESTAMP(6)
 WHERE r.campaign=? AND r.state='MAILED' AND m.status IN ('CLAIMED','REVOKED','UNCERTAIN','UNKNOWN','FAILED')`, BetaCampaign)
	if err != nil {
		return false, err
	}
	if !now.Before(closes) {
		return save("CATCH_UP", now.Add(15*time.Minute))
	}
	return save("RUNNING", now.Add(30*time.Second))
}

const reservationRewardColumns = "r.business_id,r.user_id,r.profile_uuid,r.source,r.tier,r.reward,r.quantity,r.attempts,r.state,r.detail,r.receipt,r.next_attempt"

func scanReservationReward(row interface{ Scan(...any) error }) (r ReservationReward, err error) {
	err = row.Scan(&r.ID, &r.UserID, &r.PlayerUUID, &r.Source, &r.Tier, &r.Kind, &r.Quantity, &r.Attempts, &r.State, &r.Detail, &r.Receipt, &r.Next)
	return
}

// The durable attempt counter fences late callbacks. No network operation holds a DB lock.
func (s *Store) LeaseReservationReward(ctx context.Context) (ReservationReward, error) {
	var empty ReservationReward
	tx, err := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return empty, err
	}
	defer tx.Rollback()
	r, err := scanReservationReward(tx.QueryRowContext(ctx, `SELECT `+reservationRewardColumns+`
 FROM reservation_rewards r JOIN reservation_job j ON j.campaign=r.campaign
 WHERE r.campaign=? AND j.paused=FALSE AND j.status IN ('RUNNING','CATCH_UP') AND j.opens_at=? AND j.opens_at<=UTC_TIMESTAMP(6)
 AND r.next_attempt<=UTC_TIMESTAMP(6) AND r.state IN ('PENDING','LEASED','RETRY')
 ORDER BY r.next_attempt,r.business_id LIMIT 1 FOR UPDATE`, BetaCampaign, betaOpens))
	if err != nil {
		return empty, err
	}
	var ok bool
	if err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM reservation_roster p JOIN identities i ON i.id=p.user_id
 WHERE p.campaign=? AND p.user_id=? AND p.profile_uuid=? AND `+eligibleReservation+`)`, BetaCampaign, r.UserID, r.PlayerUUID).Scan(&ok); err != nil {
		return empty, err
	}
	if !ok || !r.valid() {
		reason := "IDENTITY_CHANGED"
		if !r.valid() {
			reason = "ORDER_MISMATCH"
		}
		_, err = tx.ExecContext(ctx, "UPDATE reservation_rewards SET state='REVIEW',detail=?,next_attempt=NULL,updated_at=UTC_TIMESTAMP(6) WHERE business_id=?", reason, r.ID)
		if err == nil {
			err = tx.Commit()
		}
		if err != nil {
			return empty, err
		}
		return empty, ErrConflict
	}
	_, err = tx.ExecContext(ctx, "UPDATE reservation_rewards SET state='LEASED',attempts=attempts+1,updated_at=UTC_TIMESTAMP(6),next_attempt=DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 90 SECOND) WHERE business_id=?", r.ID)
	if err != nil {
		return empty, err
	}
	r.Attempts++
	return r, tx.Commit()
}

func (s *Store) FinishReservationReward(ctx context.Context, r ReservationReward, state, detail, receipt string) error {
	if !slices.Contains([]string{"DONE", "MAILED", "RETRY", "REVIEW", "MAPPING"}, state) || (state == "DONE" || state == "MAILED") && receipt == "" {
		return ErrConflict
	}
	var delay any
	if state == "RETRY" {
		delay = min(15<<min(r.Attempts, 8), 1800)
	}
	result, err := s.DB.ExecContext(ctx, `UPDATE reservation_rewards SET state=?,detail=?,receipt=?,updated_at=UTC_TIMESTAMP(6),next_attempt=DATE_ADD(UTC_TIMESTAMP(6),INTERVAL ? SECOND)
 WHERE business_id=? AND attempts=? AND state='LEASED'`, state, detail, receipt, delay, r.ID, r.Attempts)
	if err != nil {
		return err
	}
	if n, e := result.RowsAffected(); e != nil || n != 1 {
		return ErrConflict
	}
	return nil
}

func (s *Store) DeliverReservationTickets(ctx context.Context, r ReservationReward) error {
	if r.Kind != "limited" || !r.valid() {
		return ErrConflict
	}
	const actor = "reservation"
	var amount int
	const proof = "SELECT amount FROM supply_ledger WHERE actor_id=? AND business_id=? AND currency='LIMITED' AND player_uuid=? AND business_type='ADMIN'"
	check := func() error { return s.DB.QueryRowContext(ctx, proof, actor, r.ID, r.PlayerUUID).Scan(&amount) }
	if err := check(); errors.Is(err, sql.ErrNoRows) {
		_, err = s.AdjustSupplyTickets(ctx, actor, SupplyAdjustment{ClientRequestID: r.ID, PlayerUUID: r.PlayerUUID, Currency: "LIMITED", Action: "add", Amount: int64(r.Quantity), Reason: "公测预约里程碑奖励"}, false)
		if err != nil {
			return err
		}
		if err = check(); err != nil {
			return err
		}
	} else if err != nil {
		return err
	}
	if amount != r.Quantity {
		return ErrConflict
	}
	return nil
}

func (s *Store) ReservationPioneerReady(ctx context.Context) bool {
	var display string
	err := s.DB.QueryRowContext(ctx, `SELECT display_name FROM game_title_catalog WHERE internal_id='thz' AND status='PUBLISHED'`).Scan(&display)
	return err == nil && titleColor.ReplaceAllString(display, "") == "拓荒者"
}
