package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
)

// ApplyShopTicket resolves the original response even if retrying on another authenticated game node.
// supply_requests is scoped by node, while the actual ledger is unique by account, currency and business ID.
func (s *Store) ApplyShopTicket(ctx context.Context, actor string, in SupplyAdjustment) (json.RawMessage, error) {
	if !strings.HasPrefix(actor, "pass:") || !strings.HasPrefix(in.ClientRequestID, "pass_tkt_") ||
		in.Action != "add" || (in.Currency != "LIMITED" && in.Currency != "STANDARD") || in.Amount < 1 || in.Amount > 10000 {
		return nil, ErrSocialInvalid
	}
	replay := func() (json.RawMessage, error) {
		var amount, delta int64
		var issuer, kind, currency string
		var response sql.NullString
		rows, err := s.DB.QueryContext(ctx, `SELECT l.currency,l.amount,l.after_balance-l.before_balance,l.actor_id,l.business_type,r.response_json
          FROM supply_ledger l LEFT JOIN supply_requests r
          ON r.actor_id=l.actor_id AND r.request_id=l.business_id
          WHERE l.player_uuid=? AND l.currency IN ('STANDARD','LIMITED') AND l.business_id=? LIMIT 2`,
			in.PlayerUUID, in.ClientRequestID)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		if !rows.Next() {
			if err := rows.Err(); err != nil {
				return nil, err
			}
			return nil, sql.ErrNoRows
		}
		if err := rows.Scan(&currency, &amount, &delta, &issuer, &kind, &response); err != nil {
			return nil, err
		}
		if rows.Next() {
			return nil, ErrConflict
		}
		if err := rows.Err(); err != nil {
			return nil, err
		}
		if currency != in.Currency || amount != in.Amount || delta != in.Amount || !strings.HasPrefix(issuer, "pass:") || kind != "ADMIN" ||
			!response.Valid || !json.Valid([]byte(response.String)) {
			return nil, ErrConflict
		}
		return json.RawMessage(response.String), nil
	}
	if result, err := replay(); !errors.Is(err, sql.ErrNoRows) {
		return result, err
	}
	// A shared shop namespace serializes first attempts with the same request ID
	// even when two authenticated nodes submit conflicting currencies simultaneously.
	result, err := s.AdjustSupplyTickets(ctx, "pass:shop", in, false)
	if err == nil {
		return result, nil
	}
	// A parallel delivery may win the ledger's unique business key after the initial read.
	if original, checkErr := replay(); checkErr == nil {
		return original, nil
	}
	return nil, err
}
