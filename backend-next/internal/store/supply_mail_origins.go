package store

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strconv"
)

// Only the stable per-roll IDs are exported to an authenticated game node.
// Neither a gun model nor the position in an overflow batch identifies a roll.
type MailOrigin struct {
	DeliveryID string `json:"deliveryId"`
	Prepared   bool   `json:"prepared"`
}
type MailOrigins struct {
	Status string       `json:"status"`
	Items  []MailOrigin `json:"items,omitempty"`
}

func (s *Store) SupplyMailOrigins(ctx context.Context, node, player, mail string) (MailOrigins, error) {
	n, err := strconv.ParseInt(mail, 10, 64)
	if err != nil || n <= 0 || strconv.FormatInt(n, 10) != mail || !supplyUUID.MatchString(player) {
		return MailOrigins{}, ErrSocialInvalid
	}
	// A mailbox can become visible just before the backend receives its receipt.
	// One snapshot covers both the matching rows and a potential in-flight batch.
	rows, err := s.DB.QueryContext(ctx, `SELECT state,id,order_id,ordinal,COALESCE(mail_operation,''),inventory_epoch,
       JSON_UNQUOTE(JSON_EXTRACT(reward_json,'$.servers')),
       JSON_UNQUOTE(JSON_EXTRACT(receipt_json,'$.deliveryId')),
       JSON_UNQUOTE(JSON_EXTRACT(receipt_json,'$.orderId')),
       JSON_UNQUOTE(JSON_EXTRACT(receipt_json,'$.recipientUuid')),
       JSON_UNQUOTE(JSON_EXTRACT(receipt_json,'$.mailId'))
       FROM supply_deliveries WHERE player_uuid=? AND
       ((state='MAIL_PENDING' AND reveal_until IS NULL) OR (state='MAIL' AND
         (COALESCE(JSON_UNQUOTE(JSON_EXTRACT(receipt_json,'$.mailId')),'') IN ('','null',?))))
       ORDER BY state='MAIL_PENDING',ordinal LIMIT 11`, player, mail)
	if err != nil {
		return MailOrigins{}, err
	}
	defer rows.Close()
	var items []MailOrigin
	order, group := "", ""
	waiting := false
	for rows.Next() {
		var state, id, oid, batch, epoch, servers string
		var ordinal int
		var delivery, receiptOrder, recipient, receiptMail *string
		if err = rows.Scan(&state, &id, &oid, &ordinal, &batch, &epoch, &servers, &delivery, &receiptOrder, &recipient, &receiptMail); err != nil {
			return MailOrigins{}, err
		}
		if state == "MAIL_PENDING" {
			waiting = true
			continue
		}
		if batch == "" {
			batch = id
		}
		var allowed []string
		if json.Unmarshal([]byte(servers), &allowed) != nil || !slices.Contains(allowed, node) {
			return MailOrigins{}, ErrUnauthorized
		}
		if len(items) == 0 {
			order, group = oid, batch
		}
		if receiptMail == nil || *receiptMail != mail || ordinal < 1 || ordinal > 10 || id != fmt.Sprintf("%s_%02d", oid, ordinal) || order != oid || group != batch ||
			delivery == nil || *delivery != batch || receiptOrder == nil || *receiptOrder != oid || recipient == nil || *recipient != player {
			return MailOrigins{}, ErrConflict
		}
		items = append(items, MailOrigin{id, epoch != ""})
	}
	if err = rows.Err(); err != nil {
		return MailOrigins{}, err
	}
	if len(items) > 0 {
		return MailOrigins{Status: "SUPPLY", Items: items}, nil
	}
	if waiting {
		return MailOrigins{Status: "PENDING"}, nil
	}
	return MailOrigins{Status: "ORDINARY"}, nil
}
