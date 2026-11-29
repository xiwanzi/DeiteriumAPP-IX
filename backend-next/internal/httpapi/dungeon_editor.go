package httpapi

import (
	"database/sql"
	"log/slog"
	"net/http"

	"github.com/xiwanzi/DeuteriumAPP/backend-next/internal/dungeoneditor"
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
