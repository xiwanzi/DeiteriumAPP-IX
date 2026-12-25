package dungeoneditor

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"
)

var zoneID = regexp.MustCompile("^[a-z0-9][a-z0-9_]{0,63}$")

// The draft remains opaque when saved. Decode a separate projection only for review.
// Item templates and the live entity registry are checked again by the authority.
type zoneSpawn struct {
	EntityRef, RegionRef, RouteRef string
	Count                          int
	Sentry                         bool
}

type zoneDefinition struct {
	DenseSandstorm bool
	PatrolRoutes   []struct {
		ID, Name    string
		PointRefs   []string
		Loop        bool
		WaitSeconds int
	}
	RoadPatrols []struct {
		ID, Name, RegionRef string
		Members             []zoneSpawn
	}
	ExtractionSeconds int
	ExtractionRefs    []string
	Outposts          []struct {
		ID, Name, RegionRef, ObjectiveRef              string
		Guards, Reinforcements                         []zoneSpawn
		ReinforcementChance, ReinforcementDelaySeconds int
		SecuredRewards, BonusRewards                   []map[string]any
	}
	Boxes []struct {
		ID, Kind, OutpostID string
		PointRefs           []string
		DrawCount           int
		Rewards             []map[string]any
	}
}

func validateOpenZone(object map[string]any) []Issue {
	var issues []Issue
	fail := func(path, msg string) {
		issues = append(issues, Issue{"ERROR", "OPEN_ZONE_INVALID", "OpenZone" + path, msg})
	}
	raw, err := json.Marshal(object["openZone"])
	var zone zoneDefinition
	if err != nil || object["openZone"] == nil || json.Unmarshal(raw, &zone) != nil {
		fail("", "战区定义缺失或字段类型不匹配")
		return issues
	}
	policy, _ := object["runPolicy"].(map[string]any)
	if _, ok := intRange(policy, "reviveLimit", 0, 1); !ok || intField(policy, "maxPlayers") != 1 {
		fail("", "战区只允许单人，最多自救一次")
	}
	graph, _ := object["taskGraph"].(map[string]any)
	tasks, _ := graph["tasks"].([]any)
	edges, _ := graph["edges"].([]any)
	rules, _ := graph["rules"].(map[string]any)
	stages, _ := object["stages"].([]any)
	if len(tasks)+len(edges)+len(rules)+len(stages) > 0 || object["stageRoutes"] != nil {
		fail("", "不能混用任务图或阶段流程")
	}
	if zone.ExtractionSeconds < 1 || zone.ExtractionSeconds > 60 || zone.ExtractionSeconds >= intField(object, "timeLimitSeconds") {
		fail("/extractionSeconds", "撤离读条应在 1 到 60 秒之间且短于行动时限")
	}
	if len(zone.ExtractionRefs) < 1 || len(zone.ExtractionRefs) > 16 || len(zone.Outposts) < 1 || len(zone.Outposts) > 32 || len(zone.Boxes) > 64 {
		fail("", "需要 1 到 16 个撤离区、1 到 32 个据点，箱池最多 64 个")
		return issues
	}
	regions, _ := object["regions"].(map[string]any)
	presets, _ := object["entityPresets"].(map[string]any)
	region := func(id, kind, path string) map[string]any {
		r, _ := regions[id].(map[string]any)
		if id == "" || id == "template_bounds" || r["type"] != kind || r["unplaced"] == true || r["min"] == nil || r["max"] == nil {
			fail(path, "请绑定独立且已放置的区域或定位点")
			return nil
		}
		return r
	}
	areas := map[string]bool{}
	area := func(id, path string) map[string]any {
		if areas[id] {
			fail(path, "撤离区和据点区域不能重复使用")
		}
		areas[id] = true
		return region(id, "VOLUME", path)
	}
	for _, ref := range zone.ExtractionRefs {
		area(ref, "/extractionRefs")
	}
	if len(zone.PatrolRoutes) > 128 || len(zone.RoadPatrols) > 32 {
		fail("", "最多配置 128 条巡逻路线和 32 支道路巡逻队")
		return issues
	}
	validName := func(s string) bool { return strings.TrimSpace(s) != "" && utf8.RuneCountInString(s) <= 48 }
	routes := map[string][]string{}
	for i, r := range zone.PatrolRoutes {
		path := fmt.Sprintf("/patrolRoutes/%d", i)
		_, duplicate := routes[r.ID]
		if !zoneID.MatchString(r.ID) || duplicate || !validName(r.Name) {
			fail(path, "巡逻路线编号、名称无效或编号重复")
		}
		routes[r.ID] = r.PointRefs
		if r.WaitSeconds < 0 || r.WaitSeconds > 60 || len(r.PointRefs) > 64 || len(r.PointRefs) < 2 || r.Loop && len(r.PointRefs) < 3 {
			fail(path, "往返至少 2 点，环线至少 3 点，最多 64 点，每点停留 0 到 60 秒")
			continue
		}
		seen := map[[3]int64]bool{}
		for _, ref := range r.PointRefs {
			if p := region(ref, "POINT", path+"/pointRefs"); p != nil {
				key, ok := zonePoint(p)
				if !ok || seen[key] {
					fail(path, "巡逻路径点坐标无效或重复")
				}
				seen[key] = true
			}
		}
	}
	entities, chests := 0, 0
	spawns := func(group []zoneSpawn, base string, sector map[string]any, road bool) {
		seen := map[[3]int64]bool{}
		for n, s := range group {
			path := fmt.Sprintf("%s/%d", base, n)
			if s.Count < 1 || s.Count > 32 || presets[s.EntityRef] == nil {
				fail(path, "敌人预设不存在或每组数量超出 1 到 32")
				continue
			}
			start := region(s.RegionRef, "POINT", path)
			if road && s.RouteRef == "" {
				fail(path, "道路巡逻必须选择路径")
			}
			if s.Sentry || s.RouteRef != "" {
				preset, _ := presets[s.EntityRef].(map[string]any)
				kind, _ := preset["entityType"].(string)
				if !strings.HasPrefix(kind, "deuterium_mmo_vfx:cha_") && !strings.HasPrefix(kind, "deuterium_mmo_vfx:cyborg_") {
					fail(path, "巡逻和固定哨需要机械族实体")
				}
				key, ok := zonePoint(start)
				if !ok || seen[key] || s.Count != 1 || !zoneContains(sector, start) {
					fail(path, "每个巡逻或固定哨位置仅限一台机器人，且必须位于所属防区内")
				}
				seen[key] = true
				if s.Sentry && (s.RouteRef != "" || strings.HasSuffix(base, "/reinforcements")) {
					fail(path, "固定哨不能绑定路线或作为增援")
				}
			}
			if s.RouteRef != "" {
				refs, found := routes[s.RouteRef]
				if !found {
					fail(path+"/routeRef", "找不到巡逻路线")
				}
				if len(refs) <= 64 {
					for _, id := range refs {
						point, _ := regions[id].(map[string]any)
						if !zoneContains(sector, point) {
							fail(path+"/routeRef", "巡逻路径点必须在本防区内")
							break
						}
					}
				}
			}
			entities += s.Count
		}
	}
	rewards := func(list []map[string]any, path string) {
		if len(list) > 54 {
			fail(path, "最多配置 54 条奖励")
		}
		for _, entry := range list {
			if entry == nil || entry["mode"] != "POOL" && (entry["itemId"] == nil || entry["itemId"] == "") {
				fail(path, "缺少有效的奖励物品")
				break
			}
		}
	}
	roads := map[string]bool{}
	for i, team := range zone.RoadPatrols {
		path := fmt.Sprintf("/roadPatrols/%d", i)
		if !zoneID.MatchString(team.ID) || roads[team.ID] || !validName(team.Name) || len(team.Members) == 0 {
			fail(path, "巡逻队编号、名称或成员无效")
		}
		roads[team.ID] = true
		spawns(team.Members, path+"/members", area(team.RegionRef, path+"/regionRef"), true)
	}
	posts := map[string]bool{}
	for i, post := range zone.Outposts {
		path := fmt.Sprintf("/outposts/%d", i)
		if !zoneID.MatchString(post.ID) || posts[post.ID] || roads[post.ID] || !validName(post.Name) {
			fail(path, "据点编号或名称无效，或据点编号重复")
		}
		posts[post.ID] = true
		volume := area(post.RegionRef, path+"/regionRef")
		if post.ObjectiveRef != "" {
			point := region(post.ObjectiveRef, "POINT", path+"/objectiveRef")
			if point != nil && volume != nil && !zoneContains(volume, point) {
				fail(path, "占领点必须位于据点内")
			}
		} else if len(post.Guards) == 0 {
			fail(path, "据点至少需要守军或占领点")
		}
		if post.ReinforcementChance < 0 || post.ReinforcementChance > 100 || post.ReinforcementDelaySeconds < 0 || post.ReinforcementDelaySeconds > 300 || post.ReinforcementChance > 0 && len(post.Reinforcements) == 0 {
			fail(path, "增援概率、预告时长或增援组无效")
		}
		spawns(post.Guards, path+"/guards", volume, false)
		spawns(post.Reinforcements, path+"/reinforcements", volume, false)
		rewards(post.SecuredRewards, path+"/securedRewards")
		rewards(post.BonusRewards, path+"/bonusRewards")
	}
	ids, assigned := map[string]bool{}, map[string]bool{}
	positions := map[[3]int64]bool{}
	for i, box := range zone.Boxes {
		path := fmt.Sprintf("/boxes/%d", i)
		if !zoneID.MatchString(box.ID) || ids[box.ID] {
			fail(path, "箱池编号无效或重复")
		}
		ids[box.ID] = true
		switch box.Kind {
		case "OUTPOST":
			if !posts[box.OutpostID] || assigned[box.OutpostID] || box.DrawCount != 1 {
				fail(path, "据点箱归属无效、重复或抽取数不为 1")
			}
			assigned[box.OutpostID] = true
		case "EXPLORE", "SUPPLY":
			if box.OutpostID != "" {
				fail(path, "自由箱不能绑定据点")
			}
		default:
			fail(path, "箱池类型无效")
		}
		if (box.Kind == "SUPPLY") != (len(box.Rewards) == 0) {
			fail(path, "补给箱只发临时物资，其他箱必须配置战利品")
		}
		rewards(box.Rewards, path+"/rewards")
		if box.DrawCount < 1 || box.DrawCount > len(box.PointRefs) || len(box.PointRefs) > 128 {
			fail(path, "箱池抽取数或候选位置数无效")
			continue
		}
		chests += box.DrawCount
		for _, ref := range box.PointRefs {
			point := region(ref, "POINT", path+"/pointRefs")
			min, _ := point["min"].(map[string]any)
			key := [3]int64{}
			for i, axis := range []string{"x", "y", "z"} {
				value, ok := int64Field(min, axis)
				if !ok {
					fail(path, "箱子坐标无效")
					break
				}
				key[i] = value
			}
			if positions[key] {
				fail(path, "箱子候选坐标重复")
			}
			positions[key] = true
		}
	}
	for i, post := range zone.Outposts {
		if len(post.BonusRewards) > 0 && (post.ReinforcementChance == 0 || !assigned[post.ID]) {
			fail(fmt.Sprintf("/outposts/%d/bonusRewards", i), "增援追加奖励需要启用增援并关联据点箱")
		}
	}
	if entities > 512 || chests > 128 {
		fail("", "每局最多配置 512 名敌人和 128 个箱子")
	}
	return issues
}

func zonePoint(point map[string]any) ([3]int64, bool) {
	pos, _ := point["min"].(map[string]any)
	var result [3]int64
	for i, axis := range []string{"x", "y", "z"} {
		coord, ok := int64Field(pos, axis)
		if !ok {
			return result, false
		}
		result[i] = coord
	}
	return result, true
}

func zoneContains(volume, point map[string]any) bool {
	min, _ := volume["min"].(map[string]any)
	max, _ := volume["max"].(map[string]any)
	pos, _ := point["min"].(map[string]any)
	for _, axis := range []string{"x", "y", "z"} {
		left, a := int64Field(min, axis)
		right, b := int64Field(max, axis)
		value, c := int64Field(pos, axis)
		if !a || !b || !c || value < left || value > right {
			return false
		}
	}
	return true
}
