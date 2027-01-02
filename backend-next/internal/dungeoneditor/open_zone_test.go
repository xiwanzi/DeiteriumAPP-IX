package dungeoneditor

import (
	"bytes"
	"os"
	"strings"
	"testing"
)

func TestZoneDraftReview(t *testing.T) {
	raw, err := os.ReadFile("testdata/open-zone.json")
	if err != nil {
		t.Fatal(err)
	}
	canonical, doc, err := normalize(raw)
	if err != nil {
		t.Fatal(err)
	}
	draft := Draft{Summary: Summary{Mode: "OPEN_ZONE"}}
	if !matchesDefinition(draft, doc) || matchesDefinition(Draft{Summary: Summary{Mode: "STAGE_ROUTES"}}, doc) {
		t.Fatal("zone mode confused with stages")
	}
	if problems := localIssues(draft.Mode, doc); len(problems) != 0 {
		t.Fatalf("unexpected issues %+v", problems)
	}
	again, _, err := normalize(canonical)
	if err != nil || !bytes.Equal(again, canonical) {
		t.Fatal("zone does not round trip")
	}
	for _, pair := range [][2]string{
		{"\"drawCount\": 1", "\"drawCount\": 2"},
		{"\"outpostId\": \"post\"", "\"outpostId\": \"other\""},
		{"\"extractionSeconds\": 8", "\"extractionSeconds\": 300"},
		{"\"reinforcementChance\": 0", "\"reinforcementChance\": 51"},
		{"\"spawnPointRef\": \"spawn\"", "\"spawnPointRef\": \"area\""},
		{"\"kind\": \"OUTPOST\"", "\"kind\": \"SUPPLY\""},
		{"\"tasks\": []", "\"tasks\": [{}]"},
		{"\"maxPlayers\": 1", "\"maxPlayers\": 2"},
	} {
		_, bad, err := normalize([]byte(strings.Replace(string(raw), pair[0], pair[1], 1)))
		if err != nil || len(localIssues(draft.Mode, bad)) == 0 {
			t.Errorf("accepted invalid zone: %v", pair)
		}
		if strings.Contains(pair[0], "maxPlayers") && matchesDefinition(draft, bad) {
			t.Error("multiplayer cannot be saved")
		}
	}
	doc["openZone"] = map[string]any{}
	if !matchesDefinition(draft, doc) || len(localIssues(draft.Mode, doc)) == 0 {
		t.Error("incomplete zone must save but fail review")
	}
	delete(doc, "orchestrationMode")
	if matchesDefinition(draft, doc) {
		t.Error("implicit zone mode")
	}
}

func TestOutpostDeploymentBudget(t *testing.T) {
	raw, err := os.ReadFile("testdata/open-zone.json")
	if err != nil {
		t.Fatal(err)
	}
	_, doc, err := normalize(raw)
	if err != nil {
		t.Fatal(err)
	}
	doc["entityPresets"] = map[string]any{"foot": map[string]any{"entityType": "deuterium_mmo_vfx:cha_berserker"}}
	zone := doc["openZone"].(map[string]any)
	post := zone["outposts"].([]any)[0].(map[string]any)
	for _, total := range []int{301, 512, 513} {
		var guards []any
		for i := 0; i < total; i += 32 {
			guards = append(guards, map[string]any{"entityRef": "foot", "regionRef": "spawn", "count": min(total-i, 32)})
		}
		post["guards"] = guards
		if issues := validateOpenZone(doc); (len(issues) == 0) != (total <= 512) {
			t.Fatalf("unexpected review for %d guards: %v", total, issues)
		}
	}
}
