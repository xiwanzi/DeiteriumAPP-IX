package store

import (
	"context"
	"fmt"
	"math/rand/v2"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Share one lightweight ranking across browsers, never product bodies, prices
// or viewer-specific offers. Keep older generations for in-flight cursors.
const (
	storefrontRefresh     = 5 * time.Minute
	storefrontGenerations = 24
)

type storefrontCache struct {
	sync.Mutex
	snapshots []storefrontSnapshot
}

type storefrontSnapshot struct {
	id      string
	created time.Time
	items   []storefrontItem
}

type storefrontItem struct {
	seq, units int64
	soldOut    bool
}

const storefrontSQL = `SELECT p.sequence_id, COALESCE(sales.units,0) AS units,
 (p.available_stock IS NOT NULL AND p.available_stock <= 0) AS sold_out
 FROM catalog_records_v2 p LEFT JOIN (
 SELECT h.product_id, SUM(h.quantity) AS units
 FROM commerce_resources_v2 r
 JOIN commerce_stock_holds_v2 h ON h.resource_id=r.resource_id
 WHERE r.resource_kind='ORDER' AND r.channel='OFFICIAL_STORE'
 AND r.created_at >= UTC_TIMESTAMP() - INTERVAL 30 DAY
 AND r.funds_state IN ('PAID','HELD','SETTLED')
 AND r.state NOT IN ('CANCELLED','REFUNDED') AND h.state <> 'RELEASED'
 GROUP BY h.product_id
 ) sales ON sales.product_id=p.resource_id
 WHERE p.kind='product' AND p.state='ACTIVE' AND p.published_body IS NOT NULL
 ORDER BY sold_out, units DESC, p.sequence_id`

func (s *Store) storefrontSnapshot(ctx context.Context, id string) (storefrontSnapshot, error) {
	c := &s.storefront
	c.Lock()
	defer c.Unlock()
	if id != "" {
		for _, snap := range c.snapshots {
			if snap.id == id {
				return snap, nil
			}
		}
		return storefrontSnapshot{}, catalogError(409, "STOREFRONT_EXPIRED", "本次浏览已过期，请重新加载商城首页。")
	}
	if len(c.snapshots) > 0 && time.Since(c.snapshots[0].created) < storefrontRefresh {
		return c.snapshots[0], nil
	}
	rows, err := s.DB.QueryContext(ctx, storefrontSQL)
	if err != nil {
		return storefrontSnapshot{}, err
	}
	defer rows.Close()
	snap := storefrontSnapshot{id: ID("home_"), created: time.Now()}
	for rows.Next() {
		var item storefrontItem
		if err := rows.Scan(&item.seq, &item.units, &item.soldOut); err != nil {
			return storefrontSnapshot{}, err
		}
		snap.items = append(snap.items, item)
	}
	if err := rows.Err(); err != nil {
		return storefrontSnapshot{}, err
	}
	c.snapshots = append([]storefrontSnapshot{snap}, c.snapshots[:min(len(c.snapshots), storefrontGenerations-1)]...)
	return snap, nil
}

// Odd slots follow sales, even slots discover the rest. Shuffle ties before
// splitting so equal sellers compete fairly even at the boundary.
func (s storefrontSnapshot) order(seed uint64) ([]int64, int) {
	rng := rand.New(rand.NewPCG(seed, 0))
	ids := make([]int64, len(s.items))
	available, hot := 0, 0
	for i, item := range s.items {
		ids[i] = item.seq
		if !item.soldOut {
			available++
			if item.units > 0 {
				hot++
			}
		}
	}
	shuffle := func(group []int64) {
		rng.Shuffle(len(group), func(i, j int) { group[i], group[j] = group[j], group[i] })
	}
	for start := 0; start < hot; {
		end := start + 1
		for end < hot && s.items[start].units == s.items[end].units {
			end++
		}
		shuffle(ids[start:end])
		start = end
	}
	hot = min(hot, (available+1)/2)
	shuffle(ids[hot:available])
	shuffle(ids[available:])
	result := make([]int64, 0, len(ids))
	for i := 0; i < hot; i++ {
		result = append(result, ids[i])
		if hot+i < available {
			result = append(result, ids[hot+i])
		}
	}
	return append(result, ids[min(2*hot, available):]...), available
}

func (s *Store) CatalogRecommendations(ctx context.Context) ([]CatalogRecordV2, error) {
	snap, err := s.storefrontSnapshot(ctx, "")
	if err != nil {
		return nil, err
	}
	ids, n := snap.order(rand.Uint64())
	rows, _, err := s.storefrontRows(ctx, ids[:n], 6, true)
	return rows, err
}

// Keep the seed and generation stable across pages, including retries.
func (s *Store) StorefrontPage(ctx context.Context, scope, cursor string, limit int) ([]CatalogRecordV2, string, error) {
	if limit < 1 || limit > 100 {
		return nil, "", catalogInvalid()
	}
	var id string
	var offset int64
	seed := rand.Uint64()
	if cursor != "" {
		parts := strings.SplitN(cursor, ".", 4)
		if len(cursor) > 512 || len(parts) != 4 || parts[0] != "home" {
			return nil, "", catalogInvalid()
		}
		id = parts[1]
		var err error
		seed, err = strconv.ParseUint(parts[2], 10, 64)
		if err != nil || id == "" {
			return nil, "", catalogInvalid()
		}
		offset, err = CatalogParseCursorV2(scope+"|"+id+"|"+parts[2], parts[3])
		if err != nil || offset == 0 {
			return nil, "", catalogInvalid()
		}
	}
	snap, err := s.storefrontSnapshot(ctx, id)
	if err != nil {
		return nil, "", err
	}
	if offset > 0 && offset >= int64(len(snap.items)) {
		return nil, "", catalogInvalid()
	}
	ids, _ := snap.order(seed)
	rows, consumed, err := s.storefrontRows(ctx, ids[offset:], limit+1, false)
	if err != nil || len(rows) <= limit {
		return rows, "", err
	}
	// Resume at the lookahead row, counting gaps after unlisting.
	prefix := fmt.Sprintf("%s|%d", snap.id, seed)
	next := CatalogCursorV2(scope+"|"+prefix, offset+int64(consumed)-1)
	return rows[:limit], fmt.Sprintf("home.%s.%d.%s", snap.id, seed, next), nil
}

// Recheck publication and fetch current stock in page-sized batches. Skip
// products taken down since the snapshot without shifting subsequent pages.
func (s *Store) storefrontRows(ctx context.Context, ids []int64, limit int, inStock bool) ([]CatalogRecordV2, int, error) {
	out := make([]CatalogRecordV2, 0, limit)
	consumed := 0
	for len(ids) > 0 && len(out) < limit {
		batch := ids[:min(len(ids), limit)]
		args := make([]any, len(batch))
		for i, seq := range batch {
			args[i] = seq
		}
		q := catalogSelect + " WHERE kind='product' AND state='ACTIVE' AND published_body IS NOT NULL AND sequence_id IN (" + strings.TrimSuffix(strings.Repeat("?,", len(batch)), ",") + ")"
		if inStock {
			q += " AND (available_stock IS NULL OR available_stock>0)"
		}
		rows, err := s.DB.QueryContext(ctx, q, args...)
		if err != nil {
			return nil, 0, err
		}
		bySeq := make(map[int64]CatalogRecordV2, len(batch))
		for rows.Next() {
			d, err := catalogScan(rows)
			if err != nil {
				rows.Close()
				return nil, 0, err
			}
			bySeq[d.Sequence] = d
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return nil, 0, err
		}
		for _, seq := range batch {
			consumed++
			if d, ok := bySeq[seq]; ok {
				out = append(out, d)
				if len(out) == limit {
					break
				}
			}
		}
		ids = ids[len(batch):]
	}
	return out, consumed, nil
}
