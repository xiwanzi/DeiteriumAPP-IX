package httpapi

import (
	"context"
	"encoding/base64"
	"net/http"
	"strconv"
	"strings"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/supply"
)

// Only used by the authenticated management API. Editor pictures stay private
// until an explicit publication changes their visibility.
func (s *Server) supplyDraftArt(ctx context.Context, pools []store.SupplyPool) (map[string]any, error) {
	out := map[string]any{}
	for _, p := range pools {
		for _, id := range p.Definition.AllArtwork() {
			digest := supply.EditorArtworkHash(id)
			if digest == "" || out[id] != nil {
				continue
			}
			var picture []byte
			var published bool
			var width, height int
			err := s.Store.DB.QueryRowContext(ctx, "SELECT published,width,height,picture FROM supply_editor_artwork WHERE sha256=?", digest).Scan(&published, &width, &height, &picture)
			if err != nil {
				return nil, err
			}
			kind := http.DetectContentType(picture)
			if kind != "image/webp" && kind != "image/png" {
				continue
			}
			url := s.Config.PublicOrigin + publicSupplyEditorArtworkPath + digest
			if !published {
				url = "data:" + kind + ";base64," + base64.StdEncoding.EncodeToString(picture)
			}
			label := p.Definition.Name
			switch id {
			case p.Definition.Art.Hero:
				label += " · 主视觉"
			case p.Definition.Art.TitleImage:
				label += " · 艺术字"
			case p.Definition.Art.Rail:
				label += " · 侧栏"
			default:
				label += " · " + digest[:8]
			}
			out[id] = map[string]any{"assetId": id, "altText": label, "sha256": digest, "contentType": kind, "url": url, "width": width, "height": height, "sizeBytes": len(picture)}
		}
	}
	return out, nil
}

func builtinSupplyArt() map[string]any {
	out := map[string]any{}
	for id, file := range supply.BuiltinArtwork() {
		out[id] = map[string]any{"assetId": id, "builtin": "deuterium_pve:textures/gui/supply/" + file, "url": "/supply-art/" + file, "altText": id}
	}
	return out
}

func (s *Server) supplyArtwork(ctx context.Context, pool store.SupplyPool, published bool) (map[string]any, error) {
	out := map[string]any{}
	builtin := builtinSupplyArt()
	if !published {
		var err error
		out, err = s.supplyDraftArt(ctx, []store.SupplyPool{pool})
		if err != nil {
			return nil, err
		}
	}
	for _, id := range pool.Definition.AllArtwork() {
		if out[id] != nil {
			continue
		}
		if digest := supply.EditorArtworkHash(id); digest != "" {
			image, err := s.Store.SupplyEditorArtworkInfo(ctx, digest, published)
			if err != nil {
				return nil, err
			}
			out[id] = map[string]any{"assetId": id, "sha256": digest, "contentType": image.ContentType,
				"url":   s.Config.PublicOrigin + publicSupplyEditorArtworkPath + digest,
				"width": image.Width, "height": image.Height, "sizeBytes": image.SizeBytes}
			continue
		}
		if strings.HasPrefix(id, "builtin-") {
			if builtin[id] == nil {
				return nil, store.ErrAssetUnavailable
			}
			out[id] = builtin[id]
			continue
		}
		kind, ref := "SUPPLY_DRAFT", pool.ID
		if published {
			kind = "SUPPLY_REVISION"
			ref = pool.ID + "_" + strconv.FormatInt(pool.PublishedRevision, 10)
		}
		asset, err := s.Store.AssetForBindingV2(ctx, kind, ref, id)
		if err != nil {
			return nil, err
		}
		out[id] = asset
	}
	return out, nil
}

func (s *Server) registerSupplyArtwork(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/v1/admin/supply/assets", func(w http.ResponseWriter, r *http.Request) {
		if _, err := s.admin(r, "platform.admin"); err != nil {
			failError(w, r, err)
			return
		}
		rows, err := s.Store.DB.QueryContext(r.Context(), "SELECT asset_id,user_id FROM asset_uploads_v2 WHERE purpose='SUPPLY_ART' AND status='READY' AND removed_at IS NULL AND lifecycle_state='ACTIVE' ORDER BY created_at DESC LIMIT 200")
		if err != nil {
			assetErrorV2(w, r, err)
			return
		}
		type owned struct{ id, owner string }
		ids := []owned{}
		for rows.Next() {
			var a owned
			if err = rows.Scan(&a.id, &a.owner); err != nil {
				rows.Close()
				assetErrorV2(w, r, err)
				return
			}
			ids = append(ids, a)
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			assetErrorV2(w, r, err)
			return
		}
		items := []map[string]any{}
		for _, a := range ids {
			asset, e := s.Store.AssetV2(r.Context(), a.owner, a.id)
			if e != nil {
				assetErrorV2(w, r, e)
				return
			}
			items = append(items, asset)
		}
		v2Success(w, r, map[string]any{"items": items, "builtins": builtinSupplyArt(), "models": supply.ModelKeys})
	})
	mux.HandleFunc("GET /api/v1/admin/supply/pools/{poolId}/preview", func(w http.ResponseWriter, r *http.Request) {
		if _, err := s.admin(r, "platform.admin"); err != nil {
			failError(w, r, err)
			return
		}
		pools, err := s.Store.SupplyPools(r.Context(), true)
		if err != nil {
			catalogFailV2(w, r, err)
			return
		}
		for _, pool := range pools {
			if pool.ID != r.PathValue("poolId") {
				continue
			}
			art, e := s.supplyArtwork(r.Context(), pool, false)
			if e != nil {
				assetErrorV2(w, r, e)
				return
			}
			v2Success(w, r, map[string]any{"pool": pool, "artwork": art})
			return
		}
		failure(w, r, 404, "NOT_FOUND", "卡池不存在")
	})
}
