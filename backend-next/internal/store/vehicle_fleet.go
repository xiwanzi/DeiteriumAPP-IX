package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

var vehicleUUID = regexp.MustCompile("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
var vehicleField = regexp.MustCompile("^[a-zA-Z0-9._-]{1,96}$")
var vehicleCatalogID = regexp.MustCompile("^[0-9a-f]{64}$")
var vehicleModel = regexp.MustCompile("^[a-z0-9._-]+:[a-z0-9._/-]+$")

type Vehicle struct {
	ID        string             `json:"id"`
	Version   string             `json:"version"`
	Owner     string             `json:"owner"`
	Player    string             `json:"player"`
	Plate     string             `json:"plate"`
	Model     string             `json:"model"`
	Label     string             `json:"label"`
	State     string             `json:"state"`
	Dimension string             `json:"dimension"`
	X         int                `json:"x"`
	Y         int                `json:"y"`
	Z         int                `json:"z"`
	Located   int64              `json:"located"`
	Health    int                `json:"health"`
	NoKey     bool               `json:"noKey"`
	Catalog   string             `json:"catalog"`
	Values    map[string]float64 `json:"values"`
}
type VehicleItem struct {
	Vehicle
	Node    string `json:"node"`
	World   string `json:"world"`
	Seen    int64  `json:"seen"`
	Updated int64  `json:"updated"`
	Pending string `json:"pending"`
}
type VehicleControl struct {
	Key   string  `json:"key"`
	Group string  `json:"group"`
	Label string  `json:"label"`
	Unit  string  `json:"unit"`
	Min   float64 `json:"min"`
	Max   float64 `json:"max"`
	Base  float64 `json:"base"`
	Step  float64 `json:"step"`
}
type VehicleCatalog struct {
	ID       string           `json:"id"`
	Controls []VehicleControl `json:"controls"`
}
type VehicleEvent struct {
	ID      string `json:"id"`
	Vehicle string `json:"vehicle"`
	Kind    string `json:"kind"`
	Actor   string `json:"actor"`
	Note    string `json:"note"`
	At      int64  `json:"at"`
}
type VehicleReceipt struct {
	ID      string `json:"id"`
	OK      bool   `json:"ok"`
	Message string `json:"message"`
}
type VehicleExchange struct {
	World    string           `json:"world"`
	Cars     []Vehicle        `json:"cars"`
	Events   []VehicleEvent   `json:"events"`
	Catalogs []VehicleCatalog `json:"catalogs"`
	Receipts []VehicleReceipt `json:"receipts"`
}
type VehicleOperation struct {
	Recipient    string             `json:"recipient,omitempty"`
	ConfirmOwner string             `json:"confirmOwner,omitempty"`
	ConfirmPlate string             `json:"confirmPlate,omitempty"`
	Verified     bool               `json:"verified,omitempty"`
	ID           string             `json:"id"`
	Version      string             `json:"version"`
	Action       string             `json:"action"`
	Reason       string             `json:"reason"`
	Changes      map[string]float64 `json:"changes"`
}
type VehicleJob struct {
	VehicleOperation
	Vehicle string `json:"vehicle"`
	Owner   string `json:"owner"`
	Actor   string `json:"actor"`
}
type VehicleLog struct {
	ID      string             `json:"id"`
	Actor   string             `json:"actor"`
	Kind    string             `json:"kind"`
	Reason  string             `json:"reason"`
	Stage   string             `json:"stage"`
	Message string             `json:"message"`
	Created int64              `json:"created"`
	Updated int64              `json:"updated"`
	Changes map[string]float64 `json:"changes,omitempty"`
}
type VehicleDetail struct {
	VehicleItem
	Controls []VehicleControl `json:"controls"`
	History  []VehicleLog     `json:"history"`
}

func validCarString(s string, n int) bool {
	return utf8.RuneCountInString(s) <= n && strings.IndexFunc(s, unicode.IsControl) < 0
}
func validCarState(s string) bool {
	switch s {
	case "parked", "busy", "stored", "unloaded", "missing", "unknown", "retired":
		return true
	}
	return false
}
func plateKey(s string) string {
	return strings.ToUpper(strings.NewReplacer("·", "", "-", "", " ", "").Replace(s))
}
func (e VehicleExchange) valid() bool {
	if !vehicleUUID.MatchString(e.World) || len(e.Cars) > 48 || len(e.Events) > 80 || len(e.Receipts) > 12 || len(e.Catalogs) > 8 {
		return false
	}
	retired := map[string]string{}
	for _, ev := range e.Events {
		if ev.Kind == "retired" && ev.Note != "" {
			retired[ev.Vehicle] = ev.ID
		}
	}
	seen := map[string]bool{}
	for _, v := range e.Cars {
		if seen[v.ID] || v.State == "retired" && retired[v.ID] != v.Version {
			return false
		}
		seen[v.ID] = true
		if !vehicleUUID.MatchString(v.ID) || !vehicleUUID.MatchString(v.Version) || v.Owner != "" && !vehicleUUID.MatchString(v.Owner) || !validCarString(v.Player, 80) || !validCarString(v.Plate, 48) || !validCarString(v.Label, 100) || len(v.Model) > 160 || !vehicleModel.MatchString(v.Model) || !validCarState(v.State) || len(v.Dimension) > 180 || v.Located < 0 || v.Health < 0 || v.Health > 100 || v.Catalog != "" && !vehicleCatalogID.MatchString(v.Catalog) || len(v.Values) > 128 {
			return false
		}
		for k, x := range v.Values {
			if !vehicleField.MatchString(k) || !carFinite(x) {
				return false
			}
		}
	}
	for _, v := range e.Catalogs {
		if !vehicleCatalogID.MatchString(v.ID) || len(v.Controls) == 0 || len(v.Controls) > 128 {
			return false
		}
		keys := map[string]bool{}
		for _, f := range v.Controls {
			if !vehicleField.MatchString(f.Key) || keys[f.Key] || !validCarString(f.Label, 96) || !validCarString(f.Group, 64) || !validCarString(f.Unit, 40) || !carFinite(f.Min) || !carFinite(f.Max) || !carFinite(f.Base) || !carFinite(f.Step) || f.Min > f.Base || f.Base > f.Max || f.Step <= 0 {
				return false
			}
			keys[f.Key] = true
		}
	}
	for _, v := range e.Events {
		if !vehicleUUID.MatchString(v.ID) || !vehicleUUID.MatchString(v.Vehicle) || !validCarString(v.Actor, 128) || !validCarString(v.Note, 512) || v.At <= 0 {
			return false
		}
		switch v.Kind {
		case "retired", "claim", "transfer", "service", "registered", "issued", "delivered", "packed", "returned", "repair", "plate", "wreck", "missing", "changed", "recovered":
		default:
			return false
		}
	}
	for _, v := range e.Receipts {
		if !vehicleUUID.MatchString(v.ID) || !validCarString(v.Message, 512) {
			return false
		}
	}
	return true
}
func carFinite(x float64) bool                   { return !math.IsNaN(x) && !math.IsInf(x, 0) && math.Abs(x) <= 1e15 }
func vehicleScope(node, world, id string) string { return node + "/" + world + "/" + id }

// A command is claimed once. Repeating an exchange can replay observations and acknowledgements,
// but never makes an uncertain key issuance runnable again.
func (s *Store) ExchangeVehicles(ctx context.Context, node string, in VehicleExchange) ([]VehicleJob, error) {
	if !in.valid() {
		return nil, ErrSocialInvalid
	}
	now := time.Now().UnixMilli()
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "INSERT INTO vehicle_nodes(node_id,world_id,seen_ms) VALUES(?,?,?) ON DUPLICATE KEY UPDATE seen_ms=VALUES(seen_ms)", node, in.World, now); err != nil {
		return nil, err
	}
	for _, c := range in.Catalogs {
		data, _ := json.Marshal(c.Controls)
		if _, err = tx.ExecContext(ctx, "INSERT INTO vehicle_catalog(node_id,world_id,catalog_id,definition) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE definition=VALUES(definition)", node, in.World, c.ID, data); err != nil {
			return nil, err
		}
	}
	// Batch the hot path. The identity (node, world, vehicle) is stable.
	// Keep status last: MySQL evaluates single-row assignments left-to-right.
	// A replay, even from a restored older world, cannot resurrect a tombstone.
	if len(in.Cars) > 0 {
		args := make([]any, 0, len(in.Cars)*15)
		for _, v := range in.Cars {
			data, _ := json.Marshal(v)
			args = append(args, vehicleScope(node, in.World, v.ID), node, in.World, v.ID, v.Owner, v.Player, v.Plate, plateKey(v.Plate), v.Model, v.Label, v.State, v.Version, v.Catalog, data, now)
		}
		rows := strings.TrimSuffix(strings.Repeat("(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?),", len(in.Cars)), ",")
		_, err = tx.ExecContext(ctx, `INSERT INTO vehicle_fleet(scope_id,node_id,world_id,vehicle_id,owner_id,owner_name,plate,plate_key,model,label,status,version_id,catalog_id,state_json,updated_ms)
 VALUES `+rows+` ON DUPLICATE KEY UPDATE
 owner_id=IF(status='retired',owner_id,VALUES(owner_id)),
 owner_name=IF(status='retired',owner_name,VALUES(owner_name)),
 plate=IF(status='retired',plate,VALUES(plate)),
 plate_key=IF(status='retired',plate_key,VALUES(plate_key)),
 model=IF(status='retired',model,VALUES(model)),
 label=IF(status='retired',label,VALUES(label)),
 version_id=IF(status='retired',version_id,VALUES(version_id)),
 catalog_id=IF(status='retired',catalog_id,VALUES(catalog_id)),
 state_json=IF(status='retired',state_json,VALUES(state_json)),
 updated_ms=IF(status='retired',updated_ms,VALUES(updated_ms)),
 status=IF(status='retired',status,VALUES(status))`, args...)
		if err != nil {
			return nil, err
		}
	}
	if len(in.Events) > 0 {
		args := make([]any, 0, len(in.Events)*9)
		for _, v := range in.Events {
			args = append(args, v.ID, vehicleScope(node, in.World, v.Vehicle), node, in.World, v.Actor, v.Kind, v.Note, v.At, now)
		}
		rows := strings.TrimSuffix(strings.Repeat("(?,?,?,?,?,?,'','{}','EVENT',?,?,?),", len(in.Events)), ",")
		_, err = tx.ExecContext(ctx, `INSERT INTO vehicle_activity(request_id,scope_id,node_id,world_id,actor_id,kind,reason,payload,stage,message,created_ms,changed_ms)
 VALUES `+rows+` ON DUPLICATE KEY UPDATE request_id=request_id`, args...)
		if err != nil {
			return nil, err
		}
	}
	for _, v := range in.Receipts {
		stage := "FAILED"
		if v.OK {
			stage = "DONE"
		}
		if _, err = tx.ExecContext(ctx, `UPDATE vehicle_activity SET stage=?,message=?,changed_ms=?,active_scope=NULL WHERE request_id=? AND node_id=? AND world_id=? AND stage='CLAIMED'`, stage, v.Message, now, v.ID, node, in.World); err != nil {
			return nil, err
		}
	}
	if _, err = tx.ExecContext(ctx, `UPDATE vehicle_activity SET stage='EXPIRED',active_scope=NULL,changed_ms=?,message='等待节点超时，未执行' WHERE node_id=? AND world_id=? AND ((stage='QUEUED' AND created_ms<?) OR (stage='WAIT_LOAD' AND created_ms<?))`, now, node, in.World, now-60000, now-86400000); err != nil {
		return nil, err
	}
	rows, err := tx.QueryContext(ctx, `SELECT a.payload,a.stage,f.version_id FROM vehicle_activity a
        JOIN vehicle_fleet f ON f.scope_id=a.scope_id
        WHERE a.node_id=? AND a.world_id=? AND (a.stage='QUEUED' OR (a.stage='WAIT_LOAD' AND f.status<>'unloaded'))
        ORDER BY a.seq LIMIT 4 FOR UPDATE`, node, in.World)
	if err != nil {
		return nil, err
	}
	jobs := []VehicleJob{}
	for rows.Next() {
		var raw []byte
		var j VehicleJob
		var phase, newVersion string
		if err = rows.Scan(&raw, &phase, &newVersion); err != nil {
			rows.Close()
			return nil, err
		}
		if err = json.Unmarshal(raw, &j); err != nil {
			rows.Close()
			return nil, err
		}
		// Deferred packing alone crosses an unload boundary. The original owner and UUID remain pinned.
		// The game rechecks the owner, live version, engine, seats and open cargo before storing.
		if phase == "WAIT_LOAD" && j.Action == "pack" {
			j.Version = newVersion
		}
		jobs = append(jobs, j)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return nil, err
	}
	for _, job := range jobs {
		if _, err = tx.ExecContext(ctx, "UPDATE vehicle_activity SET stage='CLAIMED',changed_ms=? WHERE request_id=? AND stage IN ('QUEUED','WAIT_LOAD')", now, job.ID); err != nil {
			return nil, err
		}
	}
	return jobs, tx.Commit()
}

const carColumns = ` SELECT f.node_id,f.world_id,n.seen_ms,f.updated_ms,f.state_json,COALESCE(a.request_id,'')
FROM vehicle_fleet f JOIN vehicle_nodes n ON n.node_id=f.node_id AND n.world_id=f.world_id
LEFT JOIN vehicle_activity a ON a.active_scope=f.scope_id `

func scanCar(row interface{ Scan(...any) error }) (VehicleItem, error) {
	var item VehicleItem
	var raw []byte
	err := row.Scan(&item.Node, &item.World, &item.Seen, &item.Updated, &raw, &item.Pending)
	if err == nil {
		err = json.Unmarshal(raw, &item.Vehicle)
	}
	return item, err
}

func (s *Store) Vehicles(ctx context.Context, q, state string, offset int) ([]VehicleItem, error) {
	if !validCarString(q, 100) || state != "" && state != "unowned" && state != "review" && !validCarState(state) || offset < 0 || offset > 100000 {
		return nil, ErrSocialInvalid
	}
	where := " WHERE 1=1 "
	args := []any{}
	switch state {
	case "":
		where += " AND f.status<>'retired'"
	case "unowned":
		where += " AND f.owner_id='' AND f.status<>'retired'"
	case "review":
		where += " AND (f.status='missing' OR (f.owner_id='' AND f.status='unloaded'))"
	default:
		where += " AND f.status=?"
		args = append(args, state)
	}
	if q = strings.TrimSpace(q); q != "" {
		where += ` AND (f.owner_id=? OR f.vehicle_id=? OR LOCATE(LOWER(?),LOWER(f.owner_name))>0 OR LOCATE(LOWER(?),LOWER(f.label))>0 OR LOCATE(LOWER(?),LOWER(f.model))>0 OR (?<>'' AND LOCATE(?, f.plate_key)>0))`
		pk := plateKey(q)
		args = append(args, q, q, q, q, q, pk, pk)
	}
	rows, err := s.DB.QueryContext(ctx, carColumns+where+" ORDER BY f.updated_ms DESC,f.scope_id DESC LIMIT 31 OFFSET ?", append(args, offset)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []VehicleItem{}
	for rows.Next() {
		v, e := scanCar(rows)
		if e != nil {
			return nil, e
		}
		v.Values = nil
		items = append(items, v)
	}
	return items, rows.Err()
}

// VehicleLocation is the observed node snapshot, with no parameter catalog or activity query.
func (s *Store) VehicleLocation(ctx context.Context, node, world, id string) (VehicleItem, error) {
	if !vehicleUUID.MatchString(world) || !vehicleUUID.MatchString(id) {
		return VehicleItem{}, ErrSocialInvalid
	}
	item, err := scanCar(s.DB.QueryRowContext(ctx, carColumns+" WHERE f.scope_id=?", vehicleScope(node, world, id)))
	item.Values = nil
	return item, err
}

func vehicleDefs(ctx context.Context, q interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}, v VehicleItem) ([]VehicleControl, error) {
	var raw []byte
	list := []VehicleControl{}
	if v.Catalog == "" {
		return list, nil
	}
	err := q.QueryRowContext(ctx, "SELECT definition FROM vehicle_catalog WHERE node_id=? AND world_id=? AND catalog_id=?", v.Node, v.World, v.Catalog).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return list, nil
	}
	if err == nil {
		err = json.Unmarshal(raw, &list)
	}
	return list, err
}
func (s *Store) VehicleDetail(ctx context.Context, node, world, id string, offset int) (VehicleDetail, error) {
	var out VehicleDetail
	if !vehicleUUID.MatchString(world) || !vehicleUUID.MatchString(id) || offset < 0 || offset > 100000 {
		return out, ErrSocialInvalid
	}
	scope := vehicleScope(node, world, id)
	v, err := scanCar(s.DB.QueryRowContext(ctx, carColumns+" WHERE f.scope_id=?", scope))
	if err != nil {
		return out, err
	}
	out.VehicleItem = v
	if out.Controls, err = vehicleDefs(ctx, s.DB, v); err != nil {
		return out, err
	}
	out.History = []VehicleLog{}
	rows, err := s.DB.QueryContext(ctx, `SELECT request_id,actor_id,kind,reason,stage,message,created_ms,changed_ms,payload FROM vehicle_activity WHERE scope_id=? ORDER BY seq DESC LIMIT 31 OFFSET ?`, scope, offset)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var h VehicleLog
		var b []byte
		if err = rows.Scan(&h.ID, &h.Actor, &h.Kind, &h.Reason, &h.Stage, &h.Message, &h.Created, &h.Updated, &b); err != nil {
			return out, err
		}
		if h.Stage == "CLAIMED" && time.Now().UnixMilli()-h.Updated > 90000 {
			h.Stage = "VERIFY"
		}
		if h.Kind == "tune" {
			var job VehicleJob
			if e := json.Unmarshal(b, &job); e != nil {
				return out, e
			}
			h.Changes = job.Changes
		}
		out.History = append(out.History, h)
	}
	return out, rows.Err()
}

func (s *Store) QueueVehicle(ctx context.Context, actor, node, world, id string, cmd VehicleOperation) (string, error) {
	cmd.Reason = strings.TrimSpace(cmd.Reason)
	if !vehicleUUID.MatchString(world) || !vehicleUUID.MatchString(id) || !vehicleUUID.MatchString(cmd.ID) || !vehicleUUID.MatchString(cmd.Version) || cmd.Reason == "" || !validCarString(cmd.Reason, 300) || len(cmd.Changes) > 128 {
		return "", ErrSocialInvalid
	}
	assignment := cmd.Action == "claim" || cmd.Action == "transfer"
	disposal := cmd.Action == "dispose"
	storedRemoval := cmd.Action == "retire_stored"
	retirement := storedRemoval || cmd.Action == "archive" || cmd.Action == "remove" || disposal
	if assignment != (cmd.Recipient != "") || assignment && !vehicleUUID.MatchString(cmd.Recipient) ||
		(retirement || cmd.Action == "transfer") != (cmd.ConfirmPlate != "") ||
		disposal != (cmd.ConfirmOwner != "") || disposal && !vehicleUUID.MatchString(cmd.ConfirmOwner) ||
		!validCarString(cmd.ConfirmPlate, 48) || cmd.Verified != (cmd.Action == "archive" || disposal || storedRemoval) {
		return "", ErrSocialInvalid
	}
	if (!assignment && !retirement && cmd.Action != "pack" && cmd.Action != "key" && cmd.Action != "tune") || (cmd.Action == "tune") != (len(cmd.Changes) > 0) {
		return "", ErrSocialInvalid
	}
	scope := vehicleScope(node, world, id)
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	var current []byte
	if err = tx.QueryRowContext(ctx, "SELECT state_json FROM vehicle_fleet WHERE scope_id=? FOR UPDATE", scope).Scan(&current); err != nil {
		return "", err
	}
	item := VehicleItem{Node: node, World: world}
	if err = json.Unmarshal(current, &item.Vehicle); err != nil {
		return "", err
	}
	var oldScope, stage string
	var previous []byte
	err = tx.QueryRowContext(ctx, "SELECT scope_id,stage,payload FROM vehicle_activity WHERE request_id=?", cmd.ID).Scan(&oldScope, &stage, &previous)
	if err == nil {
		var j VehicleJob
		if json.Unmarshal(previous, &j) != nil || oldScope != scope || j.Actor != actor || j.ID != cmd.ID {
			return "", ErrConflict
		}
		a, _ := json.Marshal(j.VehicleOperation)
		b, _ := json.Marshal(cmd)
		if string(a) != string(b) {
			return "", ErrConflict
		}
		return stage, nil
	} else if !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	var seen int64
	if err = tx.QueryRowContext(ctx, "SELECT seen_ms FROM vehicle_nodes WHERE node_id=? AND world_id=?", node, world).Scan(&seen); err != nil {
		return "", err
	}
	now := time.Now().UnixMilli()
	deferPack := cmd.Action == "pack" && item.State == "unloaded"
	ready := item.State == "parked" || item.State == "stored" && cmd.Action != "pack" || deferPack
	switch cmd.Action {
	case "dispose":
		ready = item.Owner != "" && item.Owner == cmd.ConfirmOwner && (item.State == "parked" || item.State == "stored") && item.Plate == cmd.ConfirmPlate
	case "archive":
		ready = item.Owner == "" && item.State == "unloaded" && item.Plate == cmd.ConfirmPlate
	case "retire_stored":
		ready = item.Owner == "" && item.State == "stored" && item.Plate == cmd.ConfirmPlate
	case "remove":
		ready = item.Owner == "" && item.State == "parked" && item.Plate == cmd.ConfirmPlate
	case "claim":
		ready = item.Owner == "" && item.State == "parked"
	case "transfer":
		ready = item.Owner != "" && item.Owner != cmd.Recipient && item.State == "parked" && item.Plate == cmd.ConfirmPlate
	default:
		ready = ready && item.Owner != ""
	}
	if now-seen > 30000 || item.Version != cmd.Version || !ready || cmd.Action == "key" && item.NoKey {
		return "", ErrConflict
	}
	if cmd.Action == "tune" {
		list, e := vehicleDefs(ctx, tx, item)
		if e != nil {
			return "", e
		}
		fields := map[string]VehicleControl{}
		for _, c := range list {
			fields[c.Key] = c
		}
		for k, x := range cmd.Changes {
			f, ok := fields[k]
			if !ok || !carFinite(x) || x < f.Min || x > f.Max {
				return "", ErrSocialInvalid
			}
		}
	}
	var active int
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM vehicle_activity WHERE active_scope=?", scope).Scan(&active); err != nil {
		return "", err
	}
	if active > 0 {
		return "", ErrConflict
	}
	stage = "QUEUED"
	if deferPack {
		stage = "WAIT_LOAD"
	}
	raw, err := json.Marshal(VehicleJob{cmd, id, item.Owner, actor})
	if err != nil {
		return "", err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO vehicle_activity(request_id,scope_id,node_id,world_id,actor_id,kind,reason,payload,stage,message,active_scope,created_ms,changed_ms) VALUES(?,?,?,?,?,?,?,?,?,'',?,?,?)`, cmd.ID, scope, node, world, actor, cmd.Action, cmd.Reason, raw, stage, scope, now, now)
	if err != nil {
		return "", err
	}
	return stage, tx.Commit()
}

// A lost receipt may only be closed by a human after checking the actual game state.
// The original operation stays in history, and cannot be re-issued with that ID.
func (s *Store) ReviewVehicle(ctx context.Context, actor, node, world, id, request, reason string) error {
	reason = strings.TrimSpace(reason)
	if !vehicleUUID.MatchString(world) || !vehicleUUID.MatchString(id) || !vehicleUUID.MatchString(request) || reason == "" || !validCarString(reason, 300) {
		return ErrSocialInvalid
	}
	now := time.Now().UnixMilli()
	result, err := s.DB.ExecContext(ctx, `UPDATE vehicle_activity SET stage=IF(stage='WAIT_LOAD','CANCELLED','REVIEWED'),message=?,changed_ms=?,active_scope=NULL WHERE scope_id=? AND request_id=? AND (stage='WAIT_LOAD' OR (stage='CLAIMED' AND changed_ms<?))`, fmt.Sprintf("核验人 %s · %s", actor, reason), now, vehicleScope(node, world, id), request, now-90000)
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err == nil && n == 0 {
		return ErrConflict
	}
	return err
}
