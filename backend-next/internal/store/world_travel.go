package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"math"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

var (
	ErrTravelInvalid = errors.New("invalid travel point")
	ErrTravelClosed  = errors.New("travel point unavailable")
	travelID         = regexp.MustCompile("^[a-z0-9][a-z0-9_.-]{0,47}$")
	dimensionID      = regexp.MustCompile("^[a-z0-9_.-]+:[a-z0-9_./-]+$")
	travelHash       = regexp.MustCompile("^[0-9a-f]{64}$")
)

type TravelPose struct {
	Dimension string  `json:"dimension"`
	Epoch     string  `json:"epoch"`
	X         float64 `json:"x"`
	Y         float64 `json:"y"`
	Z         float64 `json:"z"`
	Yaw       float64 `json:"yaw"`
	Pitch     float64 `json:"pitch"`
}
type TravelMark struct {
	ID       string     `json:"id"`
	Revision int64      `json:"revision"`
	Actor    string     `json:"actor"`
	Pose     TravelPose `json:"pose"`
}
type TravelLabels struct {
	Name     string `json:"name"`
	Group    string `json:"group"`
	Author   string `json:"author"`
	Subtitle string `json:"subtitle"`
	State    string `json:"state"`
	Order    int    `json:"order"`
}
type TravelPoint struct {
	ID       string     `json:"id"`
	Revision int64      `json:"revision"`
	Pose     TravelPose `json:"pose"`
	TravelLabels
	Image   string `json:"image"`
	CMI     bool   `json:"cmi,omitempty"`
	Removed bool   `json:"removed,omitempty"`
}

func validTravelText(v string, n int) bool {
	return utf8.ValidString(v) && utf8.RuneCountInString(v) <= n && v == strings.TrimSpace(v) && strings.IndexFunc(v, unicode.IsControl) < 0
}
func (p TravelPose) Valid() bool {
	return len(p.Dimension) <= 128 && dimensionID.MatchString(p.Dimension) && p.Dimension != "deuterium:resource" &&
		travelID.MatchString(p.Epoch) && math.Abs(p.X) < 29999984 && math.Abs(p.Z) < 29999984 &&
		p.Y >= -2032 && p.Y < 2032 && math.Abs(p.Yaw) <= 180 && math.Abs(p.Pitch) <= 90
}
func (p TravelPoint) Valid() bool {
	if !travelID.MatchString(p.ID) || !p.Pose.Valid() || p.Name == "" || !validTravelText(p.Name, 24) ||
		!validTravelText(p.Author, 24) || !validTravelText(p.Subtitle, 32) || p.Order < 0 || p.Order > 9999 ||
		(p.Group != "PUBLIC" && (p.Group != "PLAYER" || p.Author == "")) {
		return false
	}
	if p.Image != "" && !travelHash.MatchString(p.Image) {
		return false
	}
	switch p.State {
	case "HIDDEN":
		return true
	case "OPEN", "FULL", "CLOSED", "OFFLINE":
		return p.Image != ""
	}
	return false
}
func (p TravelPoint) Visible(epoch string) bool {
	return !p.Removed && p.Valid() && p.Image != "" && p.State != "HIDDEN" && p.Pose.Epoch == epoch
}
func (p TravelPoint) Caption() string {
	if p.Subtitle != "" {
		return p.Subtitle
	}
	if p.Group == "PLAYER" {
		return "建造者 · " + p.Author
	}
	return "公共地点"
}
func (s *Store) TravelPoints(ctx context.Context) ([]TravelPoint, error) {
	rows, err := s.DB.QueryContext(ctx, "SELECT record_json FROM world_travel_points ORDER BY point_id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []TravelPoint{}
	for rows.Next() {
		var data []byte
		var p TravelPoint
		if err = rows.Scan(&data); err != nil {
			return nil, err
		}
		if err = json.Unmarshal(data, &p); err != nil {
			return nil, err
		}
		list = append(list, p)
	}
	return list, rows.Err()
}
func (s *Store) TravelTarget(ctx context.Context, id, epoch string, revision int64) (TravelPose, error) {
	var raw []byte
	var p TravelPoint
	err := s.DB.QueryRowContext(ctx, "SELECT record_json FROM world_travel_points WHERE point_id=? AND revision=?", id, revision).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return p.Pose, ErrTravelClosed
	}
	if err != nil {
		return p.Pose, err
	}
	if json.Unmarshal(raw, &p) != nil || !p.Visible(epoch) || p.State != "OPEN" || p.ID != id || p.Revision != revision {
		return TravelPose{}, ErrTravelClosed
	}
	return p.Pose, nil
}
func (s *Store) MarkTravel(ctx context.Context, m TravelMark) (TravelPoint, error) {
	if strings.HasPrefix(m.ID, "wt_") || !ValidAdmissionUUID(m.Actor) || !m.Pose.Valid() {
		return TravelPoint{}, ErrTravelInvalid
	}
	return s.changeTravel(ctx, m.ID, m.Revision, "mc:"+m.Actor, "mark", func(p *TravelPoint) {
		if p.Revision == 0 {
			p.Name = m.ID
			if len(p.Name) > 24 {
				p.Name = p.Name[:24]
			}
			p.Group = "PUBLIC"
		}
		p.Pose = m.Pose
		p.State = "HIDDEN"
		p.Image = ""
	})
}
func (s *Store) LabelTravel(ctx context.Context, id string, version int64, actor string, labels TravelLabels) (TravelPoint, error) {
	return s.changeTravel(ctx, id, version, actor, "edit", func(p *TravelPoint) { p.TravelLabels = labels })
}
func (s *Store) PhotoTravel(ctx context.Context, id string, version int64, actor, hash string) (TravelPoint, error) {
	return s.changeTravel(ctx, id, version, actor, "photo", func(p *TravelPoint) {
		if p.Image != hash {
			p.Image = hash
			p.State = "HIDDEN"
		}
	})
}
func (s *Store) changeTravel(ctx context.Context, id string, version int64, actor, op string, apply func(*TravelPoint)) (TravelPoint, error) {
	var p TravelPoint
	if !travelID.MatchString(id) || version < 0 || actor == "" || version == 0 && op != "mark" && op != "cmi-sync" {
		return p, ErrTravelInvalid
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return p, err
	}
	defer tx.Rollback()
	var raw []byte
	err = tx.QueryRowContext(ctx, "SELECT record_json FROM world_travel_points WHERE point_id=? FOR UPDATE", id).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		p.ID = id
	} else if err != nil {
		return p, err
	} else if err = json.Unmarshal(raw, &p); err != nil {
		return p, err
	}
	if p.Revision != version || (p.Removed && op != "cmi-sync") {
		return p, ErrConflict
	}
	apply(&p)
	if !p.Valid() {
		return p, ErrTravelInvalid
	}
	p.Revision++
	raw, err = json.Marshal(p)
	if err != nil {
		return p, err
	}
	if version == 0 {
		_, err = tx.ExecContext(ctx, "INSERT INTO world_travel_points(point_id,revision,record_json,changed_by,updated_at) VALUES(?,?,?,?,UTC_TIMESTAMP(6))", id, p.Revision, raw, actor)
	} else {
		_, err = tx.ExecContext(ctx, "UPDATE world_travel_points SET revision=?,record_json=?,changed_by=?,updated_at=UTC_TIMESTAMP(6) WHERE point_id=?", p.Revision, raw, actor, id)
	}
	if err != nil {
		return p, err
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO world_travel_history(point_id,revision,action_name,record_json,changed_by,updated_at) VALUES(?,?,?,?,?,UTC_TIMESTAMP(6))", id, p.Revision, op, raw, actor)
	if err != nil {
		return p, err
	}
	return p, tx.Commit()
}

// The resource dimension has no fixed destination. Its artwork uses an append-only
// stream in travel history, isolated from map epochs, ordinary warps and CMI sync.
// A colon cannot occur in a point ID. The primary key serializes concurrent edits.
const resourceCoverID = "deuterium:resource"

type ResourceCover struct {
	Revision int64  `json:"revision"`
	Image    string `json:"image"`
}

func (s *Store) ResourceCover(ctx context.Context) (ResourceCover, error) {
	var raw []byte
	var current ResourceCover
	err := s.DB.QueryRowContext(ctx, "SELECT record_json FROM world_travel_history WHERE point_id=? ORDER BY revision DESC LIMIT 1", resourceCoverID).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return current, nil
	}
	if err != nil {
		return current, err
	}
	if err = json.Unmarshal(raw, &current); err != nil {
		return ResourceCover{}, err
	}
	if current.Revision < 1 || current.Image != "" && !travelHash.MatchString(current.Image) {
		return ResourceCover{}, ErrTravelInvalid
	}
	return current, nil
}

func (s *Store) SetResourceCover(ctx context.Context, revision int64, actor, image string) (ResourceCover, error) {
	if revision < 0 || actor == "" || image != "" && !travelHash.MatchString(image) {
		return ResourceCover{}, ErrTravelInvalid
	}
	current, err := s.ResourceCover(ctx)
	if err != nil {
		return ResourceCover{}, err
	}
	if revision != current.Revision {
		return ResourceCover{}, ErrConflict
	}
	next := ResourceCover{Revision: revision + 1, Image: image}
	raw, err := json.Marshal(next)
	if err != nil {
		return ResourceCover{}, err
	}
	_, err = s.DB.ExecContext(ctx, "INSERT INTO world_travel_history(point_id,revision,action_name,record_json,changed_by,updated_at) VALUES(?,?,?,?,?,UTC_TIMESTAMP(6))", resourceCoverID, next.Revision, "resource-cover", raw, actor)
	if duplicate(err) {
		return ResourceCover{}, ErrConflict
	}
	return next, err
}

// A CMI snapshot contains only explicitly managed fixed warps. Absent snapshots never retire records.
type CMIMark struct {
	ID   string     `json:"id"`
	Pose TravelPose `json:"pose"`
}

var managedWarp = regexp.MustCompile("^wt_[a-z0-9][a-z0-9_]{0,12}$")

// CMI writes the pose to disk at two decimals on reload. Only accept an
// actual decimal conversion, not arbitrary small moves. Keep the live pose
// verbatim because the bridge checks every coordinate before teleporting.
func cmiDecimal(a, b float64) bool {
	if a == b {
		return true
	}
	if math.Abs(a-b) > 0.010001 {
		return false
	}
	shortened := func(raw, stored float64) bool {
		ticks := math.Round(stored * 100)
		return math.Abs(stored-ticks/100) < 1e-7 &&
			(ticks == math.Trunc(raw*100) || ticks == math.Round(raw*100))
	}
	return shortened(a, b) || shortened(b, a)
}

func (p TravelPose) sameCMISite(q TravelPose) bool {
	return p.Epoch == q.Epoch && p.Dimension == q.Dimension &&
		cmiDecimal(p.X, q.X) && cmiDecimal(p.Y, q.Y) && cmiDecimal(p.Z, q.Z) &&
		cmiDecimal(p.Yaw, q.Yaw) && cmiDecimal(p.Pitch, q.Pitch)
}

func (s *Store) SyncCMI(ctx context.Context, epoch string, snapshot []CMIMark) error {
	if snapshot == nil || len(snapshot) > 512 || !travelID.MatchString(epoch) {
		return ErrTravelInvalid
	}
	current := make(map[string]TravelPose, len(snapshot))
	for _, item := range snapshot {
		p := item.Pose
		if _, dup := current[item.ID]; dup || !managedWarp.MatchString(item.ID) || p.Epoch != epoch || !p.Valid() ||
			(p.Dimension != "minecraft:overworld" && p.Dimension != "minecraft:the_nether" && p.Dimension != "minecraft:the_end") {
			return ErrTravelInvalid
		}
		current[item.ID] = p
	}
	stored, err := s.TravelPoints(ctx)
	if err != nil {
		return err
	}
	versions := make(map[string]TravelPoint)
	for _, old := range stored {
		versions[old.ID] = old
		if _, present := current[old.ID]; present && !old.CMI {
			return ErrConflict
		}
	}
	// Each change uses the existing optimistic revision and appends its own history record.
	for _, old := range stored {
		if _, present := current[old.ID]; present || !old.CMI || old.Removed {
			continue
		}
		_, err = s.changeTravel(ctx, old.ID, old.Revision, "amiya:cmi", "cmi-remove", func(p *TravelPoint) {
			p.Removed = true
			p.State = "HIDDEN"
			p.Image = ""
		})
		if err != nil {
			return err
		}
	}
	for _, item := range snapshot {
		old := versions[item.ID]
		if old.CMI && !old.Removed && old.Pose == item.Pose {
			continue
		}
		if old.CMI && !old.Removed && old.Pose.sameCMISite(item.Pose) {
			_, err = s.changeTravel(ctx, item.ID, old.Revision, "amiya:cmi", "cmi-precision", func(p *TravelPoint) {
				p.Pose = item.Pose
			})
			if err != nil {
				return err
			}
			continue
		}
		_, err = s.changeTravel(ctx, item.ID, old.Revision, "amiya:cmi", "cmi-sync", func(p *TravelPoint) {
			if p.Revision == 0 {
				p.Name = strings.TrimPrefix(item.ID, "wt_")
				p.Group = "PUBLIC"
			}
			p.CMI = true
			p.Removed = false
			p.Pose = item.Pose
			p.State = "HIDDEN"
			p.Image = ""
		})
		if err != nil {
			return err
		}
	}
	return nil
}
