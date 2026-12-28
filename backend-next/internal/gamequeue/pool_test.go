package gamequeue

import (
	"fmt"
	"testing"
)

const base int64 = 20000000

func setup() *State {
	s := New()
	s.Instance = "g"
	s.LastSync = base
	s.Epoch = 1
	for _, n := range Nodes {
		s.Healthy[n] = true
		s.Pulse[n] = base
	}
	return s
}
func join(id string) Request {
	return Request{Op: "decide", ID: id, Conn: "c" + id, Name: id, Watch: "w" + id, Instance: "g", Target: Home}
}
func live(s *State, id, n string) {
	s.Sequence++
	s.Players[id] = &Player{ID: id, Conn: "c" + id, Node: n, Phase: Online, Loaded: true, Seq: s.Sequence}
}
func TestFIFO(t *testing.T) {
	s := setup()
	for i := 0; i < 100; i++ {
		s.Gateway(join(fmt.Sprint(i)), base)
	}
	for i := 1; i < 110; i++ {
		now := base + int64(i)*500
		s.LastSync = now
		for _, p := range s.Players {
			p.Seen = now
		}
		s.grant(now)
		for _, p := range s.Players {
			if p.Phase == Offered {
				if s.Gateway(join(p.ID), now).State != Joining {
					t.Fatal("claim failed")
				}
			}
			if p.Phase == Joining {
				p.Phase = Online
				p.Node = Home
				p.Target = ""
				p.Loaded = true
			}
		}
		if s.Used("", now) > 60 {
			t.Fatal("overfilled")
		}
	}
	v := s.Overview(s.LastSync)
	if v.Online != 60 || v.Waiting != 40 || s.status(s.Players["60"], s.LastSync).Ahead != 0 {
		t.Fatal(v)
	}
	delete(s.Players, "26")
	if s.Gateway(join("late"), s.LastSync).State != Waiting || s.Players["60"].Phase != Offered {
		t.Fatal("queue jumped")
	}
	q := join("60")
	q.Conn = "new"
	q.Watch = "newkey"
	if s.Gateway(q, s.LastSync).State != Joining || s.Watch("w60", s.LastSync, true).State != "EXPIRED" || s.Used("", s.LastSync) != 60 {
		t.Fatal("old cancel")
	}
	if s.Gateway(join("60"), s.LastSync).State != "DUPLICATE" {
		t.Fatal("duplicate")
	}
}
func TestLastSeatAndFallback(t *testing.T) {
	for _, n := range []string{Arena, Industry} {
		s := setup()
		max := s.Modes(base)[n].Limit
		for i := 0; i < max-1; i++ {
			live(s, fmt.Sprint(i), n)
		}
		ok := 0
		for i := 0; i < 10; i++ {
			id := fmt.Sprintf("a%d", i)
			live(s, id, Home)
			r := s.Node(Home, Request{Op: "reserve", ID: id, Target: n, Trip: id}, base)
			if r.State == "ALLOW" {
				ok++
			} else if r.State != "FULL" {
				t.Fatal(r)
			}
		}
		if s.Used(n, base) != max || ok != 1 {
			t.Fatal(n, ok)
		}
		q := join("return")
		q.Target = n
		r := s.Gateway(q, base)
		if r.Target != Home || r.Reason != n+".FULL" {
			t.Fatal(r)
		}
		s.Grants["staff"] = Grant{Total: true, Research: true, Warzone: true}
		before := s.Used("", base)
		q = join("staff")
		q.Target = n
		if s.Gateway(q, base).Target != n || s.Used("", base) != before || s.Used(n, base) != max {
			t.Fatal("staff")
		}
		if s.Gateway(Request{Instance: "g", Op: "pre", Target: n, ID: "a2", Conn: "ca2"}, base).State != "DENY" {
			t.Fatal("manual bypass")
		}
	}
}
func TestDisconnectAndStaleEvents(t *testing.T) {
	s := setup()
	live(s, "alice", Arena)
	s.Policy.Total = 1
	s.Policy.Warzone = 1
	s.Node(Arena, Request{Op: "pulse", Matches: map[string]int{"alice": 20}}, base)
	drop := Request{Op: "drop", Instance: "g", ID: "alice", Conn: "calice", Reason: "lost"}
	s.Gateway(drop, base)
	if s.Used("", base) != 1 || s.Used(Arena, base) != 1 {
		t.Fatal("grace missing")
	}
	q := join("alice")
	q.Target = Arena
	q.Conn = "new"
	if s.Gateway(q, base+1000).Target != Arena {
		t.Fatal("own match")
	}
	s.Gateway(drop, base+1001)
	if s.Players["alice"].Conn != "new" {
		t.Fatal("late callback")
	}
	s.Gateway(Request{Op: "sync", Epoch: 1, Instance: "g", Seq: 1, Live: []Presence{{"alice", "new", Arena}}, Healthy: s.Healthy}, base+1200)
	drop.Conn = "new"
	drop.Reason = "quit"
	s.Gateway(drop, base+1500)
	if s.Used("", base+1500) != 0 {
		t.Fatal("quit held")
	}
}
func TestQueueSkipMaintenanceAndCancel(t *testing.T) {
	s := setup()
	s.Policy.Paused = true
	for _, id := range []string{"a", "b"} {
		s.Gateway(join(id), base)
	}
	s.LastSync = base + 16000
	s.Policy.Paused = false
	s.Watch("wb", s.LastSync, false)
	s.grant(s.LastSync)
	if s.Players["b"].Phase != Offered || s.Players["a"].Phase != Waiting {
		t.Fatal("offline head blocked")
	}
	s.Watch("wb", s.LastSync, true)
	if s.Used("", s.LastSync) != 0 {
		t.Fatal()
	}
	s.Gateway(Request{Op: "sync", Epoch: 1, Instance: "g", Seq: 1, Maint: true, Healthy: s.Healthy}, s.LastSync+50)
	s.Gateway(Request{Op: "sync", Epoch: 1, Instance: "g", Seq: 2, Healthy: s.Healthy}, base+190000)
	if s.Players["a"] == nil {
		t.Fatal("maintenance lost queue")
	}
	if s.Gateway(Request{Op: "sync", Seq: 80, Epoch: 0, Instance: "stale"}, s.LastSync).State != "STALE" {
		t.Fatal()
	}
}
func TestRevokeGrantDoesNotKick(t *testing.T) {
	s := setup()
	live(s, "a", Industry)
	s.Policy.Total = 1
	e := Edit{Action: "grant", Revision: 1, ID: "a", Grant: Grant{Total: true}}
	if s.Edit(e, "admin", base) != nil || s.Overview(base).Online != 1 || s.Used("", base) != 0 {
		t.Fatal()
	}
	if s.Edit(e, "admin", base) != ErrConflict {
		t.Fatal()
	}
	if s.Edit(Edit{Action: "revoke", Revision: 2, ID: "a"}, "admin", base) != nil || s.Used("", base) != 1 {
		t.Fatal()
	}
	if s.Gateway(join("b"), base).State != Waiting {
		t.Fatal()
	}
}
