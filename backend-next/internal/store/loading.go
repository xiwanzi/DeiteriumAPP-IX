package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Dedicated stream in world_travel_history. The colon is reserved for system rows.
// A document never contains a signed URL. Revision zero means built-in content.
const loadingID = "deuterium:loading"

var sceneKey = regexp.MustCompile("^[a-z][a-z0-9_-]{0,31}$")
var ErrLoadingContent = errors.New("invalid loading configuration")

type LoadingTip struct {
	SlideRule
	Image string   `json:"image,omitempty"`
	Title string   `json:"title"`
	Lines []string `json:"lines"`
}
type LoadingScene struct {
	Mode   string               `json:"mode,omitempty"`
	Art    map[string]SlideRule `json:"art,omitempty"`
	Images []string             `json:"images"`
	Tips   []LoadingTip         `json:"tips"`
}
type LoadingConfig struct {
	Revision int64                   `json:"revision"`
	Scenes   map[string]LoadingScene `json:"scenes"`
}

func validLoadingText(s string, limit int, accents bool) bool {
	if strings.TrimSpace(s) != s || !utf8.ValidString(s) || utf8.RuneCountInString(s) > limit || strings.TrimSpace(strings.ReplaceAll(s, "*", "")) == "" {
		return false
	}
	count := strings.Count(s, "*")
	if count%2 != 0 || !accents && count != 0 || strings.Contains(s, "**") {
		return false
	}
	for _, v := range s {
		if unicode.IsControl(v) || unicode.In(v, unicode.Cf, unicode.Zl, unicode.Zp) {
			return false
		}
	}
	return true
}
func (c LoadingConfig) Valid() bool {
	if c.Revision < 0 || c.Scenes == nil || len(c.Scenes) > 24 {
		return false
	}
	entries := 0
	distinct := map[string]bool{}
	for k, v := range c.Scenes {
		entries += len(v.Images) + len(v.Tips)
		if !sceneKey.MatchString(k) || v.Images == nil || v.Tips == nil || len(v.Images) > 512 || len(v.Tips) > 2048 || !validGroups(v) {
			return false
		}
		used := map[string]bool{}
		for _, id := range v.Images {
			if !travelHash.MatchString(id) || used[id] {
				return false
			}
			used[id] = true
			distinct[id] = true
		}
		for _, tip := range v.Tips {
			if !validLoadingText(tip.Title, 18, false) || len(tip.Lines) < 1 || len(tip.Lines) > 2 {
				return false
			}
			for _, line := range tip.Lines {
				if !validLoadingText(line, 36, true) {
					return false
				}
			}
		}
	}
	return len(distinct) <= 512 && entries <= 4096
}
func (s *Store) Loading(ctx context.Context) (LoadingConfig, error) {
	var raw []byte
	var c LoadingConfig
	var rev int64
	err := s.DB.QueryRowContext(ctx, "SELECT revision,record_json FROM world_travel_history WHERE point_id=? ORDER BY revision DESC LIMIT 1", loadingID).Scan(&rev, &raw)
	if errors.Is(err, sql.ErrNoRows) {
		return LoadingConfig{Scenes: map[string]LoadingScene{}}, nil
	}
	if err != nil {
		return c, err
	}
	if json.Unmarshal(raw, &c) != nil || c.Revision != rev || rev < 1 || !c.Valid() {
		return LoadingConfig{}, ErrLoadingContent
	}
	return c, nil
}
func (s *Store) PublishLoading(ctx context.Context, actor string, c LoadingConfig) (LoadingConfig, error) {
	if actor == "" || !c.Valid() {
		return LoadingConfig{}, ErrLoadingContent
	}
	old, err := s.Loading(ctx)
	if err != nil {
		return LoadingConfig{}, err
	}
	if c.Revision != old.Revision {
		return LoadingConfig{}, ErrConflict
	}
	var allowed map[string]bool
	for _, scene := range c.Scenes {
		for _, hash := range scene.Images {
			if allowed == nil {
				allowed = map[string]bool{}
				assets, err := s.LoadingLibrary(ctx)
				if err != nil {
					return LoadingConfig{}, err
				}
				for _, item := range assets {
					allowed[item.Image] = true
				}
				// A replaced landmark must not invalidate the already published loading artwork.
				for _, current := range old.Scenes {
					for _, img := range current.Images {
						allowed[img] = true
					}
				}
			}
			if !allowed[hash] {
				return LoadingConfig{}, ErrLoadingContent
			}
		}
	}
	c.Revision++
	raw, err := json.Marshal(c)
	if err != nil {
		return LoadingConfig{}, err
	}
	_, err = s.DB.ExecContext(ctx, "INSERT INTO world_travel_history(point_id,revision,action_name,record_json,changed_by,updated_at) VALUES(?,?,?,?,?,UTC_TIMESTAMP(6))", loadingID, c.Revision, "loading", raw, actor)
	if duplicate(err) {
		return LoadingConfig{}, ErrConflict
	}
	return c, err
}

// An upload can be repeated by the author without creating another photo.
func (s *Store) checkLoadingImage(ctx context.Context, hash string) error {
	var raw []byte
	err := s.DB.QueryRowContext(ctx, "SELECT record_json FROM world_travel_history WHERE point_id=? AND revision=1", "loading:"+hash[:40]).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrLoadingContent
	}
	if err != nil {
		return err
	}
	var item struct {
		Image string `json:"image"`
	}
	if json.Unmarshal(raw, &item) != nil || item.Image != hash {
		return ErrLoadingContent
	}
	return nil
}
func (s *Store) RegisterLoadingImage(ctx context.Context, actor, hash string) error {
	if actor == "" || !travelHash.MatchString(hash) {
		return ErrLoadingContent
	}
	raw, _ := json.Marshal(map[string]string{"image": hash})
	_, err := s.DB.ExecContext(ctx, "INSERT INTO world_travel_history(point_id,revision,action_name,record_json,changed_by,updated_at) VALUES(?,1,'loading-image',?,?,UTC_TIMESTAMP(6))", "loading:"+hash[:40], raw, actor)
	if duplicate(err) {
		return s.checkLoadingImage(ctx, hash)
	}
	return err
}

type LoadingAsset struct {
	Image    string `json:"image"`
	Name     string `json:"name"`
	Source   string `json:"source"`
	Previous bool   `json:"previous"`
}

// Administrator-only library. Do not expose unpublished photos, poses, actor IDs
// or the rest of the travel directory in the public loading endpoint.
func (s *Store) LoadingLibrary(ctx context.Context) ([]LoadingAsset, error) {
	points, err := s.TravelPoints(ctx)
	if err != nil {
		return nil, err
	}
	cover, err := s.ResourceCover(ctx)
	if err != nil {
		return nil, err
	}
	out := []LoadingAsset{}
	seen := map[string]bool{}
	add := func(h, name, source string, old bool) {
		if !travelHash.MatchString(h) || seen[h] {
			return
		}
		seen[h] = true
		out = append(out, LoadingAsset{h, name, source, old})
	}
	names := map[string]string{resourceCoverID: "资源世界封面"}
	add(cover.Image, "资源世界封面", "travel", false)
	for _, p := range points {
		if p.Removed {
			continue
		}
		names[p.ID] = p.Name
		add(p.Image, p.Name, "travel", false)
	}
	rows, err := s.DB.QueryContext(ctx, "SELECT point_id,record_json FROM world_travel_history WHERE action_name IN ('photo','restore-photo','resource-cover','loading-image') ORDER BY updated_at DESC")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var uploaded []string
	for rows.Next() {
		var id string
		var raw []byte
		if err = rows.Scan(&id, &raw); err != nil {
			return nil, err
		}
		var row struct {
			Image string `json:"image"`
		}
		if json.Unmarshal(raw, &row) != nil {
			continue
		}
		if name, ok := names[id]; ok {
			add(row.Image, name, "travel", true)
		} else if strings.HasPrefix(id, "loading:") {
			uploaded = append(uploaded, row.Image)
		}
	}
	for _, h := range uploaded {
		if travelHash.MatchString(h) {
			add(h, "过场上传 · "+h[:8], "upload", false)
		}
	}
	return out, rows.Err()
}
