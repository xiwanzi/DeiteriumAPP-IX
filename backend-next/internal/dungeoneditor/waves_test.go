package dungeoneditor

import (
	"os"
	"testing"
)

func TestWaveArenaKeepsTypeAndRejectsSpawnOverlapOrAnEarlyExit(t *testing.T) {
	raw, err := os.ReadFile("testdata/wave-arena.json")
	if err != nil {
		t.Fatal(err)
	}
	_, draft, err := normalize(raw)
	if err != nil {
		t.Fatal(err)
	}
	const mode = "WAVE_ARENA"
	if !matchesDefinition(Draft{Mode: mode}, draft) || matchesDefinition(Draft{Mode: "STAGE_ROUTES"}, draft) {
		t.Fatal("wave type must survive an editor round trip")
	}
	if issues := localIssues(mode, draft); len(issues) != 0 {
		t.Fatal(issues)
	}
	graph := draft["taskGraph"].(map[string]any)
	rule := graph["rules"].(map[string]any)["wave_1"].(map[string]any)
	actions := rule["onStart"].([]any)
	rule["onStart"] = append(actions, actions[0])
	if len(localIssues(mode, draft)) == 0 {
		t.Fatal("overlapping spawn points passed")
	}
	rule["onStart"] = actions
	graph["edges"].([]any)[0].(map[string]any)["to"] = "$end"
	if len(localIssues(mode, draft)) == 0 {
		t.Fatal("bypass of all waves passed")
	}
}
