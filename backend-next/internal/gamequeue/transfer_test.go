package gamequeue

import "testing"

func TestDungeonHistoryCannotBecomeInitialServer(t *testing.T) {
	s := setup()
	q := join("player")
	q.Target = Dungeon
	if got := s.Gateway(q, base); got.State != Joining || got.Target != Home {
		t.Fatal(got)
	}
	q.Op = "pre"
	if s.Gateway(q, base).State != "DENY" {
		t.Fatal("reconnected directly to a dungeon")
	}
}

func TestDungeonReturnsOnlyToConfirmedSourceAndWaitsForIt(t *testing.T) {
	for _, source := range []string{Home, Industry, Arena} {
		t.Run(source, func(t *testing.T) {
			s := setup()
			live(s, "u", source)
			pre := Request{Op: "pre", Instance: "g", ID: "u", Conn: "cu", Target: Dungeon}
			if s.Gateway(pre, base).State != "ALLOW" {
				t.Fatal("dungeon entry denied")
			}
			sync := Request{Op: "sync", Instance: "g", Seq: 1, Healthy: s.Healthy, Live: []Presence{{"u", "cu", Dungeon}}}
			s.Gateway(sync, base+10)
			sync.Seq++
			s.Gateway(sync, base+20)
			for _, target := range []string{Home, Arena, Industry} {
				pre.Target = target
				if target != source && s.Gateway(pre, base+30).State != "DENY" {
					t.Fatal("incorrect return node", target)
				}
			}
			pre.Target = source
			s.Healthy[source] = false
			if s.Gateway(pre, base+40).State != "DENY" || s.Players["u"].InFlight {
				t.Fatal("unavailable source consumed the return")
			}
			s.Healthy[source] = true
			if source != Home {
				limit := s.Modes(base + 50)[source].Limit
				for i := range limit {
					live(s, string(rune('A'+i)), source)
				}
				if s.Gateway(pre, base+50).State != "DENY" {
					t.Fatal("return bypassed capacity")
				}
				delete(s.Players, "A")
			}
			s.Policy.Modes[source] = "return"
			if s.Gateway(pre, base+60).State != "ALLOW" {
				t.Fatal("source recovered but return still denied")
			}
			sync.Seq++
			sync.Live[0].Node = source
			s.Gateway(sync, base+70)
			if s.Players["u"].DungeonSource != "" {
				t.Fatal("old source survived return")
			}
		})
	}
}

func TestReserveCommitTravelAndReturn(t *testing.T) {
	s := setup()
	s.Policy.Total = 1
	live(s, "u", Home)
	r := Request{Op: "reserve", ID: "u", Target: Industry, Trip: "t"}
	if s.Node(Home, r, base).State != "ALLOW" || s.Node(Home, r, base).State != "ALLOW" || s.Used(Industry, base) != 1 {
		t.Fatal("reserve")
	}
	pre := Request{Op: "pre", ID: "u", Target: Industry, Conn: "cu", Instance: "g"}
	if s.Gateway(pre, base).State != "DENY" {
		t.Fatal("no durable trip")
	}
	r.Op = "commit"
	if s.Node(Home, r, base).State != "ALLOW" || s.Gateway(pre, base).State != "ALLOW" {
		t.Fatal("handoff")
	}
	r.Op = "cancel"
	s.Node(Home, r, base+1)
	if s.Used(Industry, base+1) != 1 {
		t.Fatal("late cancel")
	}
	pulse := Request{Op: "sync", Instance: "g", Seq: 1, Healthy: s.Healthy, Live: []Presence{{"u", "cu", Industry}}}
	s.Gateway(pulse, base+1200)
	if s.Used(Industry, base) != 1 || s.Used(Home, base) != 0 || s.Used("", base) != 1 {
		t.Fatal("double count")
	}
	pre.Target = Home
	s.Policy.Modes[Home] = "return"
	if s.Gateway(pre, base+1250).State != "ALLOW" {
		t.Fatal("return")
	}
	pulse.Seq++
	pulse.Live[0].Node = Home
	s.Gateway(pulse, base+1500)
	if s.Used(Industry, base) != 0 || s.Used("", base) != 1 {
		t.Fatal("return released global")
	}
}
func TestGraceDoesNotRetainIndustrialOrReplaceMatch(t *testing.T) {
	s := setup()
	s.Policy.Total = 1
	live(s, "u", Industry)
	s.Gateway(Request{ID: "u", Conn: "cu", Instance: "g", Op: "drop", Reason: "lost"}, base)
	if s.Used(Industry, base) != 0 || s.Used("", base) != 1 {
		t.Fatal("wrong protection")
	}
	s.LastSync = base + 119000
	s.Pulse[Industry] = s.LastSync
	if s.Gateway(join("another"), s.LastSync).State != Waiting {
		t.Fatal("expired too soon")
	}
	q := join("u")
	q.Target = Industry
	if s.Gateway(q, s.LastSync).Target != Industry {
		t.Fatal("reconnect")
	}
	s.Gateway(Request{ID: "u", Conn: "cu", Instance: "g", Op: "drop", Reason: "lost"}, s.LastSync)
	s.expire(base + 121000)
	if s.Used("", base+121000) > 0 {
		t.Fatal("failed attempt prolonged grace")
	}
}
func TestCompatibilityDoesNotCreateGhosts(t *testing.T) {
	s := setup()
	s.Policy.Total = 1
	q := join("old")
	q.Watch = ""
	if s.Gateway(q, base).State != Joining {
		t.Fatal("compatible empty lobby")
	}
	q = join("second")
	q.Watch = ""
	if s.Gateway(q, base).State != "UPDATE" || s.Players["second"] != nil {
		t.Fatal("orphaned queue")
	}
}
func TestMaintenanceTrumpsBypass(t *testing.T) {
	s := setup()
	s.Grants["staff"] = Grant{Total: true, Warzone: true, Research: true}
	s.Maint = true
	if s.Gateway(join("staff"), base).State != "OFFLINE" {
		t.Fatal("maintenance bypass")
	}
	s.Maint = false
	s.Healthy[Arena] = false
	q := join("staff")
	q.Target = Arena
	if s.Gateway(q, base).Target != Home {
		t.Fatal("unsafe node")
	}
}

func TestRateAndPauseReclaim(t *testing.T) {
	s := setup()
	s.Policy.Rate = 3
	for _, id := range []string{"1", "2", "3", "4"} {
		s.Gateway(join(id), base)
	}
	if s.Used("", base) != 3 || s.Players["4"].Phase != Waiting {
		t.Fatal("rate")
	}
	s.grant(base + 999)
	if s.Used("", base) != 3 {
		t.Fatal("rate window")
	}
	s.grant(base + 1000)
	if s.Players["4"].Phase != Offered {
		t.Fatal("missing offer")
	}
	r := s.Policy
	r.Paused = true
	if err := s.Edit(Edit{Revision: 1, Action: "rules", Rules: r}, "owner", base+1001); err != nil {
		t.Fatal(err)
	}
	if s.Players["4"].Phase != Waiting || s.Used("", base) != 3 || s.Watch("w4", base+1002, false).State != "PAUSED" {
		t.Fatal("inactive offer")
	}
}
