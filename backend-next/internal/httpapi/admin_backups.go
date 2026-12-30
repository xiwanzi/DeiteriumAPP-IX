package httpapi

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/bridge"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/identity"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

func (s *Server) registerBackups(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/v1/admin/backups/overview", s.backupOverview)
	mux.HandleFunc("GET /api/v1/admin/backups/runs", s.backupRuns)
	mux.HandleFunc("POST /api/v1/admin/backups/runs/trigger", s.backupTrigger)
	mux.HandleFunc("POST /api/v1/admin/backups/runs/{runId}/pin", s.backupPin)
	mux.HandleFunc("GET /api/v1/admin/backups/players/snapshots", s.backupPlayerSnapshots)
	mux.HandleFunc("POST /api/v1/admin/backups/players/inspect-in-game", s.backupInspectPlayer)
	mux.HandleFunc("POST /api/v1/admin/backups/players/restore", s.backupRestorePlayer)
	mux.HandleFunc("POST /api/v1/admin/backups/restore/preflight", s.backupPreflight)
	mux.HandleFunc("POST /api/v1/admin/backups/restore/execute", s.backupExecuteSystem)
	mux.HandleFunc("POST /api/v1/admin/backups/restore/{jobId}/resume", s.backupResumeSystem)
	mux.HandleFunc("GET /api/v1/admin/backups/restore/jobs", s.backupRestoreJobs)
	mux.HandleFunc("GET /api/v1/admin/backups/restore/{jobId}/events", s.backupRestoreEvents)
	mux.HandleFunc("GET /api/v1/admin/backups/audits", s.backupAudits)
	mux.HandleFunc("GET /bridge/backup/v1/connect", s.backupAgentSocket)
}

func (s *Server) backupPermission(w http.ResponseWriter, r *http.Request, permission string) (store.Session, bool) {
	session, err := s.authenticate(r)
	if err == nil {
		var allowed bool
		allowed, err = s.Store.HasPermission(r.Context(), session.User.ID, permission)
		if err == nil && !allowed {
			err = ErrForbidden
		}
	}
	if err != nil {
		failError(w, r, err)
	}
	return session, err == nil
}

func backupFail(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, store.ErrBackupGate):
		failure(w, r, http.StatusForbidden, "ROLLBACK_GATE_LOCKED", "该资产的回档开关已关闭。")
	case errors.Is(err, sql.ErrNoRows):
		failure(w, r, http.StatusNotFound, "NOT_FOUND", "找不到指定的灾备记录。")
	case errors.Is(err, store.ErrConflict):
		failure(w, r, http.StatusConflict, "BACKUP_CONFLICT", "已有互斥操作或请求内容与原操作不符。")
	case errors.Is(err, errBackupAgentOffline), errors.Is(err, bridge.ErrNodeOffline):
		failure(w, r, http.StatusServiceUnavailable, "BACKUP_AGENT_OFFLINE", "目标灾备代理或游戏节点当前不可用。")
	case errors.Is(err, errBackupAgentDeclined):
		failure(w, r, http.StatusConflict, "BACKUP_AGENT_DECLINED", "灾备代理拒绝执行该任务。")
	case errors.Is(err, context.DeadlineExceeded):
		failure(w, r, http.StatusServiceUnavailable, "BACKUP_RESULT_UNKNOWN", "尚未收到确定回执，请查询原操作。")
	default:
		failError(w, r, err)
	}
}

func backupPage(r *http.Request) (int, error) {
	raw := r.URL.Query().Get("page")
	if raw == "" {
		return 1, nil
	}
	page, err := strconv.Atoi(raw)
	if err != nil || page < 1 || page > 1000 {
		return 0, bridge.ErrProtocol
	}
	return page, nil
}

func (s *Server) backupOverview(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.backupPermission(w, r, "backup.read"); !ok {
		return
	}
	overview, err := s.Store.BackupOverview(r.Context())
	if err != nil {
		backupFail(w, r, err)
		return
	}
	v2Success(w, r, overview)
}

func (s *Server) backupRuns(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.backupPermission(w, r, "backup.read"); !ok {
		return
	}
	page, err := backupPage(r)
	q := r.URL.Query()
	layer, asset, batch := q.Get("layer"), q.Get("assetKey"), q.Get("batchId")
	if err != nil || len(layer) > 16 || len(asset) > 64 || len(batch) > 40 {
		backupFail(w, r, bridge.ErrProtocol)
		return
	}
	items, batches, err := s.Store.BackupRuns(r.Context(), layer, asset, batch, page)
	if err != nil {
		backupFail(w, r, err)
		return
	}
	v2Success(w, r, map[string]any{"items": items, "batches": batches, "page": page})
}

func (s *Server) backupTrigger(w http.ResponseWriter, r *http.Request) {
	session, ok := s.backupPermission(w, r, "backup.manage")
	if !ok {
		return
	}
	var in struct {
		Asset string `json:"assetKey"`
		Pin   bool   `json:"pin"`
		Note  string `json:"pinNote"`
	}
	if body(w, r, &in) != nil || len([]rune(in.Note)) > 255 || backupAssetHost(in.Asset) == "" {
		backupFail(w, r, bridge.ErrProtocol)
		return
	}
	agent, ok := s.Config.BackupAgentForHost(backupAssetHost(in.Asset))
	if !ok || !s.backupAgents.can(agent.ID, "agent.run.trigger") {
		backupFail(w, r, errBackupAgentOffline)
		return
	}
	batch := "b_" + time.Now().In(time.FixedZone("SGT", 8*3600)).Format("20060102_150405")
	run, fresh, err := s.Store.CreateBackupRun(r.Context(), agent.ID, in.Asset, session.User.ID, batch, in.Pin, strings.TrimSpace(in.Note))
	if err != nil {
		backupFail(w, r, err)
		return
	}
	if fresh {
		ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
		defer cancel()
		_, err = s.backupAgents.call(ctx, agent.ID, "agent.run.trigger", run)
		if errors.Is(err, errBackupAgentDeclined) {
			now := time.Now().UTC()
			run.Status, run.FinishedAt = "FAILED", &now
			_ = s.Store.RecordBackupRun(r.Context(), agent.ID, run)
		}
		if err != nil {
			backupFail(w, r, err)
			return
		}
	}
	v2Success(w, r, map[string]any{"runId": run.ID, "batchId": run.Batch})
}

func (s *Server) backupPin(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.backupPermission(w, r, "backup.manage"); !ok {
		return
	}
	var in struct {
		Pinned *bool  `json:"pinned"`
		Note   string `json:"pinNote"`
	}
	runID := r.PathValue("runId")
	if body(w, r, &in) != nil || in.Pinned == nil || len([]rune(in.Note)) > 255 || !bridge.ValidMessageID(runID) || len(runID) > 40 {
		backupFail(w, r, bridge.ErrProtocol)
		return
	}
	run, err := s.Store.BackupRun(r.Context(), runID)
	if err != nil {
		backupFail(w, r, err)
		return
	}
	if run.Status != "SUCCEEDED" || run.KopiaID == nil {
		backupFail(w, r, store.ErrConflict)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	raw, err := s.backupAgents.call(ctx, run.Agent, "agent.snapshot.pin", map[string]any{
		"runId": run.ID, "kopiaSnapshotId": *run.KopiaID, "pinned": *in.Pinned, "pinNote": in.Note,
	})
	if err != nil {
		backupFail(w, r, err)
		return
	}
	var ack struct {
		Pinned   *bool  `json:"pinned"`
		Snapshot string `json:"kopiaSnapshotId"`
	}
	if bridge.Decode(raw, &ack) != nil || ack.Pinned == nil || *ack.Pinned != *in.Pinned || ack.Snapshot != *run.KopiaID {
		backupFail(w, r, bridge.ErrProtocol)
		return
	}
	result, err := s.Store.PinBackupRun(r.Context(), run, *in.Pinned, strings.TrimSpace(in.Note))
	if err != nil {
		backupFail(w, r, err)
		return
	}
	v2Success(w, r, result)
}

func survivalBackupNode(id string) bool { return id == "amiya" || id == "odyssey" }

func (s *Server) backupPlayerSnapshots(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.backupPermission(w, r, "backup.read"); !ok {
		return
	}
	query, domain := strings.TrimSpace(r.URL.Query().Get("q")), r.URL.Query().Get("domain")
	if domain == "" {
		domain = "survival"
	}
	if len([]rune(query)) > 64 || (domain != "survival" && domain != "mek") {
		backupFail(w, r, bridge.ErrProtocol)
		return
	}
	players, err := s.Store.BackupPlayerSnapshots(r.Context(), query, domain)
	if err != nil {
		backupFail(w, r, err)
		return
	}
	for i := range players {
		p, e := s.Core.Player("", players[i].UUID)
		if e == nil && p.Online && survivalBackupNode(p.ServerID) {
			players[i].Online, players[i].Server = true, p.ServerID
		}
	}
	notice := ""
	if domain == "mek" {
		notice = "MEK 玩家背包仅随文件备份保护，在线恢复关闭。"
	}
	gate := domain == "survival" && s.Store.BackupGate(r.Context(), "domain:survival") == nil && !playerRecoveryBusy()
	v2Success(w, r, map[string]any{"players": players, "domainNotice": notice, "canRestore": gate})
}

func (s *Server) backupInspectPlayer(w http.ResponseWriter, r *http.Request) {
	actor, ok := s.backupPermission(w, r, "backup.manage")
	if !ok {
		return
	}
	var in struct {
		ID     string `json:"snapshotId"`
		GameID string `json:"gmGameId"`
	}
	if body(w, r, &in) != nil || !bridge.ValidMessageID(in.ID) || len(in.ID) > 40 || !identity.ValidGameID(in.GameID) {
		backupFail(w, r, bridge.ErrProtocol)
		return
	}
	snap, err := s.Store.FindBackupSnapshot(r.Context(), in.ID)
	if err != nil {
		backupFail(w, r, err)
		return
	}
	if snap.Domain != "survival" || !snap.Expires.After(time.Now()) {
		backupFail(w, r, sql.ErrNoRows)
		return
	}
	operator, err := s.Core.Player(in.GameID, "")
	if err != nil {
		backupFail(w, r, store.ErrConflict)
		return
	}
	command := "/dcore snapshot inspect " + snap.ID
	audit := store.BackupPlayerOperation{ID: newBackupUUID(), Incident: "GM-INSPECT", ActorID: actor.User.ID,
		ActorName: actor.User.GameID, Player: snap.PlayerUUID, Name: snap.PlayerName, Domain: snap.Domain,
		Node: operator.ServerID, Snapshot: snap.ID, Reason: "游戏内只读核查", Stage: "COMMAND_RETURNED", Receipt: command}
	pushed := false
	var preview struct {
		Data struct {
			Slots []string `json:"slots"`
		} `json:"data"`
	}
	if operator.Online && survivalBackupNode(operator.ServerID) {
		ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
		defer cancel()
		op, callErr := s.coreCall(ctx, actor.User.ID, audit.ID, operator.ServerID, "core.snapshot.inspect_in_game", map[string]string{
			"snapshotId": snap.ID, "gmPlayerUuid": operator.PlayerUUID, "gmGameId": operator.GameID, "sessionEpoch": operator.SessionEpoch,
		})
		pushed = callErr == nil && op.State == "COMPLETED"
		if pushed {
			audit.Stage = "PUSHED_TO_GM"
			if json.Unmarshal(op.Result, &preview) != nil || !validBackupSlotCount(len(preview.Data.Slots)) {
				preview.Data.Slots = nil
			}
		}
	}
	if err = s.Store.WriteBackupInspect(r.Context(), audit); err != nil {
		backupFail(w, r, err)
		return
	}
	v2Success(w, r, map[string]any{"command": command, "pushed": pushed, "slots": preview.Data.Slots})
}

func validBackupSlotCount(n int) bool { return n == 68 || n == 95 }

func (s *Server) backupRestorePlayer(w http.ResponseWriter, r *http.Request) {
	actor, ok := s.backupPermission(w, r, "backup.rollback")
	if !ok {
		return
	}
	var in struct {
		Operation string `json:"operationId"`
		Incident  string `json:"incidentId"`
		Player    string `json:"playerUuid"`
		Domain    string `json:"domain"`
		Snapshot  string `json:"sourceSnapshotId"`
		Reason    string `json:"reason"`
	}
	if body(w, r, &in) != nil {
		backupFail(w, r, bridge.ErrProtocol)
		return
	}
	if in.Domain == "mek" {
		failure(w, r, 403, "DOMAIN_ROLLBACK_DISABLED", "MEK 独立域禁用玩家回档。")
		return
	}
	if in.Domain != "survival" || !identity.ValidUUID(in.Operation) || !identity.ValidUUID(in.Player) ||
		!bridge.ValidMessageID(in.Snapshot) || len(in.Snapshot) > 40 || !backupIncident(in.Incident, in.Reason) ||
		(r.Header.Get("Idempotency-Key") != "" && r.Header.Get("Idempotency-Key") != in.Operation) {
		backupFail(w, r, bridge.ErrProtocol)
		return
	}
	operator, err := s.Core.Player("", in.Player)
	if err != nil {
		backupFail(w, r, store.ErrConflict)
		return
	}
	if operator.Online && !survivalBackupNode(operator.ServerID) {
		failure(w, r, 409, "PLAYER_NOT_IN_SURVIVAL", "玩家当前所在节点不属于生存域。")
		return
	}
	if playerRecoveryBusy() {
		failure(w, r, 409, "RECOVERY_BUSY", "正在维护或恢复世界，请稍后核对。")
		return
	}
	if err = s.Store.BackupGate(r.Context(), "domain:survival"); err != nil {
		backupFail(w, r, err)
		return
	}
	if (operator.Online && !s.backupCoreReady(operator.ServerID, false)) ||
		(!operator.Online && !(s.backupCoreReady("amiya", true) && s.backupCoreReady("odyssey", true))) {
		backupFail(w, r, bridge.ErrNodeOffline)
		return
	}
	op, fresh, err := s.Store.BeginBackupPlayerRestore(r.Context(), store.BackupPlayerOperation{
		ID: in.Operation, Incident: strings.TrimSpace(in.Incident), ActorID: actor.User.ID,
		ActorName: actor.User.GameID, Player: in.Player, Domain: in.Domain, Snapshot: in.Snapshot,
		Node: operator.ServerID, Reason: strings.TrimSpace(in.Reason),
	}, operator.Online)
	if err != nil {
		backupFail(w, r, err)
		return
	}
	if op.Stage == "AWAITING_SYNC_PROOF" {
		ctx, cancel := context.WithTimeout(r.Context(), 12*time.Second)
		defer cancel()
		var reply store.CoreOperation
		if fresh {
			reply, err = s.coreCall(ctx, actor.User.ID, "backup:"+op.ID, op.Node, "core.player.restore_inventory", map[string]string{
				"operationId": op.ID, "playerUuid": op.Player, "domain": op.Domain, "sourceSnapshotId": op.Snapshot,
				"sessionEpoch": operator.SessionEpoch,
			})
		} else {
			reply, err = s.Store.CoreOperationByRequest(ctx, actor.User.ID, "backup:"+op.ID)
		}
		if err != nil {
			backupFail(w, r, context.DeadlineExceeded)
			return
		}
		var wrapper struct {
			Data json.RawMessage `json:"data"`
		}
		var receipt store.BackupPlayerReceipt
		if reply.State != "COMPLETED" || json.Unmarshal(reply.Result, &wrapper) != nil ||
			bridge.Decode(wrapper.Data, &receipt) != nil || receipt.Operation != op.ID || receipt.Player != op.Player ||
			!validBackupPlayerReceipt(receipt) {
			backupFail(w, r, context.DeadlineExceeded)
			return
		}
		op, err = s.Store.FinishBackupPlayerRestore(r.Context(), reply.NodeID, receipt)
		if err != nil {
			backupFail(w, r, err)
			return
		}
	}
	v2Success(w, r, op)
}

func (s *Server) backupCoreReady(node string, offline bool) bool {
	var status struct {
		Ready   bool `json:"backupInventoryReady"`
		Offline bool `json:"backupOfflineReady"`
	}
	return s.Core.Online(node) && json.Unmarshal(s.Core.Status(node), &status) == nil && status.Ready && (!offline || status.Offline)
}

func backupIncident(incident, reason string) bool {
	incident, reason = strings.TrimSpace(incident), strings.TrimSpace(reason)
	return incident != "" && reason != "" && len([]rune(incident)) <= 64 && len([]rune(reason)) <= 255
}
