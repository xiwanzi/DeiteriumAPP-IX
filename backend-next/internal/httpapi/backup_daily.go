package httpapi

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync/atomic"
	"time"
)

// The shared directory is optional. Existing installations never enter maintenance by accident.
func dailyDir() string {
	path := os.Getenv("D9_BACKUP_STATE")
	if filepath.IsAbs(path) {
		return path
	}
	return ""
}

func dailyRead(dir, name string, dst any) error {
	if dir == "" {
		return os.ErrNotExist
	}
	f, err := os.Open(filepath.Join(dir, name+".json"))
	if err != nil {
		return err
	}
	defer f.Close()
	return json.NewDecoder(io.LimitReader(f, 524289)).Decode(dst)
}

var dailyID = regexp.MustCompile("^[a-zA-Z0-9_-]{1,80}$")

func activeGate(dir string) string {
	if ticket := recoveryGate(dir); ticket != "" {
		return ticket
	}
	var gate struct {
		ID    string
		Until int64
	}
	if dailyRead(dir, "gate", &gate) != nil {
		return ""
	}
	left := gate.Until - time.Now().Unix()
	if left > 0 && left <= 1805 && dailyID.MatchString(gate.ID) {
		return gate.ID
	}
	return ""
}

var dailyInFlight atomic.Int64

func offlineForSave(path, method string) bool {
	if method == "GET" || method == "HEAD" || method == "OPTIONS" {
		return false
	}
	if path == "/bridge/v1/admission/check" || path == "/bridge/v1/travel/mark" {
		return true
	}
	if path == "/api/v1/admin/backups/players/restore" {
		return true
	}
	if strings.HasPrefix(path, "/bridge/v1/") {
		switch path {
		case "/bridge/v1/supply/deliveries/finish", "/bridge/v1/supply/reveal-complete", "/bridge/v1/shop/monthly/ack":
			return false
		case "/bridge/v1/supply/deliveries/claim", "/bridge/v1/supply/deliveries/begin", "/bridge/v1/supply/draw", "/bridge/v1/supply/exchange", "/bridge/v1/supply/order":
			return true
		}
		return strings.HasPrefix(path, "/bridge/v1/shop/quota/") || strings.HasPrefix(path, "/bridge/v1/pass/rewards/") || path == "/bridge/v1/shop/monthly/grant"
	}
	if !strings.HasPrefix(path, "/api/v1/") {
		return false
	}
	for _, part := range []string{"/store/", "/orders", "/market/", "/merchant/", "/supply/", "/commerce/", "/purchases", "/claim", "/checkout", "/payments/", "/refund"} {
		if strings.Contains(path, part) {
			return true
		}
	}
	return false
}

type dailyRequest struct {
	ID          string `json:"id"`
	Action      string `json:"action"`
	Batch       string `json:"batch,omitempty"`
	Part        string `json:"part,omitempty"`
	Revision    string `json:"revision,omitempty"`
	Operator    string `json:"operator,omitempty"`
	ActorID     string `json:"actorId,omitempty"`
	RequestedAt string `json:"requestedAt,omitempty"`
	Reason      string `json:"reason,omitempty"`
	Expires     int64  `json:"expires"`
}

func writeDailyRequest(dir string, req dailyRequest) error {
	if dir == "" {
		return os.ErrNotExist
	}
	tmp, err := os.CreateTemp(dir, ".daily-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	data, _ := json.Marshal(req)
	if err = tmp.Chmod(0640); err == nil {
		_, err = tmp.Write(data)
	}
	closeErr := tmp.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	// Link is atomic and refuses to replace another pending request.
	return os.Link(tmp.Name(), filepath.Join(dir, "request.json"))
}

func (s *Server) registerDaily(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/v1/admin/backups/daily/restore", s.requestRecovery)
	mux.HandleFunc("GET /internal/d9-confirm-restore", s.confirmRecovery)
	mux.HandleFunc("GET /internal/d9-gate", func(w http.ResponseWriter, r *http.Request) {
		host, _, _ := net.SplitHostPort(r.RemoteAddr)
		if !net.ParseIP(host).IsLoopback() {
			http.NotFound(w, r)
			return
		}
		dir := dailyDir()
		if dir == "" {
			http.NotFound(w, r)
			return
		}
		if r.URL.Query().Get("probe") == "inventory" {
			for _, node := range []string{"amiya", "odyssey"} {
				value := "unavailable"
				if s.backupCoreReady(node, true) {
					value = "online-and-queued"
				} else if s.backupCoreReady(node, false) {
					value = "online"
				}
				w.Header().Set("X-D9-"+node, value)
			}
		}
		id := activeGate(dir)
		if id == "" {
			_, _ = io.WriteString(w, "open")
			return
		}
		var active int
		if dailyInFlight.Load() != 0 || s.Store.DB.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM supply_deliveries WHERE state IN ('PREPARING','ISSUING','MAIL_PENDING')").Scan(&active) != nil || active > 0 {
			_, _ = io.WriteString(w, "draining")
			return
		}
		_, _ = io.WriteString(w, id)
	})
	mux.HandleFunc("GET /api/v1/admin/backups/daily", func(w http.ResponseWriter, r *http.Request) {
		if _, ok := s.backupPermission(w, r, "backup.read"); !ok {
			return
		}
		dir := dailyDir()
		var state map[string]any
		err := dailyRead(dir, "status", &state)
		if err != nil || state == nil {
			state = map[string]any{}
		}
		var req dailyRequest
		state["pending"] = dailyRead(dir, "request", &req) == nil
		state["restoreTargets"] = s.visibleRecoveryTargets(r, dir)
		state["recoveryLocked"] = recoveryGate(dir) != ""
		state["configured"] = dir != ""
		state["maintenance"] = activeGate(dir) != ""
		v2Success(w, r, state)
	})
	mux.HandleFunc("POST /api/v1/admin/backups/daily", func(w http.ResponseWriter, r *http.Request) {
		if _, ok := s.backupPermission(w, r, "backup.manage"); !ok {
			return
		}
		dir := dailyDir()
		var req dailyRequest
		if body(w, r, &req) != nil {
			failure(w, r, 400, "BAD_REQUEST", "请求格式错误")
			return
		}
		switch req.Action {
		case "enable", "disable", "database", "world", "full", "fixed", "release":
			req.Batch = ""
		case "extract", "unpin":
			if !dailyID.MatchString(req.Batch) {
				failure(w, r, 400, "BAD_BATCH", "请选择可用的备份时间")
				return
			}
			if req.Action == "extract" {
				switch req.Part {
				case "", "login", "amiya", "odyssey", "mek", "mariadb", "mysql", "sqlite", "players":
				default:
					failure(w, r, 400, "BAD_SCOPE", "范围无效")
					return
				}
				if _, ok := s.backupPermission(w, r, "backup.rollback"); !ok {
					return
				}
			}
		default:
			failure(w, r, 400, "BAD_ACTION", "不支持此操作")
			return
		}
		var status struct {
			Updated       time.Time
			FullEnabled   bool
			RunningAction string
			Recovery      struct{ State string }
		}
		if dailyRead(dir, "status", &status) != nil || time.Since(status.Updated) > 15*time.Minute || time.Until(status.Updated) > time.Minute {
			failure(w, r, 503, "OFFLINE", "备份机未接入或离线，请先检查计划任务")
			return
		}
		if recoveryGate(dir) != "" || status.RunningAction != "" || status.Recovery.State == "review" || status.Recovery.State == "running" {
			failure(w, r, 409, "RECOVERY_LOCKED", "恢复待核对，普通任务暂时锁定。")
			return
		}
		if !status.FullEnabled && (req.Action == "world" || req.Action == "full" || req.Action == "fixed" || req.Action == "release") {
			failure(w, r, 409, "MAINTENANCE_DISABLED", "整服维护未启用")
			return
		}
		var id [16]byte
		if _, err := rand.Read(id[:]); err != nil {
			failError(w, r, err)
			return
		}
		req.ID = "job_" + hex.EncodeToString(id[:])
		req.Expires = time.Now().Add(20 * time.Minute).Unix()
		if err := writeDailyRequest(dir, req); err != nil {
			if errors.Is(err, os.ErrExist) {
				failure(w, r, 409, "BUSY", "已有请求等待执行，请稍后刷新")
				return
			}
			failure(w, r, 503, "STATUS_UNAVAILABLE", "备份请求未写入，请检查控制目录")
			return
		}
		v2Success(w, r, req)
	})
}
