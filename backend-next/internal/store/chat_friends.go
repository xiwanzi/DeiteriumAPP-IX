package store

import (
	"context"
	"database/sql"
	"sort"
	"strings"
	"time"
)

type ChatFriend struct {
	PlayerRef      string    `json:"playerRef"`
	GameID         string    `json:"gameId"`
	DisplayName    string    `json:"displayName"`
	Online         bool      `json:"online"`
	ConversationID string    `json:"conversationId"`
	UnreadCount    int64     `json:"unreadCount"`
	CreatedAt      time.Time `json:"createdAt"`
}

type ChatFriendRequest struct {
	RequestID   string    `json:"requestId"`
	PlayerRef   string    `json:"playerRef"`
	GameID      string    `json:"gameId"`
	DisplayName string    `json:"displayName"`
	Message     string    `json:"message"`
	Direction   string    `json:"direction"`
	Status      string    `json:"status"`
	CreatedAt   time.Time `json:"createdAt"`
}

type ChatFriendRequestList struct {
	Incoming []ChatFriendRequest `json:"incoming"`
	Outgoing []ChatFriendRequest `json:"outgoing"`
}

type ChatFriendRequestResult struct {
	RequestID      string `json:"requestId"`
	Status         string `json:"status"`
	Approved       bool   `json:"approved"`
	ConversationID string `json:"conversationId,omitempty"`
	PlayerRef      string `json:"playerRef"`
	GameID         string `json:"gameId"`
}

func friendPair(a, b string) (string, string) {
	pair := []string{a, b}
	sort.Strings(pair)
	return pair[0], pair[1]
}

func (s *Store) ChatFriends(ctx context.Context, userID string) ([]ChatFriend, error) {
	rows, err := s.DB.QueryContext(ctx, `
		SELECT
			i.player_ref,
			i.game_id,
			COALESCE(i.display_name, i.game_id),
			COALESCE(c.conversation_id, ''),
			COALESCE((
				SELECT COUNT(*)
				FROM social_messages_v2 x
				JOIN social_members_v2 m ON m.conversation_id = x.conversation_id AND m.user_id = ?
				WHERE x.conversation_id = c.conversation_id AND x.sequence_id > m.last_read_sequence AND x.sender_id <> ?
			), 0),
			f.created_at
		FROM social_friends_v2 f
		JOIN identities i ON i.id = CASE WHEN f.user_lo = ? THEN f.user_hi ELSE f.user_lo END
		LEFT JOIN social_conversations_v2 c ON c.user_lo = f.user_lo AND c.user_hi = f.user_hi
		WHERE (f.user_lo = ? OR f.user_hi = ?) AND i.status = 'active' AND i.game_verified = TRUE
		ORDER BY COALESCE(c.updated_at, f.created_at) DESC, i.game_id ASC
		LIMIT 500`, userID, userID, userID, userID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []ChatFriend{}
	for rows.Next() {
		var f ChatFriend
		if err = rows.Scan(&f.PlayerRef, &f.GameID, &f.DisplayName, &f.ConversationID, &f.UnreadCount, &f.CreatedAt); err != nil {
			return nil, err
		}
		result = append(result, f)
	}
	return result, rows.Err()
}

func (s *Store) ChatFriendRequests(ctx context.Context, userID string) (ChatFriendRequestList, error) {
	out := ChatFriendRequestList{Incoming: []ChatFriendRequest{}, Outgoing: []ChatFriendRequest{}}
	inRows, err := s.DB.QueryContext(ctx, `
		SELECT r.request_id, i.player_ref, i.game_id, COALESCE(i.display_name, i.game_id), r.message, r.status, r.created_at
		FROM social_friend_requests_v2 r
		JOIN identities i ON i.id = r.from_user_id
		WHERE r.to_user_id = ? AND r.status = 'pending' AND i.status = 'active' AND i.game_verified = TRUE
		ORDER BY r.updated_at DESC
		LIMIT 200`, userID)
	if err != nil {
		return out, err
	}
	for inRows.Next() {
		var item ChatFriendRequest
		item.Direction = "incoming"
		if err = inRows.Scan(&item.RequestID, &item.PlayerRef, &item.GameID, &item.DisplayName, &item.Message, &item.Status, &item.CreatedAt); err != nil {
			inRows.Close()
			return out, err
		}
		out.Incoming = append(out.Incoming, item)
	}
	err = inRows.Err()
	inRows.Close()
	if err != nil {
		return out, err
	}
	outRows, err := s.DB.QueryContext(ctx, `
		SELECT r.request_id, i.player_ref, i.game_id, COALESCE(i.display_name, i.game_id), r.message, r.status, r.created_at
		FROM social_friend_requests_v2 r
		JOIN identities i ON i.id = r.to_user_id
		WHERE r.from_user_id = ? AND r.status = 'pending' AND i.status = 'active' AND i.game_verified = TRUE
		ORDER BY r.updated_at DESC
		LIMIT 200`, userID)
	if err != nil {
		return out, err
	}
	defer outRows.Close()
	for outRows.Next() {
		var item ChatFriendRequest
		item.Direction = "outgoing"
		if err = outRows.Scan(&item.RequestID, &item.PlayerRef, &item.GameID, &item.DisplayName, &item.Message, &item.Status, &item.CreatedAt); err != nil {
			return out, err
		}
		out.Outgoing = append(out.Outgoing, item)
	}
	return out, outRows.Err()
}

func ensureFriendConversationTx(ctx context.Context, tx *sql.Tx, userA, userB string) (string, error) {
	lo, hi := friendPair(userA, userB)
	if _, err := tx.ExecContext(ctx, `INSERT IGNORE INTO social_friends_v2 (user_lo, user_hi, created_at) VALUES (?, ?, UTC_TIMESTAMP(6))`, lo, hi); err != nil {
		return "", err
	}
	candidate := ID("conv_")
	if _, err := tx.ExecContext(ctx, `INSERT IGNORE INTO social_conversations_v2 (conversation_id, user_lo, user_hi, updated_at) VALUES (?, ?, ?, UTC_TIMESTAMP(6))`, candidate, lo, hi); err != nil {
		return "", err
	}
	var convID string
	if err := tx.QueryRowContext(ctx, `SELECT conversation_id FROM social_conversations_v2 WHERE user_lo = ? AND user_hi = ?`, lo, hi).Scan(&convID); err != nil {
		return "", err
	}
	for _, member := range []string{lo, hi} {
		if _, err := tx.ExecContext(ctx, `INSERT IGNORE INTO social_members_v2 (conversation_id, user_id) VALUES (?, ?)`, convID, member); err != nil {
			return "", err
		}
	}
	return convID, nil
}

func (s *Store) SendChatFriendRequest(ctx context.Context, u User, otherPlayerRef, message string) (ChatFriendRequestResult, error) {
	var res ChatFriendRequestResult
	if !ValidSocialID(otherPlayerRef) || otherPlayerRef == u.PlayerRef {
		return res, ErrSocialInvalid
	}
	msg := strings.TrimSpace(message)
	if !ValidSocialText(msg, 0, 80) {
		return res, ErrSocialInvalid
	}
	tx, err := s.beginAccountTx(ctx, u.ID)
	if err != nil {
		return res, err
	}
	defer tx.Rollback()
	var otherID, otherGameID string
	if err = tx.QueryRowContext(ctx, `SELECT id, game_id FROM identities WHERE player_ref = ? AND status = 'active' AND game_verified = TRUE`, otherPlayerRef).Scan(&otherID, &otherGameID); err != nil {
		return res, socialMissing(err)
	}
	lo, hi := friendPair(u.ID, otherID)
	var already int
	if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM social_friends_v2 WHERE user_lo = ? AND user_hi = ?`, lo, hi).Scan(&already); err != nil {
		return res, err
	}
	if already > 0 {
		convID, err := ensureFriendConversationTx(ctx, tx, u.ID, otherID)
		if err != nil {
			return res, err
		}
		if err = tx.Commit(); err != nil {
			return res, err
		}
		return ChatFriendRequestResult{Status: "friends", Approved: true, ConversationID: convID, PlayerRef: otherPlayerRef, GameID: otherGameID}, nil
	}
	// If the other player already sent a pending request, accept it mutually right away.
	var reverseID string
	err = tx.QueryRowContext(ctx, `SELECT request_id FROM social_friend_requests_v2 WHERE from_user_id = ? AND to_user_id = ? AND status = 'pending' FOR UPDATE`, otherID, u.ID).Scan(&reverseID)
	if err == nil {
		if _, err = tx.ExecContext(ctx, `UPDATE social_friend_requests_v2 SET status = 'approved', updated_at = UTC_TIMESTAMP(6) WHERE request_id = ?`, reverseID); err != nil {
			return res, err
		}
		convID, err := ensureFriendConversationTx(ctx, tx, u.ID, otherID)
		if err != nil {
			return res, err
		}
		if err = tx.Commit(); err != nil {
			return res, err
		}
		return ChatFriendRequestResult{RequestID: reverseID, Status: "approved", Approved: true, ConversationID: convID, PlayerRef: otherPlayerRef, GameID: otherGameID}, nil
	} else if err != sql.ErrNoRows {
		return res, err
	}

	reqID := ID("freq_")
	if _, err = tx.ExecContext(ctx, `
		INSERT INTO social_friend_requests_v2 (request_id, from_user_id, to_user_id, message, status, created_at, updated_at)
		VALUES (?, ?, ?, ?, 'pending', UTC_TIMESTAMP(6), UTC_TIMESTAMP(6))
		ON DUPLICATE KEY UPDATE message = VALUES(message), status = 'pending', updated_at = UTC_TIMESTAMP(6)`,
		reqID, u.ID, otherID, msg); err != nil {
		return res, err
	}
	if err = tx.QueryRowContext(ctx, `SELECT request_id FROM social_friend_requests_v2 WHERE from_user_id = ? AND to_user_id = ?`, u.ID, otherID).Scan(&reqID); err != nil {
		return res, err
	}
	if err = tx.Commit(); err != nil {
		return res, err
	}
	return ChatFriendRequestResult{RequestID: reqID, Status: "pending", Approved: false, PlayerRef: otherPlayerRef, GameID: otherGameID}, nil
}

func (s *Store) RespondChatFriendRequest(ctx context.Context, u User, requestID string, approve bool) (ChatFriendRequestResult, error) {
	var res ChatFriendRequestResult
	if !ValidSocialID(requestID) {
		return res, ErrSocialInvalid
	}
	tx, err := s.beginAccountTx(ctx, u.ID)
	if err != nil {
		return res, err
	}
	defer tx.Rollback()
	var fromID, fromRef, fromGameID, status string
	if err = tx.QueryRowContext(ctx, `
		SELECT r.from_user_id, i.player_ref, i.game_id, r.status
		FROM social_friend_requests_v2 r
		JOIN identities i ON i.id = r.from_user_id
		WHERE r.request_id = ? AND r.to_user_id = ? FOR UPDATE`, requestID, u.ID).Scan(&fromID, &fromRef, &fromGameID, &status); err != nil {
		return res, socialMissing(err)
	}
	if status != "pending" {
		return res, ErrSocialNotFound
	}
	nextStatus := "rejected"
	if approve {
		nextStatus = "approved"
	}
	if _, err = tx.ExecContext(ctx, `UPDATE social_friend_requests_v2 SET status = ?, updated_at = UTC_TIMESTAMP(6) WHERE request_id = ?`, nextStatus, requestID); err != nil {
		return res, err
	}
	var convID string
	if approve {
		convID, err = ensureFriendConversationTx(ctx, tx, u.ID, fromID)
		if err != nil {
			return res, err
		}
	}
	if err = tx.Commit(); err != nil {
		return res, err
	}
	return ChatFriendRequestResult{RequestID: requestID, Status: nextStatus, Approved: approve, ConversationID: convID, PlayerRef: fromRef, GameID: fromGameID}, nil
}

func (s *Store) CancelChatFriendRequest(ctx context.Context, u User, requestID string) error {
	if !ValidSocialID(requestID) {
		return ErrSocialInvalid
	}
	result, err := s.DB.ExecContext(ctx, `DELETE FROM social_friend_requests_v2 WHERE request_id = ? AND from_user_id = ? AND status = 'pending'`, requestID, u.ID)
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrSocialNotFound
	}
	return nil
}

func (s *Store) RemoveChatFriend(ctx context.Context, u User, otherPlayerRef string) error {
	if !ValidSocialID(otherPlayerRef) || otherPlayerRef == u.PlayerRef {
		return ErrSocialInvalid
	}
	var otherID string
	if err := s.DB.QueryRowContext(ctx, `SELECT id FROM identities WHERE player_ref = ? AND status = 'active'`, otherPlayerRef).Scan(&otherID); err != nil {
		return socialMissing(err)
	}
	lo, hi := friendPair(u.ID, otherID)
	_, err := s.DB.ExecContext(ctx, `DELETE FROM social_friends_v2 WHERE user_lo = ? AND user_hi = ?`, lo, hi)
	return err
}
