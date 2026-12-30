package store

import (
	"testing"
	"time"
)

func TestTitlePermissionBoundaries(t *testing.T) {
	now := time.Unix(1000, 0)
	var s titleStreak
	for _, step := range []struct {
		sec    float64
		key    string
		accept bool
		count  int
	}{
		{0, "a", false, 1}, {7, "a", false, 2}, {9.999, "a", false, 3}, {10, "a", true, 0},
		{11, "a", false, 1}, {18.001, "a", false, 1}, {19, "b", false, 1}, {21, "", false, 0},
		{22, "a", false, 1}, {21, "a", false, 1}, {26, "a", false, 2}, {31, "a", true, 0},
	} {
		if got := s.observe(now.Add(time.Duration(step.sec*float64(time.Second))), step.key); got != step.accept || s.reports != step.count {
			t.Fatalf("at %.3f expected accepted=%t count=%d got=%t,%d", step.sec, step.accept, step.count, got, s.reports)
		}
	}
}

func TestTitlePermissionsCanonicalizeAndRejectContradictions(t *testing.T) {
	a := GameTitleAccess{SessionEpoch: "s", Permissions: &GameTitlePermissionSnapshot{Ready: true, Sequence: 1, Granted: []string{DefaultTitleID, "a", "b", "a"}, Denied: []string{"c"}}}
	p, e := readTitlePermissions(a)
	if e != nil || !p.ready || !p.granted["a"] || !p.denied["c"] {
		t.Fatal("invalid snapshot")
	}
	a.Permissions.Granted = []string{"b", "a", DefaultTitleID}
	q, e := readTitlePermissions(a)
	if e != nil || q.key != p.key {
		t.Fatal("permission order affected fingerprint")
	}
	a.Permissions.Denied = []string{"a"}
	if _, e = readTitlePermissions(a); e == nil {
		t.Fatal("conflicting active permissions accepted")
	}
	a.Permissions.Denied = nil
	a.Permissions.Ready = false
	p, e = readTitlePermissions(a)
	if e != nil || p.ready || p.granted["a"] {
		t.Fatal("unloaded permissions used")
	}
	a.Permissions.Ready = true
	a.Permissions.Granted = nil
	p, e = readTitlePermissions(a)
	if e != nil || p.ready {
		t.Fatal("empty snapshot was counted")
	}
}
