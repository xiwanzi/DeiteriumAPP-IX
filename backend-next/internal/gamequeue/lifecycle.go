package gamequeue

import (
	"maps"
	"slices"
)

func (s *State) drop(p *Player, reason string, now int64) {
	if p.Phase == Joining {
		if p.ResumeUntil > now {
			p.Phase = Grace
			p.Until = p.ResumeUntil
			p.Node = ""
			if p.Match > now && p.Target == Arena {
				p.Node = Arena
			}
			p.Target = ""
			p.Conn = ""
			return
		}
		delete(s.Players, p.ID)
		return
	}
	if p.Phase != Online {
		return
	}
	if p.Leave > now || reason == "quit" || reason == "kick" || reason == "revoked" || s.Maint {
		delete(s.Players, p.ID)
		return
	}
	keep := s.Policy.Reconnect
	if reason == "unknown" {
		keep = s.Policy.Unknown
	}
	p.Target = ""
	p.InFlight = false
	p.Trip = ""
	p.Phase = Grace
	p.Conn = ""
	p.Loaded = false
	p.Until = max(now+ttl(keep), p.Match)
	if p.Node != Arena || p.Match <= now {
		p.Node = ""
	}
}
func (s *State) SyncGateway(q Request, now int64) Result {
	if q.Instance != s.Instance {
		if q.Epoch <= s.Epoch {
			return answer("STALE")
		}
		s.Instance = q.Instance
		s.Epoch = q.Epoch
		s.Sync = 0
	}
	if q.Seq <= s.Sync {
		return answer("STALE")
	}
	gap := now - s.LastSync
	if s.LastSync > 0 && gap > 15000 {
		for _, p := range s.Players {
			if p.Phase == Waiting && s.LastSync-p.Seen <= ttl(s.Policy.KeepQueue) {
				p.KeepUntil = now + ttl(s.Policy.KeepQueue)
			}
		}
	}
	s.LastSync = now
	s.Sync = q.Seq
	s.Healthy = q.Healthy
	for _, p := range s.Players {
		if (q.Maint || gap > 15000) && p.Phase == Offered {
			p.Phase = Waiting
			p.Until = 0
		}
		if s.Maint && !q.Maint && p.Phase == Waiting {
			p.KeepUntil = now + ttl(s.Policy.Reopen)
		}
	}
	s.Maint = q.Maint
	s.expire(now)
	live := make(map[string]Presence, len(q.Live))
	for _, a := range q.Live {
		live[a.ID] = a
	}
	for id, p := range s.Players {
		if p.Phase != Online && p.Phase != Joining {
			continue
		}
		a, ok := live[id]
		if !ok || a.Conn != p.Conn {
			if p.Missing == 0 {
				p.Missing = now
			}
			if (p.Phase == Joining && now > p.Until) || (p.Phase == Online && now-p.Missing > 6000) {
				s.drop(p, "unknown", now)
			}
			continue
		}
		p.Missing = 0
		p.Seen = now
		if a.Node == "" {
			continue
		}
		// Bind the optional sample while the authenticated presence is being
		// reconciled. Only the request map is updated, never the queue record.
		if sample, ok := q.Samples[a.Conn]; ok {
			sample.ID, sample.Name = id, p.Name
			q.Samples[a.Conn] = sample
		}
		if p.Phase == Joining || a.Node != p.Node {
			p.DungeonSource = ""
			if p.Phase == Online && a.Node == Dungeon {
				p.DungeonSource = p.Node
			}
			p.Node = a.Node
			p.InFlight = false
			p.Phase = Online
			p.Target = ""
			p.Deadline = 0
			p.Trip = ""
			p.Leave = 0
			p.ResumeUntil = 0
			p.Match = 0
			p.Loaded = a.Node == Dungeon
			p.Until = now + 60000
		}
		if !p.Loaded && now > p.Until {
			p.Loaded = true
		}
	}
	s.grant(now)
	return answer("OK")
}
func (s *State) Gateway(q Request, now int64) Result {
	if q.Op == "sync" {
		return s.SyncGateway(q, now)
	}
	if q.Instance != s.Instance {
		return answer("STALE")
	}
	s.expire(now)
	switch q.Op {
	case "decide":
		return s.Decide(q, now)
	case "pre":
		return s.authorize(q, now)
	case "drop":
		if p := s.Players[q.ID]; p != nil && p.Conn == q.Conn {
			s.drop(p, q.Reason, now)
		}
		s.grant(now)
		return answer("OK")
	}
	return answer("DENY")
}
func (s *State) Watch(key string, now int64, cancel bool) Result {
	if s.fresh(now) {
		s.expire(now)
	}
	return s.watch(key, now, cancel)
}

type Edit struct {
	Action, ID, Reason string
	Revision           int64
	Rules              Rules
	Grant              Grant
}

func (s *State) Edit(e Edit, actor string, now int64) error {
	if e.Revision != s.Revision {
		return ErrConflict
	}
	if len(e.Reason) > 2048 {
		return ErrInvalid
	}
	switch e.Action {
	case "rules":
		if !e.Rules.Valid() {
			return ErrInvalid
		}
		s.Policy = e.Rules
		if e.Rules.Paused {
			for _, p := range s.Players {
				if p.Phase == Offered {
					p.Phase = Waiting
					p.Until = 0
				}
			}
		}
	case "grant":
		g := e.Grant
		if !g.Total && !g.Research && !g.Warzone || g.Until != 0 && g.Until <= now || len(g.Name) > 48 {
			return ErrInvalid
		}
		g.Reason = e.Reason
		s.Grants[e.ID] = g
	case "revoke":
		if _, ok := s.Grants[e.ID]; !ok {
			return ErrConflict
		}
		delete(s.Grants, e.ID)
	case "clean":
		p := s.Players[e.ID]
		if p == nil || s.Maint || p.Phase != Waiting || now <= max(p.KeepUntil, p.Seen+ttl(s.Policy.KeepQueue)) {
			return ErrConflict
		}
		delete(s.Players, e.ID)
	default:
		return ErrInvalid
	}
	s.Revision++
	s.Audit = append([]Audit{{now, actor, e.Action, e.ID, e.Reason}}, s.Audit...)
	if len(s.Audit) > 100 {
		s.Audit = s.Audit[:100]
	}
	return nil
}

// Status is attached to admin replies only. No IPs or internal connection IDs.
type NetworkStatus struct {
	Ping  *int   `json:",omitempty"`
	FPS   *int   `json:",omitempty"`
	Route string `json:",omitempty"`
	ISP   string `json:",omitempty"`
}
type Overview struct {
	Network                                       map[string]NetworkStatus `json:",omitempty"`
	Connections                                   map[string]string        `json:"-"`
	Policy                                        Rules
	Players                                       []Player
	Grants                                        map[string]Grant
	Audit                                         []Audit
	Revision, LastSync                            int64
	Online, Used, Bypass, Waiting, Loading, Grace int
	Maint, Fresh                                  bool
	Nodes                                         map[string]NodeInfo
}
type NodeInfo struct {
	Online, Used, Reserved, Grace, Bypass int
	Pulse                                 int64
	Status                                string
}

func (s *State) Overview(now int64) Overview {
	v := Overview{Policy: s.Policy, Grants: maps.Clone(s.Grants), Audit: s.Audit, Revision: s.Revision, LastSync: s.LastSync, Maint: s.Maint, Fresh: s.fresh(now), Used: s.Used("", now), Nodes: map[string]NodeInfo{}, Players: []Player{}}
	for _, n := range Nodes {
		v.Nodes[n] = NodeInfo{Pulse: s.Pulse[n], Status: s.available(n, now, false), Used: s.Used(n, now)}
	}
	v.Connections = make(map[string]string, len(s.Players))
	for _, p := range s.List() {
		if p.Phase == Online {
			v.Connections[p.ID] = p.Conn
		}
		item := *p
		item.Watch = ""
		item.Conn = ""
		item.Trip = ""
		v.Players = append(v.Players, item)
		switch p.Phase {
		case Waiting:
			v.Waiting++
		case Offered, Joining:
			v.Loading++
		case Grace:
			v.Grace++
		case Online:
			v.Online++
			if s.exempt(p.ID, "", now) {
				v.Bypass++
			}
		}
		if slices.Contains(Nodes, p.Node) {
			a := v.Nodes[p.Node]
			if p.Phase == Online {
				a.Online++
				if s.exempt(p.ID, p.Node, now) {
					a.Bypass++
				}
			} else if p.Phase == Grace {
				a.Grace++
			}
			v.Nodes[p.Node] = a
		}
		if p.Target != "" && p.Target != p.Node {
			a := v.Nodes[p.Target]
			a.Reserved++
			v.Nodes[p.Target] = a
		}
	}
	return v
}
