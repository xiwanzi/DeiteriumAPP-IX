package httpapi

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/bridge"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/identity"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

func newBackupUUID() string {
	var id [16]byte
	_, _ = rand.Read(id[:])
	id[6] = (id[6] & 0x0f) | 0x40
	id[8] = (id[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", id[0:4], id[4:6], id[6:8], id[8:10], id[10:16])
}

type restorePreflight struct {
	Scope          store.BackupRestoreScope `json:"-"`
	Type           string                   `json:"jobType"`
	Nodes          []string                 `json:"estimatedStopNodes"`
	Files          []string                 `json:"regionFiles,omitempty"`
	Affected       *int                     `json:"totalAffectedFiles,omitempty"`
	Size           int64                    `json:"estimatedRestoreBytes"`
	Free           int64                    `json:"eDriveFreeBytes"`
	SpaceOK        bool                     `json:"eDriveAdmissionPassed"`
	SkewSeconds    *int64                   `json:"skewSeconds,omitempty"`
	PurgedAccounts *int                     `json:"purgedAccountsToVerify,omitempty"`
	PendingOrders  *int                     `json:"pendingOrdersInWindow,omitempty"`
	Warnings       []string                 `json:"warnings"`
	Runs           []store.BackupRun        `json:"-"`
}

func backupRegion(n int) int {
	region := n / 512
	if n < 0 && n%512 != 0 {
		region--
	}
	return region
}

func backupRegionFiles(box store.BackupRegionBox) ([]string, error) {
	for _, v := range []int{box.X1, box.X2, box.Z1, box.Z2} {
		if v < -30_000_000 || v > 30_000_000 {
			return nil, bridge.ErrProtocol
		}
	}
	x1, x2 := backupRegion(min(box.X1, box.X2)), backupRegion(max(box.X1, box.X2))
	z1, z2 := backupRegion(min(box.Z1, box.Z2)), backupRegion(max(box.Z1, box.Z2))
	if (x2-x1+1)*(z2-z1+1) > 1024 {
		return nil, bridge.ErrProtocol
	}
	files := make([]string, 0, (x2-x1+1)*(z2-z1+1)*3)
	for x := x1; x <= x2; x++ {
		for z := z1; z <= z2; z++ {
			for _, kind := range []string{"region", "entities", "poi"} {
				files = append(files, fmt.Sprintf("%s/r.%d.%d.mca", kind, x, z))
			}
		}
	}
	return files, nil
}

func (s *Server) prepareBackupRestore(ctx context.Context, scope store.BackupRestoreScope) (restorePreflight, error) {
	out := restorePreflight{Type: scope.Type, Warnings: []string{}, Runs: []store.BackupRun{}}
	switch scope.Type {
	case "MAP_FULL", "MAP_REGION":
		if !survivalBackupNode(scope.Target) || !bridge.ValidMessageID(scope.RunID) || len(scope.RunID) > 40 {
			return out, bridge.ErrProtocol
		}
		scope.BatchID, scope.IncludeWorlds = "", false
		if scope.Type == "MAP_REGION" {
			if scope.Region == nil {
				return out, bridge.ErrProtocol
			}
			var err error
			out.Files, err = backupRegionFiles(*scope.Region)
			if err != nil {
				return out, err
			}
			n := len(out.Files)
			out.Affected = &n
		} else {
			scope.Region = nil
		}
		run, err := s.Store.BackupRun(ctx, scope.RunID)
		if err != nil {
			return out, err
		}
		if run.Asset != "world:"+scope.Target || run.Layer != "L3_WORLD" || run.Status != "SUCCEEDED" ||
			run.KopiaID == nil || run.LogicalBytes <= 0 {
			return out, store.ErrConflict
		}
		out.Size = run.LogicalBytes
		out.Runs = append(out.Runs, run)
		out.Nodes = []string{scope.Target}
		if run.VerifiedAt == nil {
			out.Warnings = append(out.Warnings, "此快照缺少恢复验证证据。")
		}
	case "CLUSTER_BATCH":
		scope.Target, scope.RunID, scope.Region = "", "", nil
		if !bridge.ValidMessageID(scope.BatchID) || len(scope.BatchID) > 40 {
			return out, bridge.ErrProtocol
		}
		runs, err := s.Store.BackupClusterRuns(ctx, scope.BatchID)
		if err != nil {
			return out, err
		}
		byAsset := map[string]store.BackupRun{}
		for _, run := range runs {
			if _, exists := byAsset[run.Asset]; !exists {
				byAsset[run.Asset] = run
			}
		}
		required := []string{"db:linux-mariadb", "db:win-mysql80", "sqlite:login-pvp"}
		if scope.IncludeWorlds {
			required = append(required, "world:amiya", "world:odyssey")
		}
		for _, asset := range required {
			run, ok := byAsset[asset]
			if !ok || run.KopiaID == nil || run.LogicalBytes <= 0 {
				return out, store.ErrConflict
			}
			if run.VerifiedAt == nil {
				out.Warnings = append(out.Warnings, asset+" 缺少恢复验证证据。")
			}
			if backupAssetHost(asset) == "windows" {
				out.Size += run.LogicalBytes
			}
			out.Runs = append(out.Runs, run)
		}
		linux, win := byAsset["db:linux-mariadb"], byAsset["db:win-mysql80"]
		begin, end := linux.StartedAt, win.StartedAt
		if begin.After(end) {
			begin, end = end, begin
		}
		skew := int64(end.Sub(begin) / time.Second)
		out.SkewSeconds = &skew
		var orders, purged int
		if err = s.Store.DB.QueryRowContext(ctx, `SELECT
			(SELECT COUNT(*) FROM commerce_resources_v2 WHERE updated_at>=? AND updated_at<=?),
			(SELECT COUNT(*) FROM account_deletions WHERE deleted_at>=?)`, begin, end, begin).Scan(&orders, &purged); err != nil {
			return out, err
		}
		out.PendingOrders, out.PurgedAccounts = &orders, &purged
		out.Nodes = []string{"velocity", "login", "amiya", "odyssey"}
	default:
		return out, bridge.ErrProtocol
	}
	overview, err := s.Store.BackupOverview(ctx)
	if err != nil {
		return out, err
	}
	for _, agent := range overview.Agents {
		if agent.HostKind == "windows" {
			out.Free = agent.FreeBytes
			out.SpaceOK = agent.Status == "ONLINE" && out.Size > 0 && out.Size <= 180<<30 &&
				agent.FreeBytes >= out.Size+(60<<30) && agent.UsedBytes+out.Size <= 180<<30
		}
	}
	if !out.SpaceOK {
		out.Warnings = append(out.Warnings, "Windows E 盘尚未确认满足恢复预留。")
	}
	out.Scope = scope
	return out, nil
}

func (s *Server) backupPreflight(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.backupPermission(w, r, "backup.read"); !ok {
		return
	}
	var scope store.BackupRestoreScope
	if body(w, r, &scope) != nil {
		backupFail(w, r, bridge.ErrProtocol)
		return
	}
	out, err := s.prepareBackupRestore(r.Context(), scope)
	if err != nil {
		backupFail(w, r, err)
		return
	}
	v2Success(w, r, out)
}

func backupSystemSteps(cluster bool) []store.BackupRestoreStep {
	if cluster {
		return []store.BackupRestoreStep{
			{Key: "FREEZE_QUEUES", Label: "冻结业务写入和发货队列", Status: "PENDING"},
			{Key: "STOP_NODES", Label: "停止白名单游戏节点", Status: "PENDING"},
			{Key: "PRE_BACKUP", Label: "两端生成保底快照", Status: "PENDING"},
			{Key: "RESTORE_DBS", Label: "还原双库和 Login SQLite", Status: "PENDING"},
			{Key: "RECONCILE", Label: "对账并重验已清账号", Status: "PENDING"},
			{Key: "AWAITING_APPROVAL", Label: "等待管理员核对放行", Status: "PENDING"},
			{Key: "RESUME_CLUSTER", Label: "验证节点后解除维护", Status: "PENDING"},
		}
	}
	return []store.BackupRestoreStep{
		{Key: "PRECHECK", Label: "核验快照与磁盘预留", Status: "PENDING"},
		{Key: "NOTIFY_AND_STOP", Label: "通知玩家并安全停服", Status: "PENDING"},
		{Key: "PRE_BACKUP", Label: "生成当前地图保底快照", Status: "PENDING"},
		{Key: "RESTORE_FILES", Label: "还原并验证地图文件", Status: "PENDING"},
		{Key: "START_AND_VERIFY", Label: "启动目标并核验 Core 状态", Status: "PENDING"},
	}
}

func (s *Server) backupExecuteSystem(w http.ResponseWriter, r *http.Request) {
	actor, ok := s.backupPermission(w, r, "backup.rollback")
	if !ok {
		return
	}
	var in struct {
		store.BackupRestoreScope
		Operation string `json:"operationId"`
		Incident  string `json:"incidentId"`
		Reason    string `json:"reason"`
		Confirm   string `json:"confirmPhrase"`
	}
	if body(w, r, &in) != nil || !identity.ValidUUID(in.Operation) || !backupIncident(in.Incident, in.Reason) ||
		!strings.EqualFold(strings.TrimSpace(in.Confirm), "CONFIRM") ||
		(r.Header.Get("Idempotency-Key") != "" && r.Header.Get("Idempotency-Key") != in.Operation) {
		backupFail(w, r, bridge.ErrProtocol)
		return
	}
	gate := "world:" + in.Target
	if in.Type == "CLUSTER_BATCH" {
		gate = "system:cluster"
	}
	if err := s.Store.BackupGate(r.Context(), gate); err != nil {
		backupFail(w, r, err)
		return
	}
	out, err := s.prepareBackupRestore(r.Context(), in.BackupRestoreScope)
	if err != nil {
		backupFail(w, r, err)
		return
	}
	if !out.SpaceOK || len(out.Warnings) > 0 {
		failure(w, r, 409, "RESTORE_PREFLIGHT_FAILED", "存储准入或来源快照恢复验证尚未通过。")
		return
	}
	agent, ok := s.Config.BackupAgentForHost("windows")
	command := "agent.restore.map"
	cluster := out.Type == "CLUSTER_BATCH"
	if cluster {
		command = "agent.restore.cluster"
	}
	if !ok || !s.backupAgents.can(agent.ID, command) {
		backupFail(w, r, errBackupAgentOffline)
		return
	}
	j := store.BackupRestoreJob{Scope: out.Scope, Type: out.Type, Operation: in.Operation,
		Incident: strings.TrimSpace(in.Incident), Reason: strings.TrimSpace(in.Reason),
		ActorID: actor.User.ID, ActorName: actor.User.GameID, Steps: backupSystemSteps(cluster)}
	if out.Scope.RunID != "" {
		j.RunID = &out.Scope.RunID
	}
	if out.Scope.BatchID != "" {
		j.BatchID = &out.Scope.BatchID
	}
	job, fresh, err := s.Store.CreateSystemBackupRestore(r.Context(), j)
	if err != nil {
		backupFail(w, r, err)
		return
	}
	if fresh {
		ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
		defer cancel()
		_, err = s.backupAgents.call(ctx, agent.ID, command, map[string]any{
			"jobId": job.ID, "operationId": job.Operation, "scope": job.Scope, "regionFiles": out.Files, "runs": out.Runs,
		})
		if errors.Is(err, errBackupAgentDeclined) {
			now := time.Now().UTC()
			message := "灾备代理拒绝执行。"
			job.Status, job.Error, job.FinishedAt = "FAILED", &message, &now
			_ = s.Store.UpdateBackupRestore(r.Context(), "PENDING", job)
		}
		if err != nil {
			backupFail(w, r, err)
			return
		}
	}
	v2Success(w, r, job)
}

func (s *Server) backupResumeSystem(w http.ResponseWriter, r *http.Request) {
	actor, ok := s.backupPermission(w, r, "backup.rollback")
	if !ok {
		return
	}
	if err := s.Store.BackupGate(r.Context(), "system:cluster"); err != nil {
		backupFail(w, r, err)
		return
	}
	job, err := s.Store.BackupRestoreJob(r.Context(), r.PathValue("jobId"))
	if err != nil {
		backupFail(w, r, err)
		return
	}
	if job.Type != "CLUSTER_BATCH" || job.Status != "AWAITING_APPROVAL" || !verifiedBackupReconcile(job.Reconcile) {
		backupFail(w, r, store.ErrConflict)
		return
	}
	agent, ok := s.Config.BackupAgentForHost("windows")
	if !ok || !s.backupAgents.can(agent.ID, "agent.restore.resume") {
		backupFail(w, r, errBackupAgentOffline)
		return
	}
	job.Status = "RUNNING"
	job.Logs = append(job.Logs, "管理员已确认放行："+actor.User.GameID)
	if err = s.Store.UpdateBackupRestore(r.Context(), "AWAITING_APPROVAL", job); err != nil {
		backupFail(w, r, err)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	_, err = s.backupAgents.call(ctx, agent.ID, "agent.restore.resume", map[string]string{
		"jobId": job.ID, "operationId": job.Operation, "approvedBy": actor.User.ID,
	})
	if err != nil {
		backupFail(w, r, err)
		return
	}
	v2Success(w, r, map[string]string{"jobId": job.ID, "status": job.Status})
}

func verifiedBackupReconcile(raw []byte) bool {
	var report struct {
		Duplicates  *int `json:"duplicateDeliveryRiskCount"`
		Resurrected *int `json:"purgedAccountsStillPresent"`
	}
	return json.Unmarshal(raw, &report) == nil && report.Duplicates != nil && *report.Duplicates == 0 && report.Resurrected != nil && *report.Resurrected == 0
}

func (s *Server) backupRestoreJobs(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.backupPermission(w, r, "backup.read"); !ok {
		return
	}
	page, err := backupPage(r)
	if err != nil {
		backupFail(w, r, err)
		return
	}
	items, err := s.Store.BackupRestoreJobs(r.Context(), (page-1)*50)
	if err != nil {
		backupFail(w, r, err)
		return
	}
	v2Success(w, r, map[string]any{"items": items, "page": page})
}

func (s *Server) backupRestoreEvents(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.backupPermission(w, r, "backup.read"); !ok {
		return
	}
	id := r.PathValue("jobId")
	job, err := s.Store.BackupRestoreJob(r.Context(), id)
	if err != nil {
		backupFail(w, r, err)
		return
	}
	flush, ok := w.(http.Flusher)
	if !ok {
		backupFail(w, r, bridge.ErrProtocol)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache, no-transform")
	w.Header().Set("X-Accel-Buffering", "no")
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	heartbeat := time.NewTicker(15 * time.Second)
	defer heartbeat.Stop()
	var last []byte
	for {
		data, err := json.Marshal(map[string]any{"job": job})
		if err != nil {
			return
		}
		status, done := "step_update", false
		switch job.Status {
		case "SUCCEEDED":
			status, done = "completed", true
		case "FAILED", "CANCELLED":
			status, done = "failed", true
		case "AWAITING_APPROVAL":
			status = "awaiting_approval"
		}
		if !bytes.Equal(last, data) {
			if _, err = fmt.Fprintf(w, "event: %s\ndata: %s\n\n", status, data); err != nil {
				return
			}
			flush.Flush()
			last = data
		}
		if done {
			return
		}
		select {
		case <-r.Context().Done():
			return
		case <-s.ctx.Done():
			return
		case <-heartbeat.C:
			if _, err = fmt.Fprint(w, ": keepalive\n\n"); err != nil {
				return
			}
			flush.Flush()
		case <-tick.C:
		}
		job, err = s.Store.BackupRestoreJob(r.Context(), id)
		if err != nil {
			return
		}
	}
}

func (s *Server) backupAudits(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.backupPermission(w, r, "backup.read"); !ok {
		return
	}
	page, err := backupPage(r)
	kind, q := r.URL.Query().Get("type"), strings.TrimSpace(r.URL.Query().Get("q"))
	if err != nil || len([]rune(q)) > 64 || (kind != "" && kind != "player" && kind != "system") {
		backupFail(w, r, bridge.ErrProtocol)
		return
	}
	players := []store.BackupPlayerOperation{}
	jobs := []store.BackupRestoreJob{}
	if kind != "system" {
		players, err = s.Store.BackupPlayerAudits(r.Context(), q, (page-1)*50)
		if err != nil {
			backupFail(w, r, err)
			return
		}
	}
	if kind != "player" {
		jobs, err = s.Store.BackupRestoreJobs(r.Context(), (page-1)*50)
		if err != nil {
			backupFail(w, r, err)
			return
		}
	}
	v2Success(w, r, map[string]any{"playerAudits": players, "systemJobs": jobs, "page": page})
}

func validBackupPlayerReceipt(r store.BackupPlayerReceipt) bool {
	if !identity.ValidUUID(r.Operation) || !identity.ValidUUID(r.Player) || r.Skipped < 0 || r.Skipped > 95 || len(r.Error) > 512 {
		return false
	}
	if r.Stage == "FAILED" {
		return r.Receipt == ""
	}
	if r.Stage != "SYNC_COMMITTED" || !bridge.ValidMessageID(r.PreID) || len(r.PreID) > 40 || len(r.Receipt) > 255 {
		return false
	}
	pieces := strings.Split(r.Receipt, ":")
	return len(pieces) == 4 && pieces[0] == "youermodsync-v1" && pieces[1] == r.Operation && identity.ValidUUID(pieces[2]) && len(pieces[3]) == 64 && strings.Trim(pieces[3], "0123456789abcdef") == ""
}

func (s *Server) recordBackupRestoreProgress(ctx context.Context, raw []byte) error {
	var event struct {
		Job       string          `json:"jobId"`
		Operation string          `json:"operationId"`
		Status    string          `json:"status"`
		Step      string          `json:"currentStep"`
		PreBackup string          `json:"preBackupRunId"`
		Log       string          `json:"log"`
		Reconcile json.RawMessage `json:"reconcileReport"`
	}
	if bridge.Decode(raw, &event) != nil || len(event.Job) > 40 || !bridge.ValidMessageID(event.Job) ||
		!identity.ValidUUID(event.Operation) || len([]rune(event.Log)) > 500 || len(event.Reconcile) > 8000 {
		return bridge.ErrProtocol
	}
	job, err := s.Store.BackupRestoreJob(ctx, event.Job)
	if err != nil {
		return err
	}
	if job.Operation != event.Operation {
		return store.ErrConflict
	}
	if job.FinishedAt != nil {
		if job.Status == event.Status {
			return nil
		}
		return store.ErrConflict
	}
	if event.PreBackup != "" {
		run, err := s.Store.BackupRun(ctx, event.PreBackup)
		if err != nil {
			return err
		}
		if run.Status != "SUCCEEDED" || run.Source != "pre_rollback" || (job.Type != "CLUSTER_BATCH" && run.Asset != "world:"+job.Target) {
			return store.ErrConflict
		}
		if job.PreBackup != nil && *job.PreBackup != event.PreBackup {
			return store.ErrConflict
		}
		job.PreBackup = &event.PreBackup
	}
	previous := job.Status
	switch event.Status {
	case "RUNNING":
		if previous == "AWAITING_APPROVAL" || (event.Step == "RESUME_CLUSTER" &&
			(job.Step != "AWAITING_APPROVAL" && job.Step != "RESUME_CLUSTER" || !verifiedBackupReconcile(job.Reconcile))) {
			return store.ErrConflict
		}
	case "AWAITING_APPROVAL":
		if job.Type != "CLUSTER_BATCH" || event.Step != "AWAITING_APPROVAL" || job.PreBackup == nil || !verifiedBackupReconcile(event.Reconcile) {
			return store.ErrConflict
		}
		job.Reconcile = event.Reconcile
	case "SUCCEEDED":
		expected := "START_AND_VERIFY"
		if job.Type == "CLUSTER_BATCH" {
			expected = "RESUME_CLUSTER"
			if !verifiedBackupReconcile(job.Reconcile) {
				return store.ErrConflict
			}
		}
		if previous != "RUNNING" || event.Step != expected || job.PreBackup == nil {
			return store.ErrConflict
		}
	case "FAILED":
	default:
		return bridge.ErrProtocol
	}
	index, older := -1, -1
	for i, step := range job.Steps {
		if step.Key == event.Step {
			index = i
		}
		if step.Key == job.Step {
			older = i
		}
	}
	if index < 0 || index < older {
		return store.ErrConflict
	}
	if job.Steps[index].Key == "RESTORE_FILES" || job.Steps[index].Key == "RESTORE_DBS" {
		if job.PreBackup == nil {
			return store.ErrConflict
		}
	}
	now := time.Now().UTC()
	for i := 0; i < index; i++ {
		if job.Steps[i].Status != "DONE" {
			job.Steps[i].Status, job.Steps[i].At = "DONE", &now
		}
	}
	current := &job.Steps[index]
	current.Status, current.At, event.Log = event.Status, &now, strings.TrimSpace(event.Log)
	job.Step, job.Status, job.Progress = event.Step, event.Status, index*100/len(job.Steps)
	if job.Status == "SUCCEEDED" {
		current.Status = "DONE"
		job.Progress, job.FinishedAt = 100, &now
	}
	if job.Status == "FAILED" {
		job.FinishedAt = &now
		if event.Log != "" {
			job.Error = &event.Log
		}
	}
	if job.Status == "AWAITING_APPROVAL" {
		current.Status = "WAITING"
	}
	if event.Log != "" {
		job.Logs = append(job.Logs, event.Log)
		if len(job.Logs) > 250 {
			job.Logs = job.Logs[len(job.Logs)-250:]
		}
	}
	return s.Store.UpdateBackupRestore(ctx, previous, job)
}
