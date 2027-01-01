// Package gamequeue owns one cluster's capacity. All times are Unix milliseconds.
package gamequeue

import (
	"errors"
	"slices"
	"sort"
	"strings"
)

const (
	Whitelist  = "whitelist"
	Registered = "registered"
	Home       = "amiya"
	Arena      = "login"
	Industry   = "mek"
	Dungeon    = "odyssey"
	Waiting    = "WAITING"
	Offered    = "OFFERED"
	Joining    = "JOINING"
	Online     = "ONLINE"
	Grace      = "GRACE"
)

var Nodes = []string{Home, Arena, Industry, Dungeon}
var ErrInvalid = errors.New("invalid admission operation")
var ErrConflict = errors.New("stale admission operation")

type Rules struct {
	AccessMode                                                   string
	Total, Warzone, Research                                     int
	Rate, Parallel                                               int
	KeepQueue, Skip, Offer, Reconnect, Unknown, Transfer, Reopen int
	Paused                                                       bool
	Modes                                                        map[string]string
}

func Defaults() Rules {
	return Rules{Whitelist, 60, 40, 10, 2, 4, 60, 15, 45, 120, 30, 20, 120, false, map[string]string{Home: "open", Arena: "open", Industry: "open", Dungeon: "open"}}
}
func (r Rules) Valid() bool {
	if r.AccessMode != Whitelist && r.AccessMode != Registered {
		return false
	}
	if r.Total < 1 || r.Total > 2000 || r.Warzone < 1 || r.Warzone > 2000 || r.Research < 1 || r.Research > 2000 || r.Rate < 1 || r.Rate > 100 || r.Parallel < 1 || r.Parallel > 200 || r.Skip < 8 || r.Skip >= r.KeepQueue || r.Offer < 10 || r.Transfer < 16 || len(r.Modes) != 4 {
		return false
	}
	for _, n := range []int{r.KeepQueue, r.Offer, r.Reconnect, r.Unknown, r.Transfer, r.Reopen} {
		if n < 1 || n > 1800 {
			return false
		}
	}
	for _, n := range Nodes {
		if !slices.Contains([]string{"open", "paused", "return", "closed"}, r.Modes[n]) {
			return false
		}
	}
	return true
}

type Grant struct {
	Name                     string
	Total, Warzone, Research bool
	Until                    int64
	Reason                   string
}
type Player struct {
	ID, Name, Phase                                         string
	Seq, Since, Seen, Until, OfferedAt                      int64
	Node, Target                                            string
	DungeonSource                                           string
	InFlight, Armed                                         bool
	Loaded                                                  bool
	Conn, Watch, Trip                                       string
	Deadline, Missing, Leave, Match, ResumeUntil, KeepUntil int64
	Fallback                                                string
}
type Audit struct {
	At                             int64
	Actor, Action, Subject, Reason string
}
type State struct {
	Policy                                    Rules
	Players                                   map[string]*Player
	Grants                                    map[string]Grant
	Revision, Sequence, Epoch, Sync, LastSync int64
	Releases                                  []int64
	Instance                                  string
	Healthy                                   map[string]bool
	Pulse                                     map[string]int64
	Maint                                     bool
	Audit                                     []Audit
}
type Presence struct{ ID, Conn, Node string }

// Samples are optional gateway observations, never part of the durable queue snapshot.
type NetworkSample struct {
	ID, Name string `json:"-"`
	Ping     int
	Peer     string
}
type Request struct {
	Samples                                                   map[string]NetworkSample `json:",omitempty"`
	Op, Instance, ID, Name, Conn, Watch, Target, Trip, Reason string
	Epoch, Seq                                                int64
	Healthy                                                   map[string]bool
	Maint                                                     bool
	Live                                                      []Presence
	Ready                                                     []string
	Matches                                                   map[string]int
}
type Result struct {
	NetworkEnabled  bool `json:",omitempty"`
	State           string
	Target, Reason  string
	Ahead           int
	Wait, Remaining int64
	Modes           map[string]Mode
}
type Mode struct {
	Status      string
	Used, Limit int
}

func New() *State {
	return &State{Policy: Defaults(), Revision: 1, Players: map[string]*Player{}, Grants: map[string]Grant{}, Pulse: map[string]int64{}, Healthy: map[string]bool{}}
}
func answer(code string) Result { return Result{State: code} }
func ttl(n int) int64           { return int64(n) * 1000 }
func (s *State) exempt(id, n string, now int64) bool {
	g, ok := s.Grants[id]
	if !ok || g.Until > 0 && g.Until <= now {
		return false
	}
	switch n {
	case "":
		return g.Total
	case Arena:
		return g.Warzone
	case Industry:
		return g.Research
	}
	return false
}
func (s *State) Used(n string, now int64) int {
	count := 0
	for _, p := range s.Players {
		if p.Phase == Waiting || s.exempt(p.ID, n, now) {
			continue
		}
		if n == "" || p.Node == n || p.Target == n {
			count++
		}
	}
	return count
}
func (s *State) fresh(now int64) bool { return s.LastSync > 0 && now-s.LastSync < 15000 && !s.Maint }
func (s *State) available(n string, now int64, returning bool) string {
	mode := s.Policy.Modes[n]
	if mode == "closed" {
		return "CLOSED"
	}
	if !s.fresh(now) || !s.Healthy[n] || mode != "open" && !(returning && mode == "return") {
		return "OFFLINE"
	}
	if (n == Industry || n == Arena) && now-s.Pulse[n] > 8000 {
		return "OFFLINE"
	}
	return "OPEN"
}
func (s *State) Modes(now int64) map[string]Mode {
	m := map[string]Mode{}
	for n, limit := range map[string]int{Arena: s.Policy.Warzone, Industry: s.Policy.Research} {
		v := Mode{Status: s.available(n, now, false), Used: s.Used(n, now), Limit: limit}
		if v.Status == "OPEN" && v.Used >= v.Limit {
			v.Status = "FULL"
		}
		m[n] = v
	}
	return m
}
func (s *State) eligible(p *Player, n string, now int64, returning bool) string {
	if state := s.available(n, now, returning); state != "OPEN" {
		return state
	}
	if n == Arena || n == Industry {
		if p.Node == n || p.Target == n || s.exempt(p.ID, n, now) {
			return "OPEN"
		}
		// Availability above already accounted for return-only mode. Modes reports
		// availability for new trips, so use only its capacity figures here.
		if mode := s.Modes(now)[n]; mode.Used >= mode.Limit {
			return "FULL"
		}
	}
	return "OPEN"
}
func (s *State) List() []*Player {
	list := make([]*Player, 0, len(s.Players))
	for _, p := range s.Players {
		list = append(list, p)
	}
	sort.Slice(list, func(i, j int) bool { return list[i].Seq < list[j].Seq })
	return list
}
func (s *State) status(p *Player, now int64) Result {
	r := Result{State: p.Phase, Target: p.Target, Reason: p.Fallback, Wait: max(0, now-p.Since) / 1000, Remaining: max(0, p.Until-now) / 1000}
	if p.Phase == Waiting {
		for _, b := range s.Players {
			if b.Phase == Waiting && b.Seq < p.Seq && !s.exempt(b.ID, "", now) {
				r.Ahead++
			}
		}
		if !s.fresh(now) || s.Policy.Paused || s.available(Home, now, false) != "OPEN" {
			r.State = "PAUSED"
		}
	}
	return r
}
func (s *State) Watcher(key string) *Player {
	if key != "" {
		for _, p := range s.Players {
			if p.Watch == key {
				return p
			}
		}
	}
	return nil
}
func (s *State) watch(key string, now int64, cancel bool) Result {
	p := s.Watcher(key)
	if p == nil || p.Phase != Waiting && p.Phase != Offered {
		return answer("EXPIRED")
	}
	if cancel {
		delete(s.Players, p.ID)
		return answer("CANCELLED")
	}
	p.Seen = now
	p.KeepUntil = 0
	return s.status(p, now)
}
func (s *State) expire(now int64) {
	for id, p := range s.Players {
		switch p.Phase {
		case Waiting:
			if s.fresh(now) && now > max(p.Seen+ttl(s.Policy.KeepQueue), p.KeepUntil) {
				delete(s.Players, id)
			}
		case Offered:
			if now >= p.Until {
				if !s.fresh(now) {
					p.Phase = Waiting
					p.KeepUntil = now + ttl(s.Policy.KeepQueue)
					p.Until = 0
				} else {
					delete(s.Players, id)
				}
			}
		case Grace:
			if now >= p.Until {
				delete(s.Players, id)
			} else if p.Match <= now {
				p.Node = ""
			}
		case Online:
			if p.Target != "" && now >= p.Deadline {
				p.Target = ""
				p.Trip = ""
				p.InFlight = false
				p.Armed = false
			}
		}
	}
}
func (s *State) grant(now int64) {
	if !s.fresh(now) || s.Policy.Paused || s.available(Home, now, false) != "OPEN" {
		return
	}
	// A rolling second works even when several releases happen in a single proxy heartbeat.
	for len(s.Releases) > 0 && now-s.Releases[0] >= 1000 {
		s.Releases = s.Releases[1:]
	}
	used := s.Used("", now)
	loading := 0
	for _, p := range s.Players {
		if !s.exempt(p.ID, "", now) && (p.Phase == Offered || p.Phase == Joining || p.Phase == Online && !p.Loaded) {
			loading++
		}
	}
	for _, p := range s.List() {
		if p.Phase != Waiting || now-p.Seen > ttl(s.Policy.Skip) {
			continue
		}
		if !s.exempt(p.ID, "", now) {
			if used >= s.Policy.Total || loading >= s.Policy.Parallel || len(s.Releases) >= s.Policy.Rate {
				continue
			}
			used++
			loading++
			s.Releases = append(s.Releases, now)
		}
		p.Phase = Offered
		p.OfferedAt = now
		p.Until = now + ttl(s.Policy.Offer)
	}
}

// Decide is called only after Velocity's successful online-mode authentication.
func (s *State) Decide(q Request, now int64) Result {
	if q.Instance != s.Instance || !s.fresh(now) {
		return answer("OFFLINE")
	}
	p := s.Players[q.ID]
	if p != nil && (p.Phase == Online || p.Phase == Joining) {
		if p.Conn == q.Conn {
			return s.status(p, now)
		}
		return answer("DUPLICATE")
	}
	if other := s.Watcher(q.Watch); other != nil && other.ID != q.ID {
		return answer("INVALID")
	}
	if p == nil {
		if s.available(Home, now, false) != "OPEN" {
			return answer("OFFLINE")
		}
		s.Sequence++
		p = &Player{ID: q.ID, Name: q.Name, Seq: s.Sequence, Since: now, Phase: Waiting}
		s.Players[q.ID] = p
	}
	p.Seen = now
	p.Name = q.Name
	if p.Phase == Waiting || p.Phase == Offered {
		if q.Watch == "" && p.Watch != "" {
			return answer("UPDATE")
		}
		p.Watch = q.Watch
		p.KeepUntil = 0
		s.grant(now)
		if p.Phase == Waiting {
			if q.Watch == "" {
				delete(s.Players, q.ID)
				return answer("UPDATE")
			}
			return s.status(p, now)
		}
	}
	preferred := strings.ToLower(q.Target)
	// A reconnect starts on the entry node. Its PVE ticket controls any later resume.
	if preferred == Dungeon || !slices.Contains(Nodes, preferred) {
		preferred = Home
	}
	if p.Phase == Grace && p.Node == Arena && p.Match > now {
		preferred = Arena
	}
	target := preferred
	reason := s.eligible(p, preferred, now, p.Phase == Grace)
	if reason != "OPEN" {
		if s.available(Home, now, p.Phase == Grace) != "OPEN" {
			if p.Phase == Offered {
				p.Phase = Waiting
				p.Until = 0
				return s.status(p, now)
			}
			return answer("OFFLINE")
		}
		target = Home
		p.Fallback = preferred + "." + reason
	} else {
		p.Fallback = ""
	}
	if p.Phase == Grace {
		if p.Match > now && target != Arena {
			p.Match = 0
		}
		p.ResumeUntil = p.Until
	}
	p.Phase = Joining
	p.Conn = q.Conn
	p.Target = target
	p.Node = ""
	p.Until = now + 60000
	p.Missing = 0
	p.Watch = ""
	p.Loaded = false
	return s.status(p, now)
}
func (s *State) authorize(q Request, now int64) Result {
	p := s.Players[q.ID]
	if p == nil || q.Instance != s.Instance || p.Conn != q.Conn || !s.fresh(now) {
		return answer("DENY")
	}
	n := q.Target
	if !slices.Contains(Nodes, n) {
		return answer("DENY")
	}
	if p.Phase == Joining {
		if n == Dungeon {
			return answer("DENY")
		}
		if n != p.Target && n != Home {
			return answer("DENY")
		}
		if n != p.Target {
			p.Fallback = p.Target + ".OFFLINE"
		}
		if s.available(n, now, p.ResumeUntil > 0 || n == Home && p.Fallback != "") != "OPEN" {
			if n != Home && s.available(Home, now, true) == "OPEN" {
				p.Target = Home
				p.Fallback = n + ".OFFLINE"
				return Result{State: "HOME", Target: Home, Reason: p.Fallback}
			}
			return answer("DENY")
		}
		p.Target = n
		return answer("ALLOW")
	}
	if p.Phase != Online {
		return answer("DENY")
	}
	if n == p.Node {
		return answer("ALLOW")
	}
	// Only a gateway-confirmed round trip can return without a new menu reservation.
	returning := p.Node == Dungeon && n == p.DungeonSource
	if p.Node == Dungeon && p.DungeonSource != "" && !returning {
		return answer("DENY")
	}
	if (n == Arena || n == Industry) && !returning && (p.Target != n || p.Trip == "" || !p.Armed || p.Deadline <= now) {
		return answer("DENY")
	}
	if s.eligible(p, n, now, n == Home || returning) != "OPEN" {
		return answer("DENY")
	}
	if p.InFlight && p.Target != n {
		return answer("DENY")
	}
	p.Target = n
	p.InFlight = true
	p.Deadline = now + 60000
	return answer("ALLOW")
}
func (s *State) Node(node string, q Request, now int64) Result {
	s.expire(now)
	if q.Op == "pulse" {
		s.Pulse[node] = now
		for _, id := range q.Ready {
			if p := s.Players[id]; p != nil && p.Phase == Online && p.Node == node {
				p.Loaded = true
			}
		}
		if node == Arena {
			for id, p := range s.Players {
				if p.Node != node {
					continue
				}
				if left := q.Matches[id]; left > 0 {
					p.Match = now + ttl(min(left, 120))
				} else if p.Phase == Online {
					p.Match = 0
				} else if p.Phase == Grace {
					p.Match = 0
					p.Node = ""
				}
			}
		}
		return Result{State: "OK", Modes: s.Modes(now)}
	}
	p := s.Players[q.ID]
	if p == nil || p.Phase != Online || p.Node != node {
		return answer("DENY")
	}
	switch q.Op {
	case "leave":
		p.Leave = now + 8000
		return answer("OK")
	case "commit":
		if p.Trip == "" || p.Trip != q.Trip || p.Target != q.Target || p.InFlight || p.Deadline <= now || s.available(q.Target, now, q.Target == Home) != "OPEN" {
			return answer("DENY")
		}
		p.Armed = true
		return answer("ALLOW")
	case "cancel":
		if p.Trip == q.Trip && !p.InFlight {
			p.Target = ""
			p.Trip = ""
		}
		return answer("OK")
	case "reserve":
		if q.Trip == "" || !(node == Home && (q.Target == Arena || q.Target == Industry) || node != Home && q.Target == Home) {
			return answer("DENY")
		}
		if p.Target != "" {
			if p.Trip == q.Trip && p.Target == q.Target {
				return answer("ALLOW")
			}
			return answer("BUSY")
		}
		if state := s.eligible(p, q.Target, now, q.Target == Home); state != "OPEN" {
			return Result{State: state, Modes: s.Modes(now)}
		}
		p.Target = q.Target
		p.Armed = false
		p.Trip = q.Trip
		p.Deadline = now + ttl(s.Policy.Transfer)
		return answer("ALLOW")
	}
	return answer("DENY")
}
