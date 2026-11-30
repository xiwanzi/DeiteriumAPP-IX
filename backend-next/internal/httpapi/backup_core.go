package httpapi

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"github.com/coder/websocket"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/bridge"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/config"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/identity"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

func (s *Server) backupCoreMessage(ctx context.Context, node config.Node, c *websocket.Conn, e bridge.Envelope) (bool, error) {
	switch e.Type {
	case "core.snapshot.index", "core.player.restore_pending", "core.player.restore_result":
	default:
		return false, nil
	}
	if node.InventoryDomain != "survival" || !survivalBackupNode(node.ID) {
		return true, s.coreAck(ctx, c, e, 0, false, bridge.ErrProtocol)
	}
	switch e.Type {
	case "core.snapshot.index":
		var in store.BackupSnapshotIndex
		now := time.Now()
		if bridge.Decode(e.Payload, &in) != nil || !bridge.ValidMessageID(e.EventID) || !bridge.ValidMessageID(in.ID) ||
			len(in.ID) > 40 || !identity.ValidUUID(in.PlayerUUID) || !identity.ValidGameID(in.PlayerName) || in.Domain != "survival" ||
			in.Bytes <= 0 || in.Bytes > 8<<20 || in.ExpLevel < 0 || len(in.History) > 128 || len([]rune(in.Location)) > 128 ||
			in.Created.Before(now.Add(-14*24*time.Hour)) || in.Created.After(now.Add(5*time.Minute)) {
			return true, s.coreAck(ctx, c, e, 0, false, bridge.ErrProtocol)
		}
		switch in.Trigger {
		case "death", "switch", "quit", "periodic", "pre_rollback":
		default:
			return true, s.coreAck(ctx, c, e, 0, false, bridge.ErrProtocol)
		}
		if in.RestoreOperation != "" && (in.Trigger != "pre_rollback" || !identity.ValidUUID(in.RestoreOperation)) {
			return true, s.coreAck(ctx, c, e, 0, false, bridge.ErrProtocol)
		}
		removed, err := s.Store.AddBackupSnapshot(ctx, node.ID, in)
		if err != nil {
			return true, s.coreAck(ctx, c, e, 0, false, err)
		}
		return true, sendSocket(ctx, c, "core.event.result", e.RequestID, map[string]any{
			"eventId": e.EventID, "status": "committed", "prunedSnapshotIds": removed,
		})
	case "core.player.restore_pending":
		var q struct {
			Player string `json:"playerUuid"`
		}
		if e.RequestID == "" || bridge.Decode(e.Payload, &q) != nil || !identity.ValidUUID(q.Player) {
			return true, bridge.ErrProtocol
		}
		op, err := s.Store.PendingBackupOperation(ctx, q.Player)
		if errors.Is(err, sql.ErrNoRows) {
			return true, sendSocket(ctx, c, "core.player.restore_pending.result", e.RequestID, map[string]any{"known": true, "restore": nil})
		}
		if err != nil {
			return true, sendSocket(ctx, c, "core.player.restore_pending.result", e.RequestID, map[string]any{"known": false})
		}
		return true, sendSocket(ctx, c, "core.player.restore_pending.result", e.RequestID, map[string]any{
			"known": true, "restore": map[string]string{"operationId": op.ID, "playerUuid": op.Player, "domain": op.Domain, "sourceSnapshotId": op.Snapshot},
		})
	case "core.player.restore_result":
		var result store.BackupPlayerReceipt
		if bridge.Decode(e.Payload, &result) != nil || !validBackupPlayerReceipt(result) {
			return true, s.coreAck(ctx, c, e, 0, false, bridge.ErrProtocol)
		}
		_, err := s.Store.FinishBackupPlayerRestore(ctx, node.ID, result)
		return true, s.coreAck(ctx, c, e, 0, false, err)
	}
	return false, nil
}
