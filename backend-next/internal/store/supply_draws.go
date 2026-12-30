package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/supply"
)

type SupplyDrawRequest struct {
	ClientRequestID string `json:"clientRequestId"`
	PoolID          string `json:"poolId"`
	Revision        int64  `json:"revision"`
	Scheme          string `json:"scheme"`
	Quantity        int    `json:"quantity"`
	// Presentation support is per connection and does not change the persisted request fingerprint.
	AwaitReveal bool `json:"-"`
}

type SupplyOrder struct {
	ID         string        `json:"id"`
	Sequence   int64         `json:"sequence"`
	PlayerUUID string        `json:"playerUuid"`
	PoolID     string        `json:"poolId"`
	PoolName   string        `json:"poolName"`
	Revision   int64         `json:"revision"`
	Scheme     string        `json:"scheme"`
	Currency   string        `json:"currency"`
	Quantity   int           `json:"quantity"`
	Scope      string        `json:"scope"`
	Rolls      []supply.Roll `json:"rolls"`
	CreatedAt  time.Time     `json:"createdAt"`
}

func (s *Store) DrawSupply(ctx context.Context, uuid, name string, in SupplyDrawRequest) (json.RawMessage, error) {
	return s.drawSupply(ctx, uuid, name, in, supply.SecureRandom)
}

func (s *Store) drawSupply(ctx context.Context, uuid, name string, in SupplyDrawRequest, random supply.Random) (json.RawMessage, error) {
	if !supply.ValidID(in.PoolID) || in.Revision < 1 || (in.Quantity != 1 && in.Quantity != 10) {
		return nil, ErrSocialInvalid
	}
	return s.supplyMutate(ctx, uuid, in.ClientRequestID, struct {
		Action string
		Input  SupplyDrawRequest
	}{"draw", in}, uuid, name, func(tx *sql.Tx) (any, error) {
		var revision int64
		var enabled bool
		var raw string
		if err := tx.QueryRowContext(ctx, `SELECT p.published_revision,p.enabled,r.definition_json FROM supply_pools p JOIN supply_revisions r ON r.pool_id=p.id AND r.revision=p.published_revision WHERE p.id=? LOCK IN SHARE MODE`, in.PoolID).Scan(&revision, &enabled, &raw); err != nil {
			return nil, socialMissing(err)
		}
		if revision != in.Revision {
			return nil, catalogError(409, "SUPPLY_CHANGED", "卡池已更新，请刷新后重新确认")
		}
		var d supply.Definition
		if err := json.Unmarshal([]byte(raw), &d); err != nil {
			return nil, err
		}
		var now time.Time
		if err := tx.QueryRowContext(ctx, "SELECT UTC_TIMESTAMP(6)").Scan(&now); err != nil {
			return nil, err
		}
		if !enabled || !d.Open(now) {
			return nil, supplyFailure("SUPPLY_CLOSED", "卡池尚未开放、已结束或已暂停")
		}
		if !d.ItemsBound() {
			return nil, supplyFailure("SUPPLY_ITEMS_UNBOUND", "该卡池尚有奖品未绑定游戏物品，请管理员在后台完成物品绑定后再抽取")
		}
		rule, scope, currency, err := d.Rule(in.Scheme)
		if err != nil {
			return nil, ErrSocialInvalid
		}
		tickets, err := supplyTickets(ctx, tx, SupplySettings{})
		if err != nil {
			return nil, err
		}
		if !tickets[currency].Enabled {
			return nil, supplyFailure("SUPPLY_CLOSED", "卡池使用的抽奖券已停用")
		}
		if err = supplyPost(ctx, tx, uuid, currency, -int64(in.Quantity), "DRAW", in.ClientRequestID, uuid, d.Name); err != nil {
			return nil, err
		}
		var state supply.Pity
		err = tx.QueryRowContext(ctx, "SELECT misses,target,cycle FROM supply_pity WHERE player_uuid=? AND scope=?", uuid, scope).Scan(&state.Count, &state.Target, &state.Cycle)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
		rolls, next, err := supply.Draw(rule, state, d.Rewards, in.Quantity, random)
		if err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO supply_pity(player_uuid,scope,misses,target,cycle) VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE misses=VALUES(misses),target=VALUES(target),cycle=VALUES(cycle)`, uuid, scope, next.Count, next.Target, next.Cycle); err != nil {
			return nil, err
		}
		order := SupplyOrder{ID: ID("sd_"), PlayerUUID: uuid, PoolID: in.PoolID, PoolName: d.Name, Revision: revision, Scheme: in.Scheme, Currency: currency, Quantity: in.Quantity, Scope: scope, Rolls: rolls, CreatedAt: now}
		rollJSON, err := json.Marshal(rolls)
		if err != nil {
			return nil, err
		}
		ruleJSON, err := json.Marshal(rule)
		if err != nil {
			return nil, err
		}
		// Freeze the grouping algorithm at order creation. A pre-upgrade retry must
		// reuse its original mail ID and exact attachment snapshot.
		mailMode := mailSingleUnits
		if in.Quantity == 10 {
			mailMode = mailAllUnits
		}
		result, err := tx.ExecContext(ctx, `INSERT INTO supply_orders(id,player_uuid,pool_id,pool_name,revision,scheme,currency,quantity,scope,rule_json,definition_json,result_json,created_at,grouped_mail) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, order.ID, uuid, in.PoolID, d.Name, revision, in.Scheme, currency, in.Quantity, scope, ruleJSON, raw, rollJSON, now, mailMode)
		if err != nil {
			return nil, err
		}
		order.Sequence, err = result.LastInsertId()
		if err != nil {
			return nil, err
		}
		// The ledger uses the public order ID so an operator can follow the same receipt in both views.
		if _, err = tx.ExecContext(ctx, "UPDATE supply_ledger SET business_id=? WHERE player_uuid=? AND currency=? AND business_id=? AND business_type='DRAW'", order.ID, uuid, currency, in.ClientRequestID); err != nil {
			return nil, err
		}
		// Record authoritative cross-server Protocol Pass supply draw progress (idempotent by order ID).
		if _, err = tx.ExecContext(ctx, `INSERT IGNORE INTO liveops_pass_metric_events
			(event_id,player_uuid,metric,delta,source_node,occurred_at,created_at)
			VALUES (?,?,?,?,?,?,UTC_TIMESTAMP(6))`,
			"supply_draw_"+order.ID, uuid, "supply_draws", in.Quantity, "supply-backend", now.UnixMilli()); err != nil {
			return nil, err
		}
		var revealUntil *time.Time
		if in.AwaitReveal {
			deadline := now.Add(2 * time.Minute)
			revealUntil = &deadline
		}
		initialState := "PENDING"
		if d.EffectiveDeliveryMode() == "MAIL" {
			initialState = "MAIL_PENDING"
		}
		for i, roll := range rolls {
			rewardJSON, e := json.Marshal(roll.Reward)
			if e != nil {
				return nil, e
			}
			id := fmt.Sprintf("%s_%02d", order.ID, i+1)
			state, hold := initialState, revealUntil
			var receipt any
			if roll.Reward.QuotaBound() {
				entry := "supply_" + id
				acct, replay, e := mutateQuotaTx(ctx, tx, entry, uuid, DefaultQuotaAssetKey, roll.Reward.QuotaAmount, "SUPPLY", d.Name+" · "+roll.Reward.Name, "supply", "supply-backend")
				if e != nil {
					return nil, e
				}
				if replay {
					return nil, ErrConflict
				}
				raw, e := json.Marshal(map[string]any{"entryId": entry, "assetKey": DefaultQuotaAssetKey, "delta": roll.Reward.QuotaAmount, "balanceAfter": acct.Balance})
				if e != nil {
					return nil, e
				}
				state, hold, receipt = "QUOTA", nil, raw
			} else if mailMode == mailSingleUnits && roll.Reward.Units() > 1 {
				// Preserve single-draw routing. Ten-roll stacks use the quantity-aware bridge.
				state = "MAIL_PENDING"
			}
			if _, err = tx.ExecContext(ctx, `INSERT INTO supply_deliveries(id,order_id,ordinal,player_uuid,reward_json,state,created_at,updated_at,reveal_until,receipt_json) VALUES(?,?,?,?,?,?,?,?,?,?)`, id, order.ID, i+1, uuid, rewardJSON, state, now, now, hold, receipt); err != nil {
				return nil, err
			}
		}
		return order, nil
	})
}
