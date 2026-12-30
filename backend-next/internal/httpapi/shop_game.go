package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/identity"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

// All game-server Procurement Center routes share the existing DeuteriumCore node bridge authentication
// (/bridge/v1/shop/* alongside /bridge/v1/pass/* and /bridge/v1/supply/*).
func (s *Server) registerShopGame(mux *http.ServeMux) {
	mux.HandleFunc("GET /bridge/v1/shop/published/revision", s.shopPublishedRevision)
	mux.HandleFunc("GET /bridge/v1/shop/published/bundle", s.shopPublishedBundle)
	mux.HandleFunc("POST /bridge/v1/shop/operator-bag", s.shopUploadOperatorBag)
	mux.HandleFunc("GET /bridge/v1/shop/quota/balance", s.shopQuotaBalance)
	mux.HandleFunc("POST /bridge/v1/shop/quota/credit", s.shopQuotaCredit)
	mux.HandleFunc("POST /bridge/v1/shop/quota/spend", s.shopQuotaSpend)
	mux.HandleFunc("POST /bridge/v1/shop/monthly/grant", s.shopBridgeMonthlyGrant)
	mux.HandleFunc("GET /bridge/v1/shop/monthly/pending", s.shopBridgeMonthlyPending)
	mux.HandleFunc("POST /bridge/v1/shop/monthly/ack", s.shopBridgeMonthlyAck)
}

func shopBridgeFail(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, store.ErrQuotaInsufficient):
		failure(w, r, 409, "INSUFFICIENT_QUOTA", err.Error())
	case errors.Is(err, store.ErrShopNotFound):
		failure(w, r, 404, "SHOP_NOT_FOUND", "未找到对应的采购中心资源。")
	case errors.Is(err, store.ErrShopInvalid):
		failure(w, r, 400, "SHOP_INVALID", err.Error())
	default:
		failError(w, r, err)
	}
}

func (s *Server) shopPublishedRevision(w http.ResponseWriter, r *http.Request) {
	if _, err := s.authenticatePassNode(r); err != nil {
		failError(w, r, err)
		return
	}
	head, err := s.Store.LatestShopRevisionHead(r.Context())
	if err != nil {
		shopBridgeFail(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(head)
}

func (s *Server) shopPublishedBundle(w http.ResponseWriter, r *http.Request) {
	if _, err := s.authenticatePassNode(r); err != nil {
		failError(w, r, err)
		return
	}
	bundle, err := s.Store.LatestShopBundle(r.Context())
	if err != nil {
		shopBridgeFail(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(bundle)
}

func (s *Server) shopUploadOperatorBag(w http.ResponseWriter, r *http.Request) {
	node, err := s.authenticatePassNode(r)
	if err != nil {
		failError(w, r, err)
		return
	}
	var in struct {
		OperatorUUID string              `json:"operatorUuid"`
		OperatorName string              `json:"operatorName"`
		NodeID       string              `json:"nodeId"`
		Slots        []store.PassBagSlot `json:"slots"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2*1024*1024)).Decode(&in); err != nil {
		failure(w, r, 400, "SHOP_BAG_INVALID", "背包快照 JSON 格式无效。")
		return
	}
	if !identity.ValidUUID(strings.ToLower(in.OperatorUUID)) || len(in.Slots) > 41 {
		failure(w, r, 400, "SHOP_BAG_INVALID", "管理员 UUID 或背包槽位数量无效。")
		return
	}
	nodeID := strings.TrimSpace(in.NodeID)
	if nodeID == "" {
		nodeID = node.ID
	}
	if err := s.Store.UpsertShopBagSnapshot(r.Context(), in.OperatorUUID, in.OperatorName, nodeID, in.Slots, 5*time.Minute); err != nil {
		shopBridgeFail(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "slots": len(in.Slots)})
}

func (s *Server) shopQuotaBalance(w http.ResponseWriter, r *http.Request) {
	if _, err := s.authenticatePassNode(r); err != nil {
		failError(w, r, err)
		return
	}
	playerUUID := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("playerUuid")))
	if !identity.ValidUUID(playerUUID) {
		failure(w, r, 400, "SHOP_QUOTA_INVALID", "玩家 UUID 无效。")
		return
	}
	assetKey := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("assetKey")))
	if assetKey == "" {
		assetKey = store.DefaultQuotaAssetKey
	}
	acct, err := s.Store.GetQuotaBalance(r.Context(), playerUUID, assetKey)
	if err != nil {
		shopBridgeFail(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(acct)
}

func (s *Server) shopQuotaCredit(w http.ResponseWriter, r *http.Request) {
	node, err := s.authenticatePassNode(r)
	if err != nil {
		failError(w, r, err)
		return
	}
	var in struct {
		DeliveryKey string `json:"deliveryKey"`
		EntryID     string `json:"entryId"`
		PlayerUUID  string `json:"playerUuid"`
		AssetKey    string `json:"assetKey"`
		Amount      int64  `json:"amount"`
		Source      string `json:"source"`
		Reason      string `json:"reason"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&in); err != nil {
		failure(w, r, 400, "SHOP_QUOTA_INVALID", "武库配额入账请求格式无效。")
		return
	}
	playerUUID := strings.ToLower(strings.TrimSpace(in.PlayerUUID))
	if !identity.ValidUUID(playerUUID) || in.Amount < 1 || in.Amount > 10_000_000 {
		failure(w, r, 400, "SHOP_QUOTA_INVALID", "玩家 UUID 或配额数量无效。")
		return
	}
	entryID := strings.TrimSpace(in.EntryID)
	if entryID == "" {
		key := strings.TrimSpace(in.DeliveryKey)
		if len(key) < 4 {
			failure(w, r, 400, "SHOP_QUOTA_INVALID", "缺少幂等键 deliveryKey 或 entryId。")
			return
		}
		entryID = "qcr_" + store.Digest([]byte(key))[:40]
	}
	assetKey := strings.ToLower(strings.TrimSpace(in.AssetKey))
	if assetKey == "" {
		assetKey = store.DefaultQuotaAssetKey
	}
	source := strings.TrimSpace(in.Source)
	if (assetKey == store.WarzonePoints) != (source == "PVE_ZONE") {
		failure(w, r, 400, "SHOP_QUOTA_INVALID", "战区点数仅由战区结算入账。")
		return
	}
	if source == "" {
		source = "BRIDGE_CREDIT"
	}
	reason := strings.TrimSpace(in.Reason)
	if reason == "" {
		reason = "武库配额入账"
	}
	acct, replay, err := s.Store.MutateQuota(r.Context(), entryID, playerUUID, assetKey, in.Amount, source, reason, "node:"+node.ID, node.ID)
	if err != nil {
		shopBridgeFail(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "replay": replay, "entryId": entryID, "account": acct})
}

func (s *Server) shopQuotaSpend(w http.ResponseWriter, r *http.Request) {
	node, err := s.authenticatePassNode(r)
	if err != nil {
		failError(w, r, err)
		return
	}
	var in struct {
		EntryID    string `json:"entryId"`
		OrderKey   string `json:"orderKey"`
		PlayerUUID string `json:"playerUuid"`
		AssetKey   string `json:"assetKey"`
		Amount     int64  `json:"amount"`
		Reason     string `json:"reason"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&in); err != nil {
		failure(w, r, 400, "SHOP_QUOTA_INVALID", "武库配额扣款请求格式无效。")
		return
	}
	playerUUID := strings.ToLower(strings.TrimSpace(in.PlayerUUID))
	if !identity.ValidUUID(playerUUID) || in.Amount < 1 || in.Amount > 10_000_000 {
		failure(w, r, 400, "SHOP_QUOTA_INVALID", "玩家 UUID 或扣款数额无效。")
		return
	}
	entryID := strings.TrimSpace(in.EntryID)
	if entryID == "" {
		key := strings.TrimSpace(in.OrderKey)
		if len(key) < 4 {
			failure(w, r, 400, "SHOP_QUOTA_INVALID", "缺少幂等键 orderKey 或 entryId。")
			return
		}
		entryID = "qsp_" + store.Digest([]byte(key))[:40]
	}
	assetKey := strings.ToLower(strings.TrimSpace(in.AssetKey))
	if assetKey == "" {
		assetKey = store.DefaultQuotaAssetKey
	}
	reason := strings.TrimSpace(in.Reason)
	if reason == "" {
		reason = "武库配额交易消费"
	}
	acct, replay, err := s.Store.MutateQuota(r.Context(), entryID, playerUUID, assetKey, -in.Amount, "SHOP_EXCHANGE", reason, "node:"+node.ID, node.ID)
	if err != nil {
		shopBridgeFail(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "replay": replay, "entryId": entryID, "account": acct})
}

func (s *Server) shopBridgeMonthlyGrant(w http.ResponseWriter, r *http.Request) {
	node, err := s.authenticatePassNode(r)
	if err != nil {
		failError(w, r, err)
		return
	}
	var in struct {
		GrantID        string `json:"grantId"`
		PlayerUUID     string `json:"playerUuid"`
		PlayerName     string `json:"playerName"`
		Days           int    `json:"days"`
		IncludeInstant bool   `json:"includeInstant"`
		Source         string `json:"source"`
		Reason         string `json:"reason"`
		OperatorID     string `json:"operatorId"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&in); err != nil {
		failure(w, r, 400, "SHOP_GRANT_INVALID", "月卡发放请求格式无效。")
		return
	}
	playerUUID := strings.ToLower(strings.TrimSpace(in.PlayerUUID))
	if !identity.ValidUUID(playerUUID) {
		failure(w, r, 400, "SHOP_GRANT_INVALID", "玩家 UUID 无效。")
		return
	}
	source := strings.TrimSpace(in.Source)
	if source == "" {
		source = "ACTIVITY_API"
	}
	op := strings.TrimSpace(in.OperatorID)
	if op == "" {
		op = "node:" + node.ID
	}
	grant, replay, err := s.Store.CreateShopMonthlyGrant(r.Context(), store.ShopMonthlyGrant{
		GrantID:        in.GrantID,
		PlayerUUID:     playerUUID,
		PlayerName:     in.PlayerName,
		Days:           in.Days,
		IncludeInstant: in.IncludeInstant,
		Source:         source,
		Reason:         in.Reason,
		OperatorID:     op,
	})
	if err != nil {
		shopBridgeFail(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "replay": replay, "grant": grant})
}

func (s *Server) shopBridgeMonthlyPending(w http.ResponseWriter, r *http.Request) {
	if _, err := s.authenticatePassNode(r); err != nil {
		failError(w, r, err)
		return
	}
	playerUUID := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("playerUuid")))
	if !identity.ValidUUID(playerUUID) {
		failure(w, r, 400, "SHOP_GRANT_INVALID", "玩家 UUID 无效。")
		return
	}
	grants, err := s.Store.ListPendingShopMonthlyGrants(r.Context(), playerUUID, 20)
	if err != nil {
		shopBridgeFail(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(map[string]any{"grants": grants})
}

func (s *Server) shopBridgeMonthlyAck(w http.ResponseWriter, r *http.Request) {
	node, err := s.authenticatePassNode(r)
	if err != nil {
		failError(w, r, err)
		return
	}
	var in struct {
		GrantID     string `json:"grantId"`
		PlayerUUID  string `json:"playerUuid"`
		Status      string `json:"status"`
		AppliedDays int    `json:"appliedDays"`
		Note        string `json:"note"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&in); err != nil {
		failure(w, r, 400, "SHOP_GRANT_INVALID", "月卡发放回执格式无效。")
		return
	}
	playerUUID := strings.ToLower(strings.TrimSpace(in.PlayerUUID))
	if !identity.ValidUUID(playerUUID) || strings.TrimSpace(in.GrantID) == "" {
		failure(w, r, 400, "SHOP_GRANT_INVALID", "玩家 UUID 或发放单号无效。")
		return
	}
	updated, err := s.Store.AckShopMonthlyGrant(r.Context(), in.GrantID, playerUUID, node.ID, in.Status, in.AppliedDays, in.Note)
	if err != nil {
		shopBridgeFail(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "updated": updated})
}
