package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/config"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/identity"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

// All game-server Protocol Pass routes share the existing DeuteriumCore node bridge authentication
// (/bridge/v1/pass/* alongside /bridge/v1/supply/*) so no separate backend URL or secret is needed.
func (s *Server) registerPassGame(mux *http.ServeMux) {
	mux.HandleFunc("GET /bridge/v1/pass/published/revision", s.passPublishedRevision)
	mux.HandleFunc("GET /bridge/v1/pass/published/bundle", s.passPublishedBundle)
	mux.HandleFunc("POST /bridge/v1/pass/operator-bag", s.passUploadOperatorBag)
	mux.HandleFunc("POST /bridge/v1/pass/events", s.passReportMetricEvent)
	mux.HandleFunc("GET /bridge/v1/pass/events/pending", s.passPendingMetricEvents)
	mux.HandleFunc("POST /bridge/v1/pass/events/ack", s.passAckMetricEvents)
	mux.HandleFunc("POST /bridge/v1/pass/rewards/supply-ticket", s.passGrantSupplyTicket)
}

func (s *Server) authenticatePassNode(r *http.Request) (config.Node, error) {
	auth := r.Header.Get("Authorization")
	if !strings.HasPrefix(auth, "Bearer ") {
		return config.Node{}, store.ErrUnauthorized
	}
	token := strings.TrimSpace(strings.TrimPrefix(auth, "Bearer "))
	nodeID := strings.TrimSpace(r.Header.Get("X-Deuterium-Node-ID"))
	if nodeID != "" {
		if node, ok := s.Config.AuthenticateNode(nodeID, token); ok {
			return node, nil
		}
	}
	for _, n := range s.Config.Nodes {
		if node, ok := s.Config.AuthenticateNode(n.ID, token); ok {
			return node, nil
		}
	}
	return config.Node{}, store.ErrUnauthorized
}

func (s *Server) passPublishedRevision(w http.ResponseWriter, r *http.Request) {
	if _, err := s.authenticatePassNode(r); err != nil {
		failError(w, r, err)
		return
	}
	head, err := s.Store.LatestPassRevisionHead(r.Context())
	if err != nil {
		failError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(head)
}

func (s *Server) passPublishedBundle(w http.ResponseWriter, r *http.Request) {
	if _, err := s.authenticatePassNode(r); err != nil {
		failError(w, r, err)
		return
	}
	bundle, err := s.Store.LatestPassBundle(r.Context())
	if err != nil {
		failError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(bundle)
}

func (s *Server) passUploadOperatorBag(w http.ResponseWriter, r *http.Request) {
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
		failure(w, r, 400, "PASS_BAG_INVALID", "背包快照 JSON 格式无效。")
		return
	}
	if !identity.ValidUUID(strings.ToLower(in.OperatorUUID)) || len(in.Slots) > 41 {
		failure(w, r, 400, "PASS_BAG_INVALID", "管理员 UUID 或背包槽位数量无效。")
		return
	}
	nodeID := strings.TrimSpace(in.NodeID)
	if nodeID == "" {
		nodeID = node.ID
	}
	if err := s.Store.UpsertPassBagSnapshot(r.Context(), in.OperatorUUID, in.OperatorName, nodeID, in.Slots, 5*time.Minute); err != nil {
		failError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "slots": len(in.Slots)})
}

// Any node (PVP / PVE / Lobby) reports a cross-server task event through the existing DeuteriumCore node bridge.
func (s *Server) passReportMetricEvent(w http.ResponseWriter, r *http.Request) {
	node, err := s.authenticatePassNode(r)
	if err != nil {
		failError(w, r, err)
		return
	}
	var in store.PassMetricEvent
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&in); err != nil {
		failure(w, r, 400, "PASS_EVENT_INVALID", "跨服任务事件格式无效。")
		return
	}
	if !identity.ValidUUID(strings.ToLower(strings.TrimSpace(in.PlayerUUID))) {
		failure(w, r, 400, "PASS_EVENT_INVALID", "玩家 UUID 无效。")
		return
	}
	if strings.TrimSpace(in.SourceNode) == "" {
		in.SourceNode = node.ID
	}
	if strings.TrimSpace(in.EventID) == "" {
		in.EventID = store.ID("passev_")
	}
	created, err := s.Store.RecordPassMetricEvent(r.Context(), in)
	if err != nil {
		passAdminFail(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "created": created, "eventId": in.EventID})
}

func (s *Server) passPendingMetricEvents(w http.ResponseWriter, r *http.Request) {
	if _, err := s.authenticatePassNode(r); err != nil {
		failError(w, r, err)
		return
	}
	playerUUID := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("playerUuid")))
	if !identity.ValidUUID(playerUUID) {
		failure(w, r, 400, "PASS_EVENT_INVALID", "玩家 UUID 无效。")
		return
	}
	events, err := s.Store.PendingPassMetricEvents(r.Context(), playerUUID, 100)
	if err != nil {
		failError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(map[string]any{"events": events})
}

func (s *Server) passAckMetricEvents(w http.ResponseWriter, r *http.Request) {
	node, err := s.authenticatePassNode(r)
	if err != nil {
		failError(w, r, err)
		return
	}
	var in struct {
		PlayerUUID string   `json:"playerUuid"`
		EventIDs   []string `json:"eventIds"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32768)).Decode(&in); err != nil {
		failure(w, r, 400, "PASS_EVENT_INVALID", "回执请求格式无效。")
		return
	}
	if !identity.ValidUUID(strings.ToLower(strings.TrimSpace(in.PlayerUUID))) {
		failure(w, r, 400, "PASS_EVENT_INVALID", "玩家 UUID 无效。")
		return
	}
	acked, err := s.Store.AckPassMetricEvents(r.Context(), in.PlayerUUID, node.ID, in.EventIDs)
	if err != nil {
		failError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "acked": acked})
}

// Idempotently credits real weapon supply tickets (STANDARD / LIMITED) to the player's supply account.
func (s *Server) passGrantSupplyTicket(w http.ResponseWriter, r *http.Request) {
	node, err := s.authenticatePassNode(r)
	if err != nil {
		failError(w, r, err)
		return
	}
	var in struct {
		DeliveryKey string `json:"deliveryKey"`
		PlayerUUID  string `json:"playerUuid"`
		Currency    string `json:"currency"`
		Amount      int64  `json:"amount"`
		Reason      string `json:"reason"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&in); err != nil {
		failure(w, r, 400, "PASS_TICKET_INVALID", "补给券发放请求格式无效。")
		return
	}
	deliveryKey := strings.TrimSpace(in.DeliveryKey)
	playerUUID := strings.ToLower(strings.TrimSpace(in.PlayerUUID))
	currency := strings.ToUpper(strings.TrimSpace(in.Currency))
	reason := strings.TrimSpace(in.Reason)
	if reason == "" {
		reason = "协议通行证补给券奖励"
	}
	if len([]rune(reason)) > 180 {
		reason = string([]rune(reason)[:180])
	}
	if len(deliveryKey) < 6 || len(deliveryKey) > 180 || !identity.ValidUUID(playerUUID) ||
		(currency != "STANDARD" && currency != "LIMITED") || in.Amount < 1 || in.Amount > 10000 {
		failure(w, r, 400, "PASS_TICKET_INVALID", "补给券发放参数无效。")
		return
	}
	reqID := "pass_tkt_" + store.Digest([]byte(deliveryKey))[:32]
	adjustment := store.SupplyAdjustment{
		ClientRequestID: reqID,
		PlayerUUID:      playerUUID,
		Currency:        currency,
		Action:          "add",
		Amount:          in.Amount,
		Reason:          reason,
	}
	// A player may reconnect to a different node after the original credit commits.
	// Preserve the issuing node's receipt and the existing ticket business key.
	var rawAccount json.RawMessage
	if strings.HasPrefix(deliveryKey, "shop/"+playerUUID+"/") {
		rawAccount, err = s.Store.ApplyShopTicket(r.Context(), "pass:"+node.ID, adjustment)
	} else {
		rawAccount, err = s.Store.AdjustSupplyTickets(r.Context(), "pass:"+node.ID, adjustment, false)
	}
	if err != nil {
		catalogFailV2(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"ok":        true,
		"requestId": reqID,
		"currency":  currency,
		"amount":    in.Amount,
		"account":   json.RawMessage(rawAccount),
	})
}
