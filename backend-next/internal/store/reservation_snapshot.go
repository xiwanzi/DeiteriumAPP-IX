package store

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"slices"
	"time"
)

type reservationTier struct {
	At     int    `json:"at"`
	Reward string `json:"reward"`
}
type reservationRules struct {
	Milestones []reservationTier `json:"milestones"`
	Squad      []reservationTier `json:"squad"`
}

type reservationAward struct {
	source     string
	tier       int
	text, kind string
	quantity   int
}

// Approved public launch rules. Labels are checked as well as thresholds,
// so a changed announcement cannot silently receive an old payout.
var betaAwards = []reservationAward{
	{"milestone", 1, "信用点 × 1,000", "credit", 1000},
	{"milestone", 10, "限定补给券 × 5", "limited", 5},
	{"milestone", 20, "信用点 × 5,000", "credit", 5000},
	{"milestone", 50, "限定补给券 × 6", "limited", 6},
	{"milestone", 100, "永久头衔 · 拓荒者", "pioneer", 1},
	{"milestone", 150, "限定补给券 × 10", "limited", 10},
	{"milestone", 200, "彗星印花集 · 限定外观", "printstream_skin", 1},
	{"squad", 2, "信用点 × 5,000", "credit", 5000},
	{"squad", 3, "高级武器经验卡 × 10", "weapon_xp_card_rare", 10},
	{"squad", 4, "进阶通行证", "pass_ration", 1},
	{"squad", 4, "中级武器经验卡 × 20", "weapon_xp_card_advanced", 20},
}

func reservationRuleCheck(version string, raw []byte, count int) (unlocked []int, ok bool) {
	unlocked = []int{}
	var rules, want reservationRules
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if d.Decode(&rules) != nil || d.Decode(&struct{}{}) != io.EOF {
		return unlocked, false
	}
	for _, step := range rules.Milestones {
		if step.At <= count {
			unlocked = append(unlocked, step.At)
		}
	}
	for _, award := range betaAwards {
		step := reservationTier{award.tier, award.text}
		if award.source == "milestone" {
			want.Milestones = append(want.Milestones, step)
		} else {
			want.Squad = append(want.Squad, step)
		}
	}
	return unlocked, version == "openbeta-v1" && slices.Equal(rules.Milestones, want.Milestones) && slices.Equal(rules.Squad, want.Squad)
}

// Called from identity writes while holding that identity's row lock. Before the
// cutoff no row is written. Only the old eligibility flags are needed, not names.
func preserveReservationCutoff(ctx context.Context, tx *sql.Tx, user string) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO reservation_cutoff_guard(campaign,user_id,valid,verified)
 SELECT p.campaign,p.user_id,IF(`+eligibleReservation+`,1,0),IF(i.game_verified AND i.server_uuid=p.profile_uuid,1,0)
 FROM reservation_players p JOIN identities i ON i.id=p.user_id
 WHERE p.campaign=? AND p.user_id=? AND p.frozen_valid IS NULL AND p.booked_at<=UTC_TIMESTAMP(6)
 AND (SELECT cutoff FROM reservation_campaign WHERE id=?)<=UTC_TIMESTAMP(6)
 ON DUPLICATE KEY UPDATE valid=reservation_cutoff_guard.valid`, BetaCampaign, user, BetaCampaign)
	return err
}

func recordReservationVerification(ctx context.Context, tx *sql.Tx, user, profile string) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO reservation_verification(campaign,user_id,profile_uuid,verified_at)
 SELECT campaign,user_id,profile_uuid,UTC_TIMESTAMP(6) FROM reservation_players
 WHERE campaign=? AND user_id=? AND profile_uuid=?
 ON DUPLICATE KEY UPDATE verified_at=LEAST(verified_at,VALUES(verified_at))`, BetaCampaign, user, profile)
	return err
}

func freezeReservationSnapshot(ctx context.Context, tx *sql.Tx, phase string, now, cutoff time.Time) error {
	if phase != "frozen" {
		if _, err := tx.ExecContext(ctx, `UPDATE reservation_players p JOIN identities i ON i.id=p.user_id
  LEFT JOIN reservation_cutoff_guard g ON g.campaign=p.campaign AND g.user_id=p.user_id
  SET p.frozen_valid=COALESCE(g.valid,IF(`+eligibleReservation+`,1,0)) WHERE p.campaign=?`, BetaCampaign); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `UPDATE reservation_campaign SET phase='frozen',frozen_at=?,frozen_count=(SELECT COUNT(*) FROM reservation_players WHERE campaign=? AND frozen_valid=TRUE) WHERE id=?`, now, BetaCampaign, BetaCampaign); err != nil {
			return err
		}
	}
	var version string
	var raw []byte
	var actual, official int
	err := tx.QueryRowContext(ctx, `SELECT c.rules_version,c.rules_json,c.frozen_count,
 (SELECT COUNT(*)*10 FROM reservation_actions a WHERE a.campaign=c.id AND a.action='boost10' AND a.created_at<c.cutoff)
 FROM reservation_campaign c WHERE c.id=?`, BetaCampaign).Scan(&version, &raw, &actual, &official)
	if err != nil {
		return err
	}
	unlocked, _ := reservationRuleCheck(version, raw, actual+official)
	tiers, _ := json.Marshal(unlocked)
	if _, err = tx.ExecContext(ctx, `INSERT INTO reservation_snapshot(campaign,cutoff,created_at,rules_version,rules_json,rules_hash,actual_count,official_count,unlocked_json)
 VALUES(?,?,?,?,?,?,?,?,?)`, BetaCampaign, cutoff, now, version, raw, Digest(raw), actual, official, tiers); err != nil {
		return err
	}
	inserted, err := tx.ExecContext(ctx, `INSERT INTO reservation_roster(campaign,user_id,profile_uuid,squad_id,seat,verified)
 SELECT p.campaign,p.user_id,p.profile_uuid,p.squad_id,p.seat,COALESCE(g.verified,IF(i.game_verified AND i.server_uuid=p.profile_uuid,1,0))
 FROM reservation_players p JOIN identities i ON p.user_id=i.id LEFT JOIN reservation_cutoff_guard g ON g.campaign=p.campaign AND g.user_id=p.user_id
 WHERE p.campaign=? AND p.frozen_valid=TRUE`, BetaCampaign)
	if err != nil {
		return err
	}
	if n, e := inserted.RowsAffected(); e != nil || int(n) != actual {
		return ErrConflict
	}
	return nil
}

// The only input is the authenticated Core outbox event emitted by a real
// PlayerJoinEvent. Ignore heartbeats and never infer a login on server startup.
type ReservationArrival struct {
	PlayerUUID   string `json:"playerUuid"`
	SessionEpoch string `json:"sessionEpoch"`
	ArrivedAt    int64  `json:"arrivedAt"`
}

func (s *Store) RecordReservationArrival(ctx context.Context, node string, event ReservationArrival) (int64, bool, error) {
	at := time.UnixMilli(event.ArrivedAt).UTC()
	session := Digest([]byte(node + "|" + event.SessionEpoch))
	// Keep exactly one in-window proof per reserved profile. The window is
	// independent of scheduler availability and account verification order.
	r, err := s.DB.ExecContext(ctx, `INSERT INTO reservation_arrival(campaign,profile_uuid,node_id,session_hash,arrived_at,received_at)
 SELECT j.campaign,p.profile_uuid,?,?,?,UTC_TIMESTAMP(6)
 FROM reservation_job j JOIN reservation_players p ON p.campaign=j.campaign AND p.profile_uuid=?
 WHERE j.campaign=? AND ? >= j.opens_at AND ? < j.closes_at AND ? <= UTC_TIMESTAMP(6)
 ON DUPLICATE KEY UPDATE sequence_id=LAST_INSERT_ID(sequence_id)`, node, session, at, event.PlayerUUID, BetaCampaign, at, at, at)
	if err != nil {
		return 0, false, err
	}
	n, err := r.RowsAffected()
	if err != nil {
		return 0, false, err
	}
	var id int64
	err = s.DB.QueryRowContext(ctx, `SELECT sequence_id FROM reservation_arrival WHERE campaign=? AND profile_uuid=?`, BetaCampaign, event.PlayerUUID).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		var future bool
		if e := s.DB.QueryRowContext(ctx, "SELECT ?>UTC_TIMESTAMP(6)", at).Scan(&future); e != nil {
			return 0, false, e
		}
		if future {
			return 0, false, errors.New("arrival clock ahead of authority")
		}
		// An authenticated Outbox can retire non-participants without storing their identity.
		return 0, true, nil
	}
	return id, n != 1, err
}
