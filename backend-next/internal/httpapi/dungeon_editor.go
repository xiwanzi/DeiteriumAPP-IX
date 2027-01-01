package httpapi

import (
	"database/sql"
	"log/slog"
	"net/http"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/dungeoneditor"
	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/store"
)

func (s *Server) initDungeonEditor() {
	de := s.Config.DungeonEditor
	var db *sql.DB
	if s.Store != nil {
		db = s.Store.DB
	}
	rt, err := dungeoneditor.Open(s.ctx, db, dungeoneditor.Options{
		DataDir:              de.DataDir,
		ResourcesDir:         de.ResourcesDir,
		ResourceArchives:     de.ResourceArchives,
		AuthorityURL:         de.AuthorityURL,
		AuthorityNode:        de.AuthorityNode,
		AuthorityCA:          de.AuthorityCA,
		AuthorityToken:       de.AuthorityToken,
		AuthorityTokenSHA256: de.AuthorityTokenSHA256,
	})
	if err != nil {
		slog.Error("dungeon editor initialization failed", "error", err)
		return
	}
	s.dungeons = rt
	if rt != nil && rt.Catalog != nil && s.Store != nil {
		var templates []store.ShopCatalogTemplate
		for _, m := range rt.Catalog.ShopModels() {
			kind := "枪械配件"
			if m.ItemID == "tacz:modern_kinetic_gun" {
				kind = "枪械"
			}
			templates = append(templates, store.ShopCatalogTemplate{
				CatalogKey: "pack/" + m.ItemID + "/" + m.Ref, Kind: "ITEM_TEMPLATE", Name: m.Name, TypeLabel: kind,
				ItemID: m.ItemID, ItemRef: m.Ref, Icon: m.Icon, Rarity: 4, DefaultQty: 1, DeliveryMode: "INVENTORY",
			})
		}
		s.Store.SetShopModels(templates)
	}
}

func (s *Server) registerDungeonEditor(mux *http.ServeMux) {
	if s.dungeons == nil {
		return
	}
	s.dungeons.Register(mux, func(w http.ResponseWriter, r *http.Request) (string, bool) {
		actor, err := s.admin(r, "platform.admin")
		if err != nil {
			failError(w, r, err)
			return "", false
		}
		return actor.ID, true
	})
}
