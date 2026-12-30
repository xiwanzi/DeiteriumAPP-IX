package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
)

func (s *Store) MyReservation(ctx context.Context, u User) (v ReservationMine, err error) {
	tx, err := s.DB.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return v, err
	}
	defer tx.Rollback()
	v.ReservationPublic, err = reservationPublic(ctx, tx)
	if err != nil {
		return v, err
	}
	v.UserID, v.GameID = u.ID, u.GameID
	v.Members = []ReservationPerson{}
	var seat int
	err = tx.QueryRowContext(ctx, `SELECT booked_at,COALESCE(squad_id,''),COALESCE(seat,0),game_id FROM reservation_players WHERE campaign=? AND user_id=?`, BetaCampaign, u.ID).Scan(&v.BookedAt, &v.SquadID, &seat, &v.GameID)
	if errors.Is(err, sql.ErrNoRows) {
		return v, nil
	}
	if err != nil || v.SquadID == "" {
		return v, err
	}
	v.Leader = seat == 1
	rows, err := tx.QueryContext(ctx, `SELECT p.game_id,p.seat,p.avatar,p.user_id=?,i.game_verified
 FROM reservation_players p JOIN identities i ON i.id=p.user_id WHERE p.campaign=? AND p.squad_id=? ORDER BY seat`, u.ID, BetaCampaign, v.SquadID)
	if err != nil {
		return v, err
	}
	defer rows.Close()
	for rows.Next() {
		var p ReservationPerson
		if err = rows.Scan(&p.GameID, &p.Seat, &p.Avatar, &p.Self, &p.Verified); err != nil {
			return v, err
		}
		v.Members = append(v.Members, p)
	}
	if err = rows.Err(); err != nil || !v.Leader || v.Phase == "frozen" {
		return v, err
	}
	if v.Phase == "open" && len(v.Members) < 4 {
		err = tx.QueryRowContext(ctx, `SELECT COALESCE(share_code,'') FROM reservation_squads WHERE id=? AND leader=? AND closed_at IS NULL`, v.SquadID, u.ID).Scan(&v.ShareToken)
	}
	return v, err
}

func (s *Store) PreviewReservationInvite(ctx context.Context, userID, token string) (ReservationInviteView, error) {
	link, err := findReservationLink(ctx, s.DB, token)
	if err != nil {
		return ReservationInviteView{}, err
	}
	if link.leader == userID {
		return ReservationInviteView{}, ErrReservationTeam
	}
	return link.ReservationInviteView, nil
}

type ReservationAdminRow struct {
	userID   string
	Arrived  bool                `json:"arrived"`
	Rewards  []ReservationReward `json:"rewards,omitempty"`
	GameID   string              `json:"gameId"`
	BookedAt time.Time           `json:"bookedAt"`
	Verified bool                `json:"verified"`
	Valid    bool                `json:"valid"`
	Leader   string              `json:"leader"`
	Size     int                 `json:"size"`
	Seat     int                 `json:"seat"`
}
type ReservationReport struct {
	Settlement ReservationSettlement `json:"settlement"`
	Actual     int                   `json:"actual"`
	Official   int                   `json:"official"`
	ReservationPublic
	Verified int                   `json:"verified"`
	Squads   int                   `json:"squads"`
	Full     int                   `json:"full"`
	Accepted int                   `json:"accepted"`
	Matches  int                   `json:"matches"`
	Players  []ReservationAdminRow `json:"players"`
}

func (s *Store) ReservationReport(ctx context.Context, search string, page int) (v ReservationReport, err error) {
	if page < 1 || page > 100000 || len(search) > 32 {
		return v, ErrReservationInvalid
	}
	if err = s.FreezeReservations(ctx); err != nil {
		return v, err
	}
	tx, err := s.DB.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return v, err
	}
	defer tx.Rollback()
	v.ReservationPublic, err = reservationPublic(ctx, tx)
	if err != nil {
		return v, err
	}
	v.Official = v.officialCount
	v.Actual = v.Count - v.Official
	v.Players = []ReservationAdminRow{}
	err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM reservation_players p JOIN identities i ON i.id=p.user_id
 WHERE p.campaign=? AND i.game_verified AND i.server_uuid=p.profile_uuid AND COALESCE(p.frozen_valid,`+eligibleReservation+`)`, BetaCampaign).Scan(&v.Verified)
	if err != nil {
		return v, err
	}
	err = tx.QueryRowContext(ctx, `SELECT COUNT(*),COALESCE(SUM(n=4),0) FROM (SELECT COUNT(*) n FROM reservation_players WHERE campaign=? AND squad_id IS NOT NULL GROUP BY squad_id) groups_`, BetaCampaign).Scan(&v.Squads, &v.Full)
	if err != nil {
		return v, err
	}
	err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM reservation_invites a JOIN reservation_squads s ON a.squad_id=s.id WHERE s.campaign=? AND a.status='accepted'`, BetaCampaign).Scan(&v.Accepted)
	if err != nil {
		return v, err
	}
	filter := ` FROM reservation_players p JOIN identities i ON i.id=p.user_id LEFT JOIN reservation_players c ON c.squad_id=p.squad_id AND c.seat=1
 WHERE p.campaign=? AND (LOCATE(?,LOWER(p.game_id))>0 OR LOCATE(?,LOWER(c.game_id))>0)`
	search = strings.ToLower(strings.TrimSpace(search))
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*)"+filter, BetaCampaign, search, search).Scan(&v.Matches); err != nil {
		return v, err
	}
	rows, err := tx.QueryContext(ctx, `SELECT p.user_id,p.game_id,p.booked_at,i.game_verified AND COALESCE(i.server_uuid=p.profile_uuid,FALSE),
 COALESCE(p.frozen_valid,IF(`+eligibleReservation+`,TRUE,FALSE)),COALESCE(c.game_id,''),
 (SELECT COUNT(*) FROM reservation_players t WHERE t.squad_id=p.squad_id),COALESCE(p.seat,0)`+filter+` ORDER BY p.booked_at DESC,p.user_id LIMIT 25 OFFSET ?`, BetaCampaign, search, search, (page-1)*25)
	if err != nil {
		return v, err
	}
	defer rows.Close()
	for rows.Next() {
		var p ReservationAdminRow
		if err = rows.Scan(&p.userID, &p.GameID, &p.BookedAt, &p.Verified, &p.Valid, &p.Leader, &p.Size, &p.Seat); err != nil {
			return v, err
		}
		v.Players = append(v.Players, p)
	}
	if err = rows.Err(); err != nil {
		return v, err
	}
	rows.Close()
	err = reservationReconciliation(ctx, tx, &v)
	return v, err
}
