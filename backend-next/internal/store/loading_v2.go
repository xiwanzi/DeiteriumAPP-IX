package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"sort"
	"strings"
)

type SlideRule struct {
	Category string `json:"category,omitempty"`
	Weight   int    `json:"weight,omitempty"`
	Starts   int64  `json:"starts,omitempty"`
	Ends     int64  `json:"ends,omitempty"`
	Disabled bool   `json:"disabled,omitempty"`
}

func (t SlideRule) valid() bool {
	return t.Weight >= 0 && t.Weight <= 100 && t.Starts >= 0 && t.Ends >= 0 && t.Starts < 4102444800 && t.Ends < 4102444800 &&
		(t.Ends == 0 || t.Starts < t.Ends) && (t.Category == "" || validLoadingText(t.Category, 24, false))
}
func (t SlideRule) active(now int64) bool {
	return !t.Disabled && now >= t.Starts && (t.Ends == 0 || now < t.Ends)
}
func (c LoadingConfig) Keys() []string {
	keys := make([]string, 0, len(c.Scenes))
	for key := range c.Scenes {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

// Legacy clients parse at most 8 unique images and 8 tips per scene.
// V2 sends one consistent, revision-bound index sliced over all scenes.
func (c LoadingConfig) PublicWindow(at int64, legacy bool, page int) (LoadingConfig, int, int64) {
	o := LoadingConfig{Revision: c.Revision, Scenes: map[string]LoadingScene{}}
	keys := c.Keys()
	sort.SliceStable(keys, func(i, j int) bool { return keys[i] == "global" && keys[j] != "global" })
	total := 0
	distinct := map[string]bool{}
	var boundary int64
	window := func() bool { slot := total; total++; return slot/64 == page }
	note := func(r SlideRule) {
		if r.Disabled {
			return
		}
		for _, v := range []int64{r.Starts, r.Ends} {
			if v > 0 && v <= at && v > boundary {
				boundary = v
			}
		}
	}
	for _, key := range keys {
		if legacy && len(o.Scenes) >= 12 {
			break
		}
		a := c.Scenes[key]
		row := LoadingScene{Images: []string{}, Tips: []LoadingTip{}}
		if !legacy {
			row.Mode = a.Mode
			row.Art = map[string]SlideRule{}
		}
		usable := map[string]bool{}
		for _, img := range a.Images {
			opt := a.Art[img]
			note(opt)
			if !opt.active(at) {
				continue
			}
			usable[img] = true
			if legacy {
				if !distinct[img] && len(distinct) >= 8 {
					continue
				}
				distinct[img] = true
			} else if !window() {
				continue
			}
			row.Images = append(row.Images, img)
			if !legacy && opt != (SlideRule{}) {
				row.Art[img] = opt
			}
		}
		for _, t := range a.Tips {
			note(t.SlideRule)
			if !t.active(at) || t.Image != "" && !usable[t.Image] {
				continue
			}
			if legacy {
				if len(row.Tips) >= 8 || a.Mode == "paired" || t.Image != "" {
					continue
				}
				t = LoadingTip{Title: t.Title, Lines: t.Lines}
			} else if !window() {
				continue
			}
			row.Tips = append(row.Tips, t)
		}
		o.Scenes[key] = row
	}
	pages := (total + 63) / 64
	if pages == 0 {
		pages = 1
	}
	return o, pages, boundary
}
func (s *Store) LoadingVersions(ctx context.Context) ([]int64, error) {
	rows, err := s.DB.QueryContext(ctx, "SELECT revision FROM world_travel_history WHERE point_id=? ORDER BY revision DESC LIMIT 100", loadingID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []int64{}
	for rows.Next() {
		var r int64
		if err := rows.Scan(&r); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}
func (s *Store) LoadingVersion(ctx context.Context, r int64) (LoadingConfig, error) {
	var c LoadingConfig
	var raw []byte
	err := s.DB.QueryRowContext(ctx, "SELECT record_json FROM world_travel_history WHERE point_id=? AND revision=?", loadingID, r).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return c, ErrLoadingContent
	}
	if err != nil {
		return c, err
	}
	if json.Unmarshal(raw, &c) != nil || c.Revision != r || !c.Valid() {
		return LoadingConfig{}, ErrLoadingContent
	}
	return c, nil
}
func validGroups(v LoadingScene) bool {
	if v.Mode != "" && v.Mode != "random" && v.Mode != "category" && v.Mode != "paired" {
		return false
	}
	assets := map[string]bool{}
	for _, img := range v.Images {
		assets[img] = true
	}
	for k, r := range v.Art {
		if !assets[k] || !r.valid() {
			return false
		}
	}
	for _, t := range v.Tips {
		if !t.SlideRule.valid() || (t.Image != "" && (!assets[t.Image] || v.Mode != "paired")) || (v.Mode == "paired" && t.Image == "") {
			return false
		}
		if v.Mode == "category" && strings.TrimSpace(t.Category) == "" {
			return false
		}
	}
	return true
}
