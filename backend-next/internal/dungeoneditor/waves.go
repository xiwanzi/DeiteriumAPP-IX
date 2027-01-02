package dungeoneditor

import "encoding/json"

// Keep the editor draft opaque. The game checks the model catalogue, collision
// and the current encounter budget again before it admits a player.
func validateWaves(content, graph map[string]any) []Issue {
	bad := func(message string) []Issue {
		return []Issue{{"ERROR", "WAVE_ARENA_INVALID", "Tasks", message}}
	}
	var data struct {
		Tasks []struct {
			ID, Kind, ExpireOn string
			Optional           bool
		}
		Edges []struct {
			From, To string
			Optional bool
			Route    any
		}
		Rules map[string]struct {
			Trigger, Completion struct{ Type string }
			OnStart             []struct {
				Type, RegionRef, EntityRef string
				Count                      int
			}
			OnComplete, Release []any
			Carry               bool
			Visible             *bool
		}
	}
	raw, err := json.Marshal(graph)
	if err != nil || json.Unmarshal(raw, &data) != nil || len(data.Tasks) == 0 || len(data.Tasks) != len(data.Rules) {
		return bad("波次挑战需要完整的清敌任务")
	}
	policy, _ := content["runPolicy"].(map[string]any)
	legacy, _ := content["stages"].([]any)
	if intField(policy, "maxPlayers") != 1 || content["openZone"] != nil || content["stageRoutes"] != nil || len(legacy) > 0 {
		return bad("波次挑战仅支持单人，不能混入战区或旧版阶段规则")
	}
	regions, _ := content["regions"].(map[string]any)
	presets, _ := content["entityPresets"].(map[string]any)
	pending := make(map[string]bool)
	for _, task := range data.Tasks {
		rule := data.Rules[task.ID]
		if task.ID == "" || task.ID == "$start" || task.ID == "$end" || pending[task.ID] || task.Kind != "KILL" ||
			task.Optional || task.ExpireOn != "" || rule.Trigger.Type != "IMMEDIATE" ||
			rule.Completion.Type != "ALL_EVENT_SPAWNED_ENTITIES_DEAD" || rule.Carry ||
			rule.Visible != nil && !*rule.Visible || len(rule.OnStart) == 0 || len(rule.OnComplete)+len(rule.Release) != 0 {
			return bad("每波须立即出敌并在全部击败后结束")
		}
		pending[task.ID] = true
		positions := make(map[[3]int64]bool)
		for _, action := range rule.OnStart {
			region, _ := regions[action.RegionRef].(map[string]any)
			point, _ := region["min"].(map[string]any)
			x, okX := int64Field(point, "x")
			y, okY := int64Field(point, "y")
			z, okZ := int64Field(point, "z")
			pos := [3]int64{x, y, z}
			if action.Type != "SPAWN_ENTITY" || action.Count != 1 || presets[action.EntityRef] == nil ||
				region["type"] != "POINT" || region["unplaced"] == true || !okX || !okY || !okZ || positions[pos] {
				return bad("每名敌人需要独立的有效出生点和岗位")
			}
			positions[pos] = true
		}
	}
	next := make(map[string]string)
	for _, edge := range data.Edges {
		if edge.Optional || edge.Route != nil || next[edge.From] != "" || edge.From == "" || edge.To == "" {
			return bad("每波只允许一条必经连线")
		}
		next[edge.From] = edge.To
	}
	for node := "$start"; node != "$end"; {
		to := next[node]
		delete(next, node)
		if to != "$end" && !pending[to] {
			return bad("波次连线断开或循环")
		}
		delete(pending, to)
		node = to
	}
	if len(pending)+len(next) > 0 {
		return bad("存在未连接的波次或事件")
	}
	return nil
}
