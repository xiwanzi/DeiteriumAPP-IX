package httpapi

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"slices"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/bridge"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/config"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/identity"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

const reservationActor = "reservation"
const reservationGrant = "reservation.entitlement"
const reservationNode = "amiya"

func (s *Server) acceptReservationArrival(ctx context.Context, node config.Node, e bridge.Envelope) (int64, bool, error) {
	var event store.ReservationArrival
	if !s.Config.HasNode(node.ID) || !slices.Contains([]string{"amiya", "login", "odyssey", "mek"}, node.ID) ||
		bridge.Decode(e.Payload, &event) != nil || !identity.ValidUUID(event.PlayerUUID) || !identity.ValidUUID(event.SessionEpoch) ||
		e.EventID != "arrival_"+store.Digest([]byte(event.SessionEpoch))[:32] || event.ArrivedAt <= 0 || event.ArrivedAt > 253402300799999 {
		return 0, false, bridge.ErrProtocol
	}
	return s.Store.RecordReservationArrival(ctx, node.ID, event)
}

type reservationResult struct{ state, detail, receipt string }

func reservationRetry(detail string) reservationResult { return reservationResult{"RETRY", detail, ""} }
func reservationReview(detail string) reservationResult {
	return reservationResult{"REVIEW", detail, ""}
}

func (s *Server) reservationClock() {
	defer close(s.reservationDone)
	titleReady := false
	for s.ctx.Err() == nil {
		ctx, cancel := context.WithTimeout(s.ctx, 20*time.Second)
		run, err := s.Store.PlanReservationRewards(ctx)
		if err == nil && !titleReady {
			var approved bool
			if s.Store.DB.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM reservation_job j JOIN reservation_campaign c ON c.id=j.campaign
     WHERE j.campaign=? AND j.status IN ('SCHEDULED','RUNNING','CATCH_UP') AND c.phase<>'draft' AND c.cutoff=j.opens_at AND c.rules_version='openbeta-v1')`, store.BetaCampaign).Scan(&approved) == nil && approved {
				titleReady = s.Store.EnsureReservationTitle(ctx) == nil
				if !titleReady {
					log.Print("reservation: title catalog conflict or unavailable")
				}
			}
		}
		cancel()
		pause := 10 * time.Second
		if err != nil && s.ctx.Err() == nil {
			log.Print("reservation: settlement check failed, will resume from ledger")
		}
		if run && err == nil {
			start := time.Now()
			for i := 0; i < 64 && s.ctx.Err() == nil && time.Since(start) < 15*time.Second; i++ {
				r, leaseErr := s.Store.LeaseReservationReward(s.ctx)
				if errors.Is(leaseErr, sql.ErrNoRows) {
					break
				}
				if errors.Is(leaseErr, store.ErrConflict) {
					continue
				}
				if leaseErr != nil {
					log.Print("reservation: lease failed, will resume from ledger")
					break
				}
				pause = 200 * time.Millisecond
				ctx, cancel = context.WithTimeout(s.ctx, 15*time.Second)
				result := s.dispatchReservationReward(ctx, r)
				cancel()
				ctx, cancel = context.WithTimeout(s.ctx, 4*time.Second)
				err = s.Store.FinishReservationReward(ctx, r, result.state, result.detail, result.receipt)
				cancel()
				if err != nil && s.ctx.Err() == nil {
					log.Print("reservation: receipt write interrupted, lease recovery enabled")
				}
			}
		}
		select {
		case <-s.ctx.Done():
			return
		case <-time.After(pause):
		}
	}
}

// The same command, recipient, payload and order key are retained across restarts.
// A timeout first reconciles the original journal. Only replay-safe operations
// are requeued and only under the existing RPC operation ID.
func (s *Server) reservationRPC(ctx context.Context, actor, key, node, command string, payload any) (store.CoreOperation, error) {
	previous, err := s.Store.CoreOperationByRequest(ctx, actor, key)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return previous, err
	}
	if err == nil {
		raw, encodeErr := json.Marshal(payload)
		if encodeErr != nil || previous.NodeID != node || previous.Command != command || string(previous.Payload) != string(raw) {
			return previous, store.ErrConflict
		}
		if previous.State == "SENT" || previous.State == "PROCESSING" || previous.State == "UNKNOWN" {
			if !s.Core.Online(node) {
				return previous, bridge.ErrNodeOffline
			}
			previous, err = s.QueryCoreOperation(ctx, previous.ID)
			if err != nil {
				return previous, err
			}
		}
		var report struct {
			Error *CoreError `json:"error"`
		}
		_ = json.Unmarshal(previous.Result, &report)
		expired := previous.State == "FAILED" && report.Error != nil && report.Error.Code == "COMMAND_EXPIRED"
		if previous.State == "UNKNOWN" || expired {
			if !s.Core.Online(node) {
				return previous, bridge.ErrNodeOffline
			}
			if command == reservationGrant {
				_, err = s.Store.DB.ExecContext(ctx, `UPDATE core_operations SET state='QUEUED',result=NULL,expires_at=DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 60 SECOND),updated_at=UTC_TIMESTAMP(6)
    WHERE operation_id=? AND actor_id=? AND client_request_id=? AND command_type=? AND state=?`, previous.ID, reservationActor, key, reservationGrant, previous.State)
			} else if command == supplyEditorImport && expired {
				_, err = s.Store.DB.ExecContext(ctx, `UPDATE core_operations SET state='QUEUED',result=NULL,expires_at=DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 60 SECOND),updated_at=UTC_TIMESTAMP(6)
    WHERE operation_id=? AND actor_id=? AND client_request_id=? AND command_type=? AND state='FAILED'`, previous.ID, supplyEditorActor, key, supplyEditorImport)
			} else {
				err = s.Store.RetryCore(ctx, previous.ID)
			}
			if err != nil {
				return previous, err
			}
		} else if previous.State != "QUEUED" {
			return previous, nil
		}
	}
	if !s.Core.Online(node) {
		return store.CoreOperation{}, bridge.ErrNodeOffline
	}
	return s.CoreCall(ctx, actor, key, node, command, payload)
}

func (s *Server) dispatchReservationReward(ctx context.Context, r store.ReservationReward) reservationResult {
	switch r.Kind {
	case "limited":
		err := s.Store.DeliverReservationTickets(ctx, r)
		if errors.Is(err, store.ErrConflict) {
			return reservationReview("TICKET_CONFLICT")
		}
		if err != nil {
			return reservationRetry("TICKET_PENDING")
		}
		return reservationResult{"DONE", "LIMITED", r.ID}
	case "credit", "weapon_xp_card_rare", "weapon_xp_card_advanced":
		return s.reservationMail(ctx, r)
	case "pioneer", "pass_ration", "printstream_skin":
		return s.reservationEntitlement(ctx, r)
	default:
		return reservationResult{"MAPPING", "MAPPING_REQUIRED", ""}
	}
}

func (s *Server) reservationEntitlement(ctx context.Context, r store.ReservationReward) reservationResult {
	node := reservationNode
	if r.Kind == "pioneer" {
		if !s.Store.ReservationPioneerReady(ctx) {
			return reservationRetry("TITLE_CATALOG")
		}
	} else if r.Kind == "printstream_skin" {
		node = "login"
	} else {
		bundle, err := s.Store.LatestPassBundle(ctx)
		if err != nil {
			return reservationRetry("PASS_CATALOG")
		}
		var valid bool
		for _, season := range bundle.LiveSeasons {
			if season.SeasonID == "s1_qicheng" && season.Offers.Ration.Title == "源石配给" && season.Offers.Custom.Title == "协议定制" && season.StartsAt <= time.Now().UnixMilli() && time.Now().UnixMilli() < season.EndsAt {
				valid = true
			}
		}
		if !valid {
			return reservationRetry("PASS_SEASON_MISMATCH")
		}
	}
	payload := map[string]string{"orderId": r.ID, "playerUuid": r.PlayerUUID, "reward": r.Kind}
	op, err := s.reservationRPC(ctx, reservationActor, r.ID, node, reservationGrant, payload)
	if errors.Is(err, store.ErrConflict) {
		return reservationReview("GRANT_CONFLICT")
	}
	if err != nil {
		return reservationRetry("GRANT_QUERY")
	}
	if op.State == "FAILED" {
		return reservationReview("GRANT_DENIED")
	}
	var proof struct{ OrderID, PlayerUUID, Reward, Status string }
	if CoreResult(op, &proof) != nil {
		return reservationRetry("GRANT_PENDING")
	}
	if proof.OrderID != r.ID || proof.PlayerUUID != r.PlayerUUID || proof.Reward != r.Kind || !slices.Contains([]string{"GRANTED", "OWNED"}, proof.Status) {
		return reservationReview("GRANT_PROOF")
	}
	return reservationResult{"DONE", proof.Status, op.ID}
}

// Import only the two registry items approved for this campaign. This publishes
// immutable catalog metadata, never a draw pool or a price change.
func (s *Server) reservationCard(ctx context.Context, r store.ReservationReward) (store.ItemVersion, error) {
	var item store.ItemVersion
	if r.Kind != "weapon_xp_card_rare" && r.Kind != "weapon_xp_card_advanced" {
		return item, store.ErrConflict
	}
	node, err := s.node(reservationNode)
	if err != nil || node.ItemPrefix == "" || !node.ClaimEnabled || node.InventoryDomain != "survival" {
		return item, bridge.ErrNodeOffline
	}
	in := supplyEditorSelection{}
	if err = s.Store.DB.QueryRowContext(ctx, `SELECT item_id,display_name FROM liveops_pass_virtual_assets WHERE asset_key=? AND kind='ITEM_TEMPLATE' AND enabled=TRUE`, r.Kind).Scan(&in.ItemID, &in.Name); err != nil {
		return item, err
	}
	names := map[string]string{"weapon_xp_card_rare": "高级武器经验卡", "weapon_xp_card_advanced": "中级武器经验卡"}
	if in.ItemID != "deuterium_pve:"+r.Kind || in.Name != names[r.Kind] {
		return item, store.ErrConflict
	}
	ref := in.reference(node.ItemPrefix)
	current, err := s.Store.SupplyEditorItem(ctx, node.ID, node.ItemPrefix+"gacha_", ref)
	if errors.Is(err, sql.ErrNoRows) {
		key := store.SupplyEditorOperationKey(node.ID, supplyEditorImport, ref, 0)
		op, e := s.reservationRPC(ctx, supplyEditorActor, key, node.ID, supplyEditorImport, struct {
			supplyEditorSelection
			CatalogVersion int64 `json:"catalogVersion"`
		}{in, 0})
		if e != nil {
			return item, e
		}
		if op.State != "COMPLETED" {
			return item, bridge.ErrNodeOffline
		}
		current, err = s.Store.SupplyEditorItem(ctx, node.ID, node.ItemPrefix+"gacha_", ref)
	}
	if err != nil {
		return item, err
	}
	item = current.ItemVersion
	if current.Archived || current.StackData != "" || item.ItemID != in.ItemID || item.ItemRef != ref || item.Revision != 1 || len(item.PayloadSHA256) != 64 || item.Codec != "bukkit-bytes-v1" || item.InventoryDomain != "survival" ||
		!slices.Contains(item.CompatibleServerIDs, reservationNode) || int64(r.Quantity) > item.MaxQuantity {
		return store.ItemVersion{}, store.ErrConflict
	}
	return item, nil
}

func reservationMailPayload(r store.ReservationReward, item store.ItemVersion) (map[string]any, string) {
	attachments := []map[string]any{}
	servers := []string{reservationNode}
	snap := map[string]any{"schemaVersion": 1, "orderId": r.ID, "recipientUuid": r.PlayerUUID, "inventoryDomain": "survival", "allowedServerIds": servers}
	if r.Kind == "credit" {
		snap["creditAmount"] = r.Quantity // Mail API v3 uses whole credits.
	} else {
		attachments = append(attachments, map[string]any{"itemRef": item.ItemRef, "revision": item.Revision, "quantity": r.Quantity, "payloadSha256": item.PayloadSHA256})
	}
	snap["attachments"] = attachments
	raw, _ := json.Marshal(snap)
	fingerprint := store.Digest(raw)
	title := "公测预约里程碑奖励"
	if r.Source == "squad" {
		title = "公测预约小队奖励"
	}
	return map[string]any{"source": "deuterium-commerce", "deliveryId": r.ID, "orderId": r.ID, "recipientUuid": r.PlayerUUID, "title": title, "body": "感谢参与公测预约，请在现世领取附件。", "sender": "公测预约", "snapshotJson": string(raw), "snapshotSha256": fingerprint, "allowedServerIds": servers, "inventoryDomain": "survival"}, fingerprint
}

func reservationMailProof(r store.ReservationReward, hash string, proof store.MailReceipt) reservationResult {
	if proof.DeliveryID != r.ID || proof.OrderID != r.ID || proof.Source != "deuterium-commerce" || proof.RecipientUUID != r.PlayerUUID || proof.SnapshotSHA256 != hash ||
		proof.InventoryDomain != "survival" || !slices.Equal(proof.AllowedServerIDs, []string{reservationNode}) || proof.Revision < 1 {
		return reservationReview("MAIL_CONFLICT")
	}
	switch proof.Status {
	case "CLAIMED":
		return reservationResult{"DONE", "CLAIMED", hash}
	case "CREATED", "CLAIMING":
		return reservationResult{"MAILED", proof.Status, hash}
	default:
		return reservationReview("MAIL_UNCERTAIN")
	}
}

func (s *Server) reservationMail(ctx context.Context, r store.ReservationReward) reservationResult {
	var item store.ItemVersion
	var err error
	if r.Kind != "credit" {
		item, err = s.reservationCard(ctx, r)
		if errors.Is(err, store.ErrConflict) {
			return reservationReview("CARD_MISMATCH")
		}
		if err != nil {
			return reservationRetry("CARD_CATALOG")
		}
	}
	payload, hash := reservationMailPayload(r, item)
	proof, err := s.Store.MailReceipt(ctx, r.ID)
	if err == nil {
		return reservationMailProof(r, hash, proof)
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return reservationRetry("MAIL_LOOKUP")
	}
	prior, err := s.Store.CoreOperationByRequest(ctx, reservationActor, r.ID)
	if err == nil {
		if prior.Command != "mailbox.create" || prior.NodeID != reservationNode {
			return reservationReview("ORDER_CONFLICT")
		}
		op, e := s.reservationRPC(ctx, reservationActor, r.ID, reservationNode, "mailbox.create", payload)
		if errors.Is(e, store.ErrConflict) {
			return reservationReview("ORDER_CONFLICT")
		}
		if e != nil {
			return reservationRetry("MAIL_QUERY")
		}
		if op.State == "FAILED" {
			return reservationReview("MAIL_DENIED")
		}
		var data struct {
			Code  string
			Value *store.MailReceipt
		}
		if CoreResult(op, &data) != nil {
			return reservationRetry("MAIL_PENDING")
		}
		if data.Code == "OK" && data.Value != nil {
			return reservationMailProof(r, hash, *data.Value)
		}
		if slices.Contains([]string{"STORAGE_UNAVAILABLE", "UNKNOWN", "CLAIM_IN_PROGRESS"}, data.Code) {
			// Mailbox create is replay-safe by delivery ID. A completed RPC with
			// transient inner status must be retried with the same operation ID too.
			if e = s.Store.RetryCore(ctx, op.ID); e != nil {
				return reservationRetry("MAIL_QUERY")
			}
			return reservationRetry("MAIL_PENDING")
		}
		return reservationReview("MAIL_DENIED")
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return reservationRetry("MAIL_LOOKUP")
	}
	result, err := s.CommerceCore.Execute(ctx, reservationActor, r.ID, "mailbox.create", payload)
	if errors.Is(err, store.ErrConflict) {
		return reservationReview("ORDER_CONFLICT")
	}
	if err != nil || result.Status != "COMPLETED" {
		return reservationRetry("MAIL_PENDING")
	}
	raw, _ := json.Marshal(result.Data["value"])
	if result.Data["code"] != "OK" || json.Unmarshal(raw, &proof) != nil {
		return reservationReview("MAIL_RECEIPT")
	}
	return reservationMailProof(r, hash, proof)
}
