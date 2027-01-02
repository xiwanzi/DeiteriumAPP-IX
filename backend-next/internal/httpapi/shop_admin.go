package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/identity"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

func (s *Server) registerShopAdmin(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/v1/admin/shop/state", s.getShopAdminState)
	mux.HandleFunc("PUT /api/v1/admin/shop/draft", s.saveShopDraft)
	mux.HandleFunc("POST /api/v1/admin/shop/publish", s.publishShopConfig)
	mux.HandleFunc("POST /api/v1/admin/shop/rollback/{revision}", s.rollbackShopRevision)
	mux.HandleFunc("GET /api/v1/admin/shop/operator-bag", s.readShopOperatorBag)
	mux.HandleFunc("POST /api/v1/admin/shop/operator-bag/capture", s.capturePassOperatorBag)
	mux.HandleFunc("POST /api/v1/admin/shop/monthly/grant", s.adminGrantMonthlyPass)
	mux.HandleFunc("GET /api/v1/admin/shop/monthly/grants", s.adminListMonthlyGrants)
	mux.HandleFunc("GET /api/v1/admin/shop/quota/accounts", s.adminListQuotaAccounts)
	mux.HandleFunc("POST /api/v1/admin/shop/quota/adjust", s.adminAdjustQuota)
}

func shopAdminFail(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, store.ErrQuotaInsufficient):
		failure(w, r, 409, "INSUFFICIENT_QUOTA", err.Error())
	case errors.Is(err, store.ErrShopNotFound):
		failure(w, r, 404, "SHOP_NOT_FOUND", "未找到对应的采购中心配置或版本。")
	case errors.Is(err, store.ErrShopInvalid):
		failure(w, r, 400, "SHOP_INVALID", err.Error())
	default:
		failError(w, r, err)
	}
}

func (s *Server) getShopAdminState(w http.ResponseWriter, r *http.Request) {
	if _, err := s.admin(r, "platform.admin"); err != nil {
		failError(w, r, err)
		return
	}
	state, err := s.Store.GetShopAdminState(r.Context())
	if err != nil {
		shopAdminFail(w, r, err)
		return
	}
	v2Success(w, r, state)
}

func decodeShopAdminJSON(w http.ResponseWriter, r *http.Request, dst any, limit int64, allowEmpty bool) error {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit))
	if err := dec.Decode(dst); err != nil {
		if allowEmpty && errors.Is(err, io.EOF) {
			return nil
		}
		return err
	}
	return nil
}

func (s *Server) saveShopDraft(w http.ResponseWriter, r *http.Request) {
	actor, err := s.admin(r, "platform.admin")
	if err != nil {
		failError(w, r, err)
		return
	}
	var in store.ShopConfig
	if err := decodeShopAdminJSON(w, r, &in, 2*1024*1024, false); err != nil {
		failure(w, r, 400, "SHOP_INVALID", "请求 JSON 格式无效："+err.Error())
		return
	}
	saved, err := s.Store.SaveShopDraft(r.Context(), actor.ID, in)
	if err != nil {
		shopAdminFail(w, r, err)
		return
	}
	state, err := s.Store.GetShopAdminState(r.Context())
	if err != nil {
		v2Success(w, r, map[string]any{"draft": saved})
		return
	}
	v2Success(w, r, state)
}

func (s *Server) publishShopConfig(w http.ResponseWriter, r *http.Request) {
	actor, err := s.admin(r, "platform.admin")
	if err != nil {
		failError(w, r, err)
		return
	}
	var in struct {
		Changelog string            `json:"changelog"`
		Draft     *store.ShopConfig `json:"draft,omitempty"`
	}
	if err := decodeShopAdminJSON(w, r, &in, 2*1024*1024, true); err != nil {
		failure(w, r, 400, "SHOP_INVALID", "发布请求 JSON 格式无效："+err.Error())
		return
	}
	if in.Draft != nil {
		if _, err := s.Store.SaveShopDraft(r.Context(), actor.ID, *in.Draft); err != nil {
			shopAdminFail(w, r, err)
			return
		}
	}
	bundle, err := s.Store.PublishShopConfig(r.Context(), actor.ID, in.Changelog)
	if err != nil {
		shopAdminFail(w, r, err)
		return
	}
	state, err := s.Store.GetShopAdminState(r.Context())
	if err != nil {
		v2Success(w, r, map[string]any{"published": bundle})
		return
	}
	v2Success(w, r, state)
}

func (s *Server) rollbackShopRevision(w http.ResponseWriter, r *http.Request) {
	actor, err := s.admin(r, "platform.admin")
	if err != nil {
		failError(w, r, err)
		return
	}
	rev, err := strconv.ParseInt(r.PathValue("revision"), 10, 64)
	if err != nil || rev < 1 {
		socialFailureV2(w, r, store.ErrSocialInvalid)
		return
	}
	if _, err := s.Store.RollbackShopRevision(r.Context(), actor.ID, rev); err != nil {
		shopAdminFail(w, r, err)
		return
	}
	state, err := s.Store.GetShopAdminState(r.Context())
	if err != nil {
		shopAdminFail(w, r, err)
		return
	}
	v2Success(w, r, state)
}

// Triple-channel operator bag reader:
//  1. Live Core RPC items.inventory (online admin)
//  2. /shop admin bag snapshot (5 min TTL)
//  3. /pass admin bag snapshot fallback (5 min TTL)
func (s *Server) readShopOperatorBag(w http.ResponseWriter, r *http.Request) {
	actor, err := s.admin(r, "platform.admin")
	if err != nil {
		failError(w, r, err)
		return
	}
	channel := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("channel")))
	if channel == "" {
		channel = "auto"
	}
	query := strings.TrimSpace(r.URL.Query().Get("player"))
	if query == "" {
		if actor.ServerUUID != "" {
			query = actor.ServerUUID
		} else if actor.ProfileUUID != "" {
			query = actor.ProfileUUID
		} else {
			query = actor.GameID
		}
	}

	var resolvedUUID string
	if identity.ValidUUID(strings.ToLower(query)) {
		resolvedUUID = strings.ToLower(query)
	}

	if channel == "auto" || channel == "live" {
		liveRes, liveUUID, liveErr := s.tryReadLiveOperatorBag(r.Context(), actor.ID, query)
		if liveUUID != "" {
			resolvedUUID = liveUUID
		}
		if liveErr == nil {
			v2Success(w, r, liveRes)
			return
		}
		if channel == "live" {
			var coreErr *CoreError
			if errors.As(liveErr, &coreErr) {
				failure(w, r, 409, coreErr.Code, coreErr.Message)
				return
			}
			failure(w, r, 409, "PLAYER_OFFLINE", liveErr.Error())
			return
		}
	}

	if resolvedUUID == "" && query != "" {
		if p, e := s.resolveCorePlayer(r.Context(), query, false); e == nil && p.PlayerUUID != "" {
			resolvedUUID = strings.ToLower(p.PlayerUUID)
		}
	}
	if resolvedUUID != "" {
		snap, err := s.Store.GetShopBagSnapshot(r.Context(), resolvedUUID)
		if err != nil {
			snap, err = s.Store.GetPassBagSnapshot(r.Context(), resolvedUUID)
		}
		if err == nil {
			for i := range snap.Slots {
				snap.Slots[i].Name = localizePassItemName(
					snap.Slots[i].Name,
					snap.Slots[i].ItemID,
					snap.Slots[i].GunID,
					snap.Slots[i].TemplateSnbt,
				)
			}
			v2Success(w, r, map[string]any{
				"channel":      "snapshot",
				"playerUuid":   snap.OperatorUUID,
				"gameId":       snap.OperatorName,
				"serverId":     snap.NodeID,
				"sessionEpoch": "",
				"expiresAt":    snap.ExpiresAt,
				"updatedAt":    snap.UpdatedAt,
				"slots":        snap.Slots,
			})
			return
		}
	}

	failure(w, r, 409, "OPERATOR_BAG_UNAVAILABLE",
		"当前管理员未在在线节点且未检测到 5 分钟内的 /shop admin bag 快照。请进入游戏或在游戏内执行 /shop admin bag 后重试。")
}

func (s *Server) resolveShopTargetPlayer(r *http.Request, rawQuery string) (string, string, error) {
	q := strings.TrimSpace(rawQuery)
	if q == "" {
		return "", "", errors.New("请填写目标玩家的游戏 ID 或正版 UUID")
	}
	if identity.ValidUUID(strings.ToLower(q)) {
		uid := strings.ToLower(q)
		name := ""
		if p, err := s.Core.Player("", uid); err == nil && p.GameID != "" {
			name = p.GameID
		}
		return uid, name, nil
	}
	if p, err := s.resolveCorePlayer(r.Context(), q, false); err == nil && p.PlayerUUID != "" {
		return strings.ToLower(p.PlayerUUID), p.GameID, nil
	}
	// Fallback: search registered accounts table by game_id
	var uid, gameID string
	err := s.Store.DB.QueryRowContext(r.Context(),
		"SELECT COALESCE(NULLIF(server_uuid,''), NULLIF(profile_uuid,''), ''), game_id FROM accounts WHERE LOWER(game_id)=LOWER(?) LIMIT 1", q).
		Scan(&uid, &gameID)
	if err == nil && identity.ValidUUID(strings.ToLower(uid)) {
		return strings.ToLower(uid), gameID, nil
	}
	return "", "", errors.New("未找到匹配的玩家 UUID，请确认该玩家已登录过服务器或直接粘贴 36 位正版 UUID")
}

func (s *Server) adminGrantMonthlyPass(w http.ResponseWriter, r *http.Request) {
	actor, err := s.admin(r, "platform.admin")
	if err != nil {
		failError(w, r, err)
		return
	}
	var in struct {
		Player         string `json:"player"`
		Days           int    `json:"days"`
		IncludeInstant bool   `json:"includeInstant"`
		Reason         string `json:"reason"`
		GrantKey       string `json:"grantKey"`
		Source         string `json:"source"`
	}
	if socialBodyV2(w, r, &in, 16384) != nil {
		socialFailureV2(w, r, store.ErrSocialInvalid)
		return
	}
	playerUUID, playerName, resolveErr := s.resolveShopTargetPlayer(r, in.Player)
	if resolveErr != nil {
		failure(w, r, 400, "PLAYER_NOT_FOUND", resolveErr.Error())
		return
	}
	source := strings.TrimSpace(in.Source)
	if source == "" {
		source = "ADMIN_WEB"
	}
	reason := strings.TrimSpace(in.Reason)
	if reason == "" {
		reason = "后台活动/补偿发放月卡"
	}
	grant, replay, err := s.Store.CreateShopMonthlyGrant(r.Context(), store.ShopMonthlyGrant{
		GrantID:        strings.TrimSpace(in.GrantKey),
		PlayerUUID:     playerUUID,
		PlayerName:     playerName,
		Days:           in.Days,
		IncludeInstant: in.IncludeInstant,
		Source:         source,
		Reason:         reason,
		OperatorID:     actor.ID,
	})
	if err != nil {
		shopAdminFail(w, r, err)
		return
	}
	v2Success(w, r, map[string]any{"grant": grant, "replay": replay})
}

func (s *Server) adminListMonthlyGrants(w http.ResponseWriter, r *http.Request) {
	if _, err := s.admin(r, "platform.admin"); err != nil {
		failError(w, r, err)
		return
	}
	player := strings.TrimSpace(r.URL.Query().Get("player"))
	var playerUUID string
	if player != "" {
		if identity.ValidUUID(strings.ToLower(player)) {
			playerUUID = strings.ToLower(player)
		} else if uid, _, err := s.resolveShopTargetPlayer(r, player); err == nil {
			playerUUID = uid
		}
	}
	grants, err := s.Store.ListShopMonthlyGrants(r.Context(), playerUUID, 50)
	if err != nil {
		shopAdminFail(w, r, err)
		return
	}
	v2Success(w, r, map[string]any{"items": grants})
}

func (s *Server) adminListQuotaAccounts(w http.ResponseWriter, r *http.Request) {
	if _, err := s.admin(r, "platform.admin"); err != nil {
		failError(w, r, err)
		return
	}
	player := strings.TrimSpace(r.URL.Query().Get("player"))
	var playerUUID string
	if player != "" {
		if identity.ValidUUID(strings.ToLower(player)) {
			playerUUID = strings.ToLower(player)
		} else if uid, _, err := s.resolveShopTargetPlayer(r, player); err == nil {
			playerUUID = uid
		}
	}
	asset, ok := shopLedgerAsset(r.URL.Query().Get("assetKey"))
	if !ok {
		failure(w, r, 400, "SHOP_QUOTA_INVALID", "未知账本")
		return
	}
	items, err := s.Store.ListQuotaAccounts(r.Context(), asset, playerUUID, 50)
	if err != nil {
		shopAdminFail(w, r, err)
		return
	}
	v2Success(w, r, map[string]any{"items": items})
}

func shopLedgerAsset(asset string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(asset)) {
	case "", store.DefaultQuotaAssetKey:
		return store.DefaultQuotaAssetKey, true
	case store.WarzonePoints:
		return store.WarzonePoints, true
	default:
		return "", false
	}
}

func (s *Server) adminAdjustQuota(w http.ResponseWriter, r *http.Request) {
	actor, err := s.admin(r, "platform.admin")
	if err != nil {
		failError(w, r, err)
		return
	}
	var in struct {
		Player          string `json:"player"`
		AssetKey        string `json:"assetKey"`
		Action          string `json:"action"` // add | deduct
		Amount          int64  `json:"amount"`
		Reason          string `json:"reason"`
		ClientRequestID string `json:"clientRequestId"`
	}
	if socialBodyV2(w, r, &in, 8192) != nil {
		socialFailureV2(w, r, store.ErrSocialInvalid)
		return
	}
	asset, ok := shopLedgerAsset(in.AssetKey)
	if !ok {
		failure(w, r, 400, "SHOP_QUOTA_INVALID", "未知账本")
		return
	}
	if in.Amount < 1 || in.Amount > 1_000_000 {
		failure(w, r, 400, "SHOP_QUOTA_INVALID", "调账数量必须在 1~1,000,000 之间。")
		return
	}
	playerUUID, _, resolveErr := s.resolveShopTargetPlayer(r, in.Player)
	if resolveErr != nil {
		failure(w, r, 400, "PLAYER_NOT_FOUND", resolveErr.Error())
		return
	}
	delta := in.Amount
	if strings.EqualFold(strings.TrimSpace(in.Action), "deduct") {
		delta = -in.Amount
	}
	reqID := strings.TrimSpace(in.ClientRequestID)
	if reqID == "" {
		reqID = store.ID("adm_q_")
	}
	reason := strings.TrimSpace(in.Reason)
	if reason == "" {
		if asset == store.WarzonePoints {
			reason = "后台手动调整战区点数"
		} else {
			reason = "后台手动调整武库配额"
		}
	}
	acct, replay, err := s.Store.MutateQuota(r.Context(), "adm_q_"+store.Digest([]byte(reqID))[:36],
		playerUUID, asset, delta, "ADMIN_ADJUST", reason, actor.ID, "web-admin")
	if err != nil {
		shopAdminFail(w, r, err)
		return
	}
	v2Success(w, r, map[string]any{"account": acct, "replay": replay})
}
