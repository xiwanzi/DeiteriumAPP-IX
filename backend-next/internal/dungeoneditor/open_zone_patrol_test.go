package dungeoneditor

import (
	"os"
	"testing"
)

func TestPatrolDraftBoundsAndReferences(t *testing.T) {
	raw, err := os.ReadFile("testdata/open-zone.json")
	if err != nil {
		t.Fatal(err)
	}
	_, doc, err := normalize(raw)
	if err != nil {
		t.Fatal(err)
	}
	zone := doc["openZone"].(map[string]any)
	r := doc["regions"].(map[string]any)
	r["road"] = map[string]any{"id": "road", "type": "VOLUME", "min": r["spawn"].(map[string]any)["min"], "max": r["cache"].(map[string]any)["min"]}
	route := map[string]any{"id": "line", "name": "道路", "pointRefs": []string{"spawn", "cache"}, "waitSeconds": 1}
	member := map[string]any{"entityRef": "foot", "regionRef": "spawn", "count": 1, "routeRef": "line"}
	team := map[string]any{"id": "roadguard", "name": "护卫", "regionRef": "road", "members": []any{member}}
	zone["patrolRoutes"] = []any{route}
	zone["roadPatrols"] = []any{team}
	zone["denseSandstorm"] = true
	preset := map[string]any{"entityType": "deuterium_mmo_vfx:cha_berserker"}
	doc["entityPresets"] = map[string]any{"foot": preset}
	if problems := validateOpenZone(doc); len(problems) != 0 {
		t.Fatal(problems)
	}
	for _, item := range []struct {
		m   map[string]any
		key string
		bad any
	}{
		{member, "sentry", true}, {member, "routeRef", "unknown"}, {member, "count", 2}, {member, "regionRef", "exit"},
		{route, "pointRefs", []string{"spawn", "spawn"}}, {route, "pointRefs", []string{"spawn", "area"}},
		{route, "waitSeconds", 61}, {route, "loop", true}, {team, "id", "post"}, {team, "members", []any{member, member}},
		{team, "regionRef", "exit"}, {team, "members", []any{}}, {preset, "entityType", "minecraft:zombie"},
		{zone, "denseSandstorm", "yes"},
	} {
		old, ok := item.m[item.key]
		item.m[item.key] = item.bad
		if len(validateOpenZone(doc)) == 0 {
			t.Errorf("accepted invalid %s = %v", item.key, item.bad)
		}
		if ok {
			item.m[item.key] = old
		} else {
			delete(item.m, item.key)
		}
	}
}
