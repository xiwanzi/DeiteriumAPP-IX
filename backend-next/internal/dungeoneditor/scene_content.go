package dungeoneditor

// normalizeStageScene folds the retired template-level spawn into the task graph.
// CHECKPOINT tasks and their region references remain part of the mission.
func normalizeStageScene(object map[string]any) {
	if mode := object["orchestrationMode"]; mode != nil && mode != "STAGE_ROUTES" && mode != "WAVE_ARENA" {
		return
	}
	if graph, ok := object["taskGraph"].(map[string]any); ok {
		start, hasStart := graph["start"].(map[string]any)
		if _, hasSpawn := start["spawnPointRef"]; !hasSpawn {
			spawn, _ := object["playerSpawnRef"].(string)
			if spawn == "" {
				legacy, _ := object["checkpoints"].(map[string]any)
				initial, _ := legacy["initial_spawn"].(map[string]any)
				spawn, _ = initial["pointRef"].(string)
			}
			if spawn != "" {
				if !hasStart {
					start = make(map[string]any)
					graph["start"] = start
				}
				start["spawnPointRef"] = spawn
			}
		}
	}
	delete(object, "playerSpawnRef")
	delete(object, "checkpoints")

	if scene, ok := object["sceneOrganization"].(map[string]any); ok {
		if entries, ok := scene["entries"].([]any); ok {
			kept := entries[:0]
			for _, value := range entries {
				entry, _ := value.(map[string]any)
				if entry["category"] != "checkpoint" {
					kept = append(kept, value)
				}
			}
			scene["entries"] = kept
		}
	}
}
