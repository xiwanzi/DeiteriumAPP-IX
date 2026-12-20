package httpapi

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestRecoveryTargetBinding(t *testing.T) {
	q := recoveryInput{"job_" + strings.Repeat("a", 32), "record", "mek", strings.Repeat("a", 64), "测试", "MEK"}
	now := time.Now()
	s := recoveryStatus{Updated: now, FullEnabled: true, RestoreTargets: []string{"mek", "cluster", "login"}, Points: []recoveryPoint{{q.Batch, "world", q.Revision}}}
	if !q.valid() || !s.permits(q, now) {
		t.Fatal("matching world")
	}
	for _, kind := range []string{"cluster", "login", "unknown", "amiya"} {
		other := q
		other.Part = kind
		if s.permits(other, now) || other.valid() {
			t.Fatal(kind)
		}
	}
	if s.permits(q, now.Add(4*time.Minute)) {
		t.Fatal("stale")
	}
	s.Points[0].Scope = "database"
	if s.permits(q, now) {
		t.Fatal("db-only")
	}
	s.Points[0].Scope = "full"
	q.Part = "cluster"
	q.Confirm = "CLUSTER"
	if !q.valid() || !s.permits(q, now) {
		t.Fatal("cluster")
	}
	s.Points[0].Revision = strings.Repeat("e", 64)
	if s.permits(q, now) {
		t.Fatal("replaced point")
	}
}
func TestRecoveryReceiptSurvivesMailboxRemoval(t *testing.T) {
	d := t.TempDir()
	req := dailyRequest{ID: "job_" + strings.Repeat("a", 32), Action: "restore", Operator: "op"}
	if err := queueRecovery(d, req); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(d, "request.json")); err != nil {
		t.Fatal(err)
	}
	if !errors.Is(queueRecovery(d, req), os.ErrExist) {
		t.Fatal("replayed restore")
	}
	if err := os.WriteFile(filepath.Join(d, "recovering.json"), []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	if activeGate(d) == "" {
		t.Fatal("torn gate cannot reopen")
	}
}
