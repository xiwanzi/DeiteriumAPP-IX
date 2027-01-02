package dungeoneditor

import (
	"bytes"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
)

// Table writes are conditional on the game server's last accepted revision.
// Neither a draft nor a failed request is ever replayed into the publication queue.
func (r *Runtime) handleLiveTable(resource string) func(http.ResponseWriter, *http.Request, string, string) {
	return func(w http.ResponseWriter, req *http.Request, actor, id string) {
		if r.Authority == nil {
			writeError(w, req, ErrUnavailable)
			return
		}
		var body json.RawMessage
		if req.Method == http.MethodPut {
			if !readJSONBody(w, req, 512<<10, &body) {
				return
			}
			var edit struct {
				Template string          `json:"template"`
				Revision int             `json:"revision"`
				Version  string          `json:"version"`
				Scenario json.RawMessage `json:"scenario"`
				Boss     json.RawMessage `json:"boss"`
				Base     json.RawMessage `json:"base"`
			}
			decoder := json.NewDecoder(bytes.NewReader(body))
			decoder.DisallowUnknownFields()
			if decoder.Decode(&edit) != nil || edit.Template != id || !validSHA256Hex(edit.Version) ||
				resource == "encounters" && (edit.Revision < 1 || len(edit.Scenario) == 0 || edit.Scenario[0] != '{' || edit.Base != nil) ||
				resource == "loot/base" && (len(edit.Base) == 0 || edit.Base[0] != '{' || edit.Scenario != nil || edit.Boss != nil || edit.Revision != 0) {
				writeFail(w, 400, "BAD_REQUEST", "缺少配置版本、数据格式错误或副本不匹配")
				return
			}
		}
		data, err := r.Authority.request(req.Context(), req.Method, authorityDungeonPath(id)+"/"+resource, nil, body, 6<<20)
		switch {
		case errors.Is(err, ErrConflict):
			writeFail(w, 409, "VERSION_CONFLICT", "地图或配置已变化，未覆盖现有数据。请保留当前修改并重新读取。")
		case errors.Is(err, ErrNotFound):
			writeFail(w, 404, "NOT_FOUND", "未找到已发布的副本或游戏节点未安装配置接口")
		case err != nil:
			writeError(w, req, err)
		default:
			if req.Method == http.MethodPut {
				slog.Info("dungeon table saved", "actor", actor, "dungeon", id, "resource", resource)
			}
			writeRawJSON(w, req, data)
		}
	}
}
