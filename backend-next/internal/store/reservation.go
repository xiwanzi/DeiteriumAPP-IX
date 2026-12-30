package store

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"regexp"
	"time"

	"github.com/go-sql-driver/mysql"
)

const BetaCampaign = "openbeta_20261231"

type ReservationError string

func (e ReservationError) Error() string { return string(e) }

const (
	ErrReservationClosed  ReservationError = "预约尚未开放或已暂停。"
	ErrReservationFrozen  ReservationError = "预约已截止，名单已锁定。"
	ErrReservationProfile ReservationError = "请先在官网确认游戏档案，档案不一致请联系玩家支持。"
	ErrReservationLink    ReservationError = "邀请链接已失效，请联系队长。"

	ErrReservationTeam    ReservationError = "小队状态已变化，请刷新后再试。"
	ErrReservationFull    ReservationError = "小队已经满员。"
	ErrReservationBooked  ReservationError = "请先预约公测。"
	ErrReservationInvalid ReservationError = "预约请求无效。"
)

type ReservationPublic struct {
	officialCount int
	Phase         string          `json:"phase"`
	Cutoff        time.Time       `json:"cutoff"`
	FrozenAt      *time.Time      `json:"frozenAt,omitempty"`
	Count         int             `json:"count"`
	RulesVersion  string          `json:"rulesVersion"`
	Rules         json.RawMessage `json:"rules"`
}
type ReservationPerson struct {
	GameID   string `json:"gameId"`
	Seat     int    `json:"seat,omitempty"`
	Avatar   int    `json:"avatar,omitempty"`
	Self     bool   `json:"self,omitempty"`
	Verified bool   `json:"verified,omitempty"`
}
type ReservationInviteView struct {
	Name    string    `json:"name"`
	Size    int       `json:"size"`
	Expires time.Time `json:"expires"`
	Avatar  int       `json:"avatar"`
}
type ReservationMine struct {
	ReservationPublic
	UserID     string              `json:"userId"`
	BookedAt   *time.Time          `json:"bookedAt,omitempty"`
	GameID     string              `json:"gameId"`
	Leader     bool                `json:"leader"`
	SquadID    string              `json:"squadId,omitempty"`
	Members    []ReservationPerson `json:"members"`
	ShareToken string              `json:"shareToken,omitempty"`
}
type ReservationCommand struct {
	RequestID string `json:"requestId"`
	Token     string `json:"token,omitempty"`

	SquadID string `json:"squadId,omitempty"`
	Avatar  int    `json:"avatar,omitempty"`
	Book    bool   `json:"book,omitempty"`
}
type ReservationResult struct {
	Replay bool `json:"replay,omitempty"`
}
type reservationRow struct {
	team   string
	seat   int
	booked bool
}

var reservationRequestID = regexp.MustCompile("^[a-zA-Z0-9_-]{16,64}$")
var reservationToken = regexp.MustCompile("^[a-zA-Z0-9_-]{43}$")

// The campaign row serializes membership writes, the cutoff and the last seat.
// All time comparisons use the database clock AFTER obtaining the row lock.
func lockReservation(ctx context.Context, tx *sql.Tx) (phase string, now, until time.Time, err error) {
	err = tx.QueryRowContext(ctx, "SELECT phase,cutoff FROM reservation_campaign WHERE id=? FOR UPDATE", BetaCampaign).Scan(&phase, &until)
	if err == nil {
		err = tx.QueryRowContext(ctx, "SELECT UTC_TIMESTAMP(6)").Scan(&now)
	}
	return
}

const eligibleReservation = `i.status='active' AND i.profile_uuid=p.profile_uuid AND (i.game_verified=FALSE OR i.server_uuid=p.profile_uuid)`

// No eligibility/award is inferred from a browser or an in-game last-seen value.
func (s *Store) FreezeReservations(ctx context.Context) error {
	var due bool
	if err := s.DB.QueryRowContext(ctx, `SELECT cutoff<=UTC_TIMESTAMP(6) AND NOT EXISTS(SELECT 1 FROM reservation_snapshot WHERE campaign=?) FROM reservation_campaign WHERE id=?`, BetaCampaign, BetaCampaign).Scan(&due); err != nil || !due {
		return err
	}
	tx, err := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return err
	}
	defer tx.Rollback()
	phase, now, until, err := lockReservation(ctx, tx)
	if err != nil || now.Before(until) {
		return err
	}
	var frozen bool
	if err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM reservation_snapshot WHERE campaign=?)", BetaCampaign).Scan(&frozen); err != nil || frozen {
		return err
	}
	if err = freezeReservationSnapshot(ctx, tx, phase, now, until); err != nil {
		return err
	}
	return tx.Commit()
}

type reservationReader interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func reservationPublic(ctx context.Context, q reservationReader) (v ReservationPublic, err error) {
	var raw []byte
	err = q.QueryRowContext(ctx, `SELECT IF(x.campaign IS NOT NULL OR c.cutoff<=UTC_TIMESTAMP(6),'frozen',c.phase),COALESCE(x.cutoff,c.cutoff),c.frozen_at,COALESCE(x.rules_version,c.rules_version),COALESCE(x.rules_json,c.rules_json),
 COALESCE(x.actual_count,c.frozen_count,(SELECT COUNT(*) FROM reservation_players p JOIN identities i ON i.id=p.user_id WHERE p.campaign=c.id AND `+eligibleReservation+`))
 ,COALESCE(x.official_count,(SELECT COUNT(*) * 10 FROM reservation_actions a WHERE a.campaign=c.id AND a.action='boost10'))
 FROM reservation_campaign c LEFT JOIN reservation_snapshot x ON x.campaign=c.id WHERE c.id=?`, BetaCampaign).Scan(&v.Phase, &v.Cutoff, &v.FrozenAt, &v.RulesVersion, &raw, &v.Count, &v.officialCount)
	v.Count += v.officialCount
	v.Rules = raw
	return
}
func (s *Store) PublicReservations(ctx context.Context) (ReservationPublic, error) {
	v, err := reservationPublic(ctx, s.DB)
	if err == nil && v.Phase == "frozen" && v.FrozenAt == nil {
		if err = s.FreezeReservations(ctx); err == nil {
			return reservationPublic(ctx, s.DB)
		}
	}
	return v, err
}

func reservationMember(ctx context.Context, tx *sql.Tx, id string) (v reservationRow, err error) {
	err = tx.QueryRowContext(ctx, `SELECT COALESCE(squad_id,''),COALESCE(seat,0) FROM reservation_players WHERE campaign=? AND user_id=?`, BetaCampaign, id).Scan(&v.team, &v.seat)
	if errors.Is(err, sql.ErrNoRows) {
		return v, nil
	}
	v.booked = err == nil
	return
}
func reservationIdentity(ctx context.Context, tx *sql.Tx, id string) (User, error) {
	var u User
	err := tx.QueryRowContext(ctx, `SELECT id,game_id,COALESCE(profile_uuid,''),COALESCE(server_uuid,''),game_verified FROM identities WHERE id=? AND status='active' FOR UPDATE`, id).Scan(&u.ID, &u.GameID, &u.ProfileUUID, &u.ServerUUID, &u.GameVerified)
	if errors.Is(err, sql.ErrNoRows) {
		return u, ErrReservationProfile
	}
	if err != nil {
		return u, err
	}
	if !ValidAdmissionUUID(u.ProfileUUID) || (u.GameVerified && u.ProfileUUID != u.ServerUUID) {
		return u, ErrReservationProfile
	}
	return u, nil
}
func bookReservation(ctx context.Context, tx *sql.Tx, u User, now time.Time) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO reservation_players(campaign,user_id,profile_uuid,game_id,booked_at) VALUES(?,?,?,?,?)`, BetaCampaign, u.ID, u.ProfileUUID, u.GameID, now)
	var dupe *mysql.MySQLError
	if errors.As(err, &dupe) && dupe.Number == 1062 {
		return ErrReservationProfile
	}
	return err
}
func (s *Store) ApplyReservation(ctx context.Context, actor, action string, in ReservationCommand) (res ReservationResult, err error) {
	if !reservationRequestID.MatchString(in.RequestID) {
		return res, ErrReservationInvalid
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return res, err
	}
	defer tx.Rollback()
	phase, now, until, err := lockReservation(ctx, tx)
	if err != nil {
		return res, err
	}
	body, _ := json.Marshal(in)
	fp := Digest(append([]byte(action+"|"), body...))
	var old string
	err = tx.QueryRowContext(ctx, `SELECT fingerprint FROM reservation_actions WHERE campaign=? AND actor_id=? AND request_id=?`, BetaCampaign, actor, in.RequestID).Scan(&old)
	if err == nil {
		if old != fp {
			return res, ErrConflict
		}
		return ReservationResult{Replay: true}, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return res, err
	}
	if !now.Before(until) || phase == "frozen" {
		return res, ErrReservationFrozen
	}
	var recent int
	if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM reservation_actions WHERE campaign=? AND actor_id=? AND created_at>DATE_SUB(?,INTERVAL 1 MINUTE)`, BetaCampaign, actor, now).Scan(&recent); err != nil {
		return res, err
	}
	if recent >= 36 {
		return res, ErrRateLimited
	}
	object := BetaCampaign
	if action == "open" || action == "pause" || action == "boost10" {
		var ok int
		if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM identity_permissions WHERE user_id=? AND permission='platform.admin'`, actor).Scan(&ok); err != nil {
			return res, err
		}
		if ok != 1 {
			return res, ErrUnauthorized
		}
		if action == "boost10" {
			if phase != "open" {
				return res, ErrReservationClosed
			}
		} else {
			next := "open"
			if action == "pause" {
				next = "paused"
			}
			if _, err = tx.ExecContext(ctx, `UPDATE reservation_campaign SET phase=? WHERE id=?`, next, BetaCampaign); err != nil {
				return res, err
			}
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO audit_events_next(actor_id,action,resource_id,created_at) VALUES(?,?,?,?)`, actor, "reservation."+action, BetaCampaign, now); err != nil {
			return res, err
		}
	} else {
		if phase != "open" {
			return res, ErrReservationClosed
		}
		u, err := reservationIdentity(ctx, tx, actor)
		if err != nil {
			return res, err
		}
		m, err := reservationMember(ctx, tx, actor)
		if err != nil {
			return res, err
		}
		if m.booked && action != "cancel" && action != "leave" && action != "disband" {
			var same bool
			if err = tx.QueryRowContext(ctx, `SELECT profile_uuid=? FROM reservation_players WHERE campaign=? AND user_id=?`, u.ProfileUUID, BetaCampaign, actor).Scan(&same); err != nil {
				return res, err
			}
			if !same {
				return res, ErrReservationProfile
			}
		}
		object = m.team
		switch action {
		case "book":
			object = u.ProfileUUID
			if !m.booked {
				err = bookReservation(ctx, tx, u, now)
			}
		case "create":
			if !m.booked {
				if !in.Book {
					return res, ErrReservationBooked
				}
				if err = bookReservation(ctx, tx, u, now); err != nil {
					return res, err
				}
			}
			if m.team != "" {
				return res, ErrReservationTeam
			}
			var buf [32]byte
			if _, err = rand.Read(buf[:]); err != nil {
				return res, err
			}
			code := base64.RawURLEncoding.EncodeToString(buf[:])
			object = ID("rs_")
			if _, err = tx.ExecContext(ctx, `INSERT INTO reservation_squads(id,campaign,leader,created_at,share_code) VALUES(?,?,?,?,?)`, object, BetaCampaign, actor, now, code); err == nil {
				_, err = tx.ExecContext(ctx, `UPDATE reservation_players SET squad_id=?,seat=1 WHERE campaign=? AND user_id=?`, object, BetaCampaign, actor)
			}
		case "leave", "disband", "cancel":
			if !m.booked {
				return res, ErrReservationBooked
			}
			if in.SquadID != m.team || (action == "leave" && m.seat < 2) || (action == "disband" && m.seat != 1) {
				return res, ErrReservationTeam
			}
			if m.seat == 1 {
				if _, err = tx.ExecContext(ctx, `UPDATE reservation_squads SET closed_at=?,share_code=NULL WHERE id=?`, now, m.team); err != nil {
					return res, err
				}
				_, err = tx.ExecContext(ctx, `UPDATE reservation_players SET squad_id=NULL,seat=NULL,invite_id=NULL WHERE squad_id=?`, m.team)
			} else if m.team != "" {
				_, err = tx.ExecContext(ctx, `UPDATE reservation_players SET squad_id=NULL,seat=NULL,invite_id=NULL WHERE campaign=? AND user_id=?`, BetaCampaign, actor)
			}
			if err == nil && action == "cancel" {
				_, err = tx.ExecContext(ctx, `DELETE FROM reservation_players WHERE campaign=? AND user_id=?`, BetaCampaign, actor)
			}
		case "avatar":
			if m.team == "" || m.team != in.SquadID || in.Avatar < 1 || in.Avatar > 8 {
				return res, ErrReservationTeam
			}
			_, err = tx.ExecContext(ctx, `UPDATE reservation_players SET avatar=? WHERE campaign=? AND user_id=?`, in.Avatar, BetaCampaign, actor)
		case "accept":
			object, err = acceptReservationLink(ctx, tx, u, m, in, now)
		default:
			return res, ErrReservationInvalid
		}
		if err != nil {
			return ReservationResult{}, err
		}
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO reservation_actions(campaign,actor_id,request_id,fingerprint,action,object_id,created_at) VALUES(?,?,?,?,?,?,?)`, BetaCampaign, actor, in.RequestID, fp, action, object, now); err != nil {
		return ReservationResult{}, err
	}
	if err = tx.Commit(); err != nil {
		return ReservationResult{}, err
	}
	return res, nil
}

type reservationLink struct {
	ReservationInviteView
	team, leader string
}

func findReservationLink(ctx context.Context, q reservationReader, token string) (v reservationLink, err error) {
	if !reservationToken.MatchString(token) {
		return v, ErrReservationLink
	}
	err = q.QueryRowContext(ctx, `SELECT s.id,s.leader,i.game_id,p.avatar,c.cutoff,
     (SELECT COUNT(*) FROM reservation_players WHERE squad_id=s.id)
     FROM reservation_squads s
     JOIN reservation_campaign c ON c.id=s.campaign
     JOIN reservation_players p ON p.squad_id=s.id AND p.seat=1 AND p.user_id=s.leader
     JOIN identities i ON i.id=s.leader AND `+eligibleReservation+`
     WHERE s.campaign=? AND s.share_code=? AND s.closed_at IS NULL AND c.phase='open' AND c.cutoff>UTC_TIMESTAMP(6)`, BetaCampaign, token).Scan(&v.team, &v.leader, &v.Name, &v.Avatar, &v.Expires, &v.Size)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrReservationLink
	}
	return
}

// The campaign lock is held across validation, booking and seat assignment.
// Each acceptance has its own audit receipt, even when the same URL is reused.
func acceptReservationLink(ctx context.Context, tx *sql.Tx, u User, m reservationRow, in ReservationCommand, now time.Time) (string, error) {
	link, err := findReservationLink(ctx, tx, in.Token)
	if err != nil {
		return "", err
	}
	if link.leader == u.ID || m.team != "" {
		return "", ErrReservationTeam
	}
	var seat int
	if err = tx.QueryRowContext(ctx, `SELECT COALESCE(MIN(n),0) FROM (SELECT 2 AS n UNION ALL SELECT 3 UNION ALL SELECT 4) slots WHERE NOT EXISTS (SELECT 1 FROM reservation_players WHERE squad_id=? AND seat=n)`, link.team).Scan(&seat); err != nil {
		return "", err
	}
	if seat == 0 {
		return "", ErrReservationFull
	}
	if !m.booked {
		if !in.Book {
			return "", ErrReservationBooked
		}
		if err = bookReservation(ctx, tx, u, now); err != nil {
			return "", err
		}
	}

	receipt := ID("ri_")
	_, err = tx.ExecContext(ctx, `INSERT INTO reservation_invites(id,squad_id,token_hash,target,status,created_at,expires_at,updated_at)
        VALUES(?,?,?,?,'accepted',?,?,?)`, receipt, link.team, Digest([]byte(receipt+"|"+in.Token)), u.ID, now, link.Expires, now)
	if err != nil {
		return "", err
	}
	_, err = tx.ExecContext(ctx, `UPDATE reservation_players SET squad_id=?,seat=?,invite_id=?,avatar=? WHERE campaign=? AND user_id=?`, link.team, seat, receipt, seat, BetaCampaign, u.ID)
	return receipt, err
}
