package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

var recoveryKey = map[string]string{
	"amiya": "world:amiya", "login": "world:login", "odyssey": "world:odyssey", "mek": "world:mek", "cluster": "system:cluster",
}
var recoveryVersion = regexp.MustCompile("^[0-9a-f]{64}$")
var recoveryID = regexp.MustCompile("^job_[0-9a-f]{32}$")

// A restore has no automatic expiry after a swap starts. An expired maintenance
// timer must never allow writes into an unverified pair of databases.
func recoveryGate(dir string) string {
	if dir == "" {
		return ""
	}
	var rec struct{ ID string }
	err := dailyRead(dir, "recovering", &rec)
	if errors.Is(err, os.ErrNotExist) {
		return ""
	}
	if err != nil || !recoveryID.MatchString(rec.ID) {
		return "recovery_locked"
	}
	return rec.ID
}

type recoveryPoint struct{ Batch, Scope, Revision string }
type recoveryStatus struct {
	Updated        time.Time
	FullEnabled    bool
	RestoreTargets []string
	Points         []recoveryPoint
	Reopen         string
	RunningAction  string
	Recovery       struct{ State string }
}

func (s *Server) visibleRecoveryTargets(r *http.Request, dir string) []string {
	out := []string{}
	var status recoveryStatus
	if dailyRead(dir, "status", &status) != nil || !status.FullEnabled {
		return out
	}
	for _, target := range status.RestoreTargets {
		if k, ok := recoveryKey[target]; ok && s.Store.BackupGate(r.Context(), k) == nil {
			out = append(out, target)
		}
	}
	return out
}

type recoveryInput struct {
	OperationID, Batch, Part, Revision, Reason, Confirm string
}

func (q recoveryInput) valid() bool {
	n := utf8.RuneCountInString(strings.TrimSpace(q.Reason))
	return recoveryID.MatchString(q.OperationID) && recoveryKey[q.Part] != "" &&
		q.Confirm == strings.ToUpper(q.Part) && dailyID.MatchString(q.Batch) &&
		recoveryVersion.MatchString(q.Revision) && n >= 2 && n <= 160 && !strings.ContainsAny(q.Reason, "\x00\r\n")
}
func (s recoveryStatus) permits(q recoveryInput, now time.Time) bool {
	age := now.Sub(s.Updated)
	if age < -time.Minute || age > 3*time.Minute || !s.FullEnabled || s.Reopen != "" || s.RunningAction != "" || s.Recovery.State == "running" || s.Recovery.State == "review" {
		return false
	}
	allowed := false
	for _, v := range s.RestoreTargets {
		if v == q.Part {
			allowed = true
		}
	}
	if !allowed {
		return false
	}
	matches := 0
	for _, p := range s.Points {
		if p.Batch != q.Batch {
			continue
		}
		if p.Revision != q.Revision {
			return false
		}
		switch p.Scope {
		case "full", "fixed", "release":
		case "world":
			if q.Part == "login" || q.Part == "cluster" {
				return false
			}
		default:
			return false
		}
		matches++
	}
	return matches == 1
}

// Keep a durable receipt outside the database that might itself be restored.
// Retrying an HTTP request must not reapply an old world.
func queueRecovery(dir string, req dailyRequest) error {
	if dir == "" || !recoveryID.MatchString(req.ID) {
		return os.ErrInvalid
	}
	journal := filepath.Join(dir, "recovery-audit")
	if err := os.MkdirAll(journal, 0700); err != nil {
		return err
	}
	name := filepath.Join(journal, req.ID+".json")
	f, err := os.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	err = json.NewEncoder(f).Encode(req)
	if err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return writeDailyRequest(dir, req)
}

func (s *Server) requestRecovery(w http.ResponseWriter, r *http.Request) {
	actor, ok := s.backupPermission(w, r, "backup.rollback")
	if !ok {
		return
	}
	if _, ok = s.backupPermission(w, r, "backup.manage"); !ok {
		return
	}
	var q recoveryInput
	if body(w, r, &q) != nil || !q.valid() || q.OperationID != r.Header.Get("Idempotency-Key") {
		failure(w, r, 400, "BAD_RECOVERY", "请重新核对目标、备份时间和确认文字。")
		return
	}
	if err := s.Store.BackupGate(r.Context(), recoveryKey[q.Part]); err != nil {
		backupFail(w, r, err)
		return
	}
	dir, now := dailyDir(), time.Now()
	var st recoveryStatus
	if dailyRead(dir, "status", &st) != nil || !st.permits(q, now) || activeGate(dir) != "" {
		failure(w, r, 409, "RECOVERY_NOT_READY", "恢复条件已变化，请刷新并重新核对。")
		return
	}
	local := now.In(time.FixedZone("CST", 8*3600))
	minute := local.Hour()*60 + local.Minute()
	if minute >= 4*60+55 && minute < 6*60+30 {
		failure(w, r, 409, "MAINTENANCE_RESERVED", "04:55 至 06:30 为每日刷新与维护时段。")
		return
	}
	req := dailyRequest{ID: q.OperationID, Action: "restore", Batch: q.Batch, Part: q.Part, Revision: q.Revision, Reason: strings.TrimSpace(q.Reason),
		Operator: actor.User.GameID, ActorID: actor.User.ID, RequestedAt: now.UTC().Format(time.RFC3339), Expires: now.Add(5 * time.Minute).Unix()}
	if err := queueRecovery(dir, req); err != nil {
		if errors.Is(err, os.ErrExist) {
			failure(w, r, 409, "RECOVERY_CONFLICT", "已有待处理任务或重复请求，请核对原任务。")
			return
		}
		failure(w, r, 503, "RECOVERY_UNAVAILABLE", "无法登记回档，请检查控制目录。")
		return
	}
	v2Success(w, r, req)
}

func playerRecoveryBusy() bool {
	dir := dailyDir()
	if activeGate(dir) != "" {
		return true
	}
	var req dailyRequest
	if dailyRead(dir, "request", &req) == nil && req.Action == "restore" {
		return true
	}
	var state recoveryStatus
	return dailyRead(dir, "status", &state) == nil && (state.Recovery.State == "running" || state.Recovery.State == "review")
}

// Re-check authority immediately before stopping a server. Reading large
// snapshots can take longer than a normal session refresh.
func (s *Server) confirmRecovery(w http.ResponseWriter, r *http.Request) {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil || !net.ParseIP(host).IsLoopback() {
		http.NotFound(w, r)
		return
	}
	reject := func() { http.Error(w, "locked", http.StatusConflict) }
	dir := dailyDir()
	var q, record dailyRequest
	if dailyRead(dir, "request", &q) != nil || q.Action != "restore" || !recoveryID.MatchString(q.ID) ||
		recoveryKey[q.Part] == "" || activeGate(dir) != "" ||
		dailyRead(filepath.Join(dir, "recovery-audit"), q.ID, &record) != nil || q != record ||
		time.Now().Unix() > q.Expires+6900 || s.Store.BackupGate(r.Context(), recoveryKey[q.Part]) != nil {
		reject()
		return
	}
	for _, perm := range []string{"backup.manage", "backup.rollback"} {
		ok, err := s.Store.HasPermission(r.Context(), q.ActorID, perm)
		if err != nil || !ok {
			reject()
			return
		}
	}
	var active int
	if err := s.Store.DB.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM identities WHERE id=? AND status='active'", q.ActorID).Scan(&active); err != nil || active != 1 {
		reject()
		return
	}
	if q.Part == "cluster" {
		var count int
		if err := s.Store.DB.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM player_recovery_operations WHERE finished_at IS NULL AND mode IN ('INVENTORY_RESTORE_ONLINE','INVENTORY_RESTORE_QUEUED')").Scan(&count); err != nil || count != 0 {
			reject()
			return
		}
	}
	_, _ = io.WriteString(w, q.ID)
}
