package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

var ErrDesktopNewsFull = errors.New("desktop news list is full")

type DesktopNewsInput struct {
	ClientRequestID string `json:"clientRequestId"`
	ExpectedVersion int64  `json:"expectedVersion"`
	Title           string `json:"title"`
	Tab             string `json:"tab"`
	Body            string `json:"body"`
}

// Edit only the target list. A draft can have different artwork, articles and
// even a different bundle baseline from the published document.
func prependDesktopNews(raw string, article json.RawMessage, tab string, published bool) ([]byte, error) {
	var doc DesktopLauncherDocument
	var content map[string]json.RawMessage
	var entries []map[string]json.RawMessage
	if json.Unmarshal([]byte(raw), &doc) != nil || json.Unmarshal(doc.Content, &content) != nil ||
		json.Unmarshal(content["entries"], &entries) != nil {
		return nil, ErrSocialInvalid
	}
	for _, entry := range entries {
		var key string
		if json.Unmarshal(entry["key"], &key) != nil || key != "deuterium_ix" {
			continue
		}
		var tabs []string
		var news []json.RawMessage
		if json.Unmarshal(entry["tabs"], &tabs) != nil || !slices.Contains(tabs, tab) ||
			(entry["news"] != nil && json.Unmarshal(entry["news"], &news) != nil) {
			return nil, ErrSocialInvalid
		}
		if len(news) >= 60 {
			return nil, ErrDesktopNewsFull
		}
		entry["news"], _ = json.Marshal(append([]json.RawMessage{article}, news...))
		content["entries"], _ = json.Marshal(entries)
		doc.Content, _ = json.Marshal(content)
		validate := ValidateDesktopDocument
		if published {
			validate = ValidateDesktopPublication
		}
		if err := validate(doc); err != nil {
			return nil, err
		}
		return json.Marshal(doc)
	}
	return nil, ErrSocialInvalid
}

func (s *Store) PublishDesktopNews(ctx context.Context, actor string, input DesktopNewsInput) (json.RawMessage, error) {
	input.Title = strings.TrimSpace(input.Title)
	input.Body = strings.TrimSpace(input.Body)
	if input.ExpectedVersion < 1 || input.Title == "" || input.Body == "" || input.Tab == "" ||
		utf8.RuneCountInString(input.Title) > 150 || utf8.RuneCountInString(input.Body) > 20000 {
		return nil, ErrSocialInvalid
	}
	const action = "desktop-launcher.news"
	return s.socialMutate(ctx, actor, action, input.ClientRequestID, input, func(tx *sql.Tx) (any, error) {
		if err := requirePlatformAdminTxV206(ctx, tx, actor); err != nil {
			return nil, err
		}
		var version int64
		var draft string
		var published sql.NullString
		if err := tx.QueryRowContext(ctx, "SELECT version,draft_json,published_json FROM desktop_launcher_settings WHERE id=1 FOR UPDATE").Scan(&version, &draft, &published); err != nil {
			return nil, err
		}
		if version != input.ExpectedVersion {
			return nil, ErrSocialVersion
		}
		if !published.Valid {
			return nil, ErrConflict
		}
		now := time.Now().UTC().Truncate(time.Microsecond)
		date := now.In(time.FixedZone("CST", 8*3600)).Format("01/02")
		article, _ := json.Marshal(map[string]any{"tab": input.Tab, "title": input.Title, "date": date, "body": input.Body, "images": []string{}})
		live, err := prependDesktopNews(published.String, article, input.Tab, true)
		if err != nil {
			return nil, err
		}
		next, err := prependDesktopNews(draft, article, input.Tab, false)
		if err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, `UPDATE desktop_launcher_settings SET version=?,published_version=?,
			draft_json=?,published_json=?,updated_at=?,published_at=? WHERE id=1`, version+1, version+1, next, live, now, now); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, "INSERT INTO audit_events_next(actor_id,action,resource_id,created_at) VALUES(?,?,?,?)", actor, action, "deuterium_ix", now); err != nil {
			return nil, err
		}
		return map[string]any{"version": version + 1, "publishedAt": now, "date": date}, nil
	})
}
