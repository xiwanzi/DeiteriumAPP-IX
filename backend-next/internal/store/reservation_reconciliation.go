package store

import (
	"context"
	"database/sql"
	"strings"
	"time"
)

type ReservationSettlement struct {
	OpensAt   time.Time      `json:"opensAt"`
	ClosesAt  time.Time      `json:"closesAt"`
	LastCheck *time.Time     `json:"lastCheck,omitempty"`
	NextCheck time.Time      `json:"nextCheck"`
	Status    string         `json:"status"`
	Paused    bool           `json:"paused"`
	Arrived   int            `json:"arrived"`
	Counts    map[string]int `json:"counts"`
}

// Only included in the existing platform.admin endpoint, never the public feed.
func reservationReconciliation(ctx context.Context, tx *sql.Tx, v *ReservationReport) error {
	m := &v.Settlement
	m.Counts = map[string]int{}
	const arrived = ` FROM reservation_roster r JOIN reservation_arrival a ON a.campaign=r.campaign AND a.profile_uuid=r.profile_uuid
 JOIN reservation_job j ON r.campaign=j.campaign LEFT JOIN reservation_verification f ON f.campaign=r.campaign AND f.user_id=r.user_id AND f.profile_uuid=r.profile_uuid
 WHERE r.campaign=? AND a.arrived_at>=j.opens_at AND a.arrived_at<j.closes_at AND (r.verified OR f.verified_at<j.closes_at)`
	if err := tx.QueryRowContext(ctx, `SELECT opens_at,closes_at,last_check,next_check,status,paused,(SELECT COUNT(*)`+arrived+`)
 FROM reservation_job WHERE campaign=?`, BetaCampaign, BetaCampaign).Scan(&m.OpensAt, &m.ClosesAt, &m.LastCheck, &m.NextCheck, &m.Status, &m.Paused, &m.Arrived); err != nil {
		return err
	}
	rows, err := tx.QueryContext(ctx, "SELECT state,COUNT(*) FROM reservation_rewards WHERE campaign=? GROUP BY state", BetaCampaign)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var key string
		var n int
		if err = rows.Scan(&key, &n); err != nil {
			return err
		}
		m.Counts[key] = n
	}
	if err = rows.Err(); err != nil {
		return err
	}
	rows.Close()
	if len(v.Players) == 0 {
		return nil
	}
	byUser := map[string]*ReservationAdminRow{}
	args := []any{BetaCampaign}
	for i := range v.Players {
		p := &v.Players[i]
		byUser[p.userID] = p
		args = append(args, p.userID)
	}
	where := " AND r.user_id IN (" + strings.Repeat("?,", len(v.Players)-1) + "?)"
	rows, err = tx.QueryContext(ctx, "SELECT r.user_id"+arrived+where, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var user string
		if err = rows.Scan(&user); err != nil {
			return err
		}
		if p := byUser[user]; p != nil {
			p.Arrived = true
		}
	}
	if err = rows.Err(); err != nil {
		return err
	}
	rows.Close()
	rows, err = tx.QueryContext(ctx, "SELECT "+reservationRewardColumns+" FROM reservation_rewards r WHERE r.campaign=?"+where+" ORDER BY r.user_id,r.source,r.tier,r.reward", args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		r, e := scanReservationReward(rows)
		if e != nil {
			return e
		}
		if p := byUser[r.UserID]; p != nil {
			p.Rewards = append(p.Rewards, r)
		}
	}
	return rows.Err()
}
