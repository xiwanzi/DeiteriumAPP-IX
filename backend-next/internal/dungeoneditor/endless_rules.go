package dungeoneditor

import (
	"encoding/json"
	"math"
	"regexp"
	"sort"
	"strings"
)

const endlessMaxLayer = 1_000_000_000

var endlessIDPattern = regexp.MustCompile("^[a-z0-9][a-z0-9_]{0,63}$")

// validateEndless mirrors EndlessPublicationRules from Deuterium-Cluster-Middleware
// so ENDLESS dungeons receive full server-side validation before review/publish.
func validateEndless(object map[string]any) []Issue {
	var issues []Issue
	fail := func(path, msg string) {
		issues = append(issues, Issue{Severity: "ERROR", Code: "ENDLESS_INVALID", Path: path, Message: msg})
	}
	d, ok := object["endless"].(map[string]any)
	if !ok || intField(d, "schemaVersion") != 1 {
		fail("endless", "无尽配置缺失或版本无效")
		return issues
	}
	startLayer, ok := intRange(d, "startLayer", 1, endlessMaxLayer)
	if !ok {
		fail("endless.startLayer", "startLayer整数范围无效")
	}
	if _, ok := intRange(d, "prepareSeconds", 0, 3600); !ok {
		fail("endless.prepareSeconds", "prepareSeconds整数范围无效")
	}
	if !boolField(d, "autoAdvance") {
		fail("endless.autoAdvance", "autoAdvance须为布尔值")
	}
	if _, ok := numRange(d, "healBetweenLayers", 0, 1); !ok {
		fail("endless.healBetweenLayers", "healBetweenLayers数值范围无效")
	}
	growth, _ := d["growth"].(map[string]any)
	countCap := 1.0
	for _, key := range []string{"level", "health", "shield", "armor", "defense", "damage", "count"} {
		curve, _ := growth[key].(map[string]any)
		mode, _ := curve["mode"].(string)
		if mode != "LINEAR" && mode != "COMPOUND" {
			fail("endless.growth."+key, "成长方式无效："+key)
		}
		minBase, maxBase := 0.01, 100_000_000.0
		maxCap := 100_000_000.0
		if key == "level" {
			minBase, maxBase, maxCap = 1, 1000, 1000
		} else if key == "count" {
			maxCap = 64
		}
		base, ok := numRange(curve, "base", minBase, maxBase)
		if !ok {
			fail("endless.growth."+key+".base", "base数值范围无效")
		}
		if _, ok := numRange(curve, "step", 0, 1_000_000); !ok {
			fail("endless.growth."+key+".step", "step数值范围无效")
		}
		if _, ok := intRange(curve, "every", 1, 10000); !ok {
			fail("endless.growth."+key+".every", "every整数范围无效")
		}
		capVal, ok := numRange(curve, "cap", base, maxCap)
		if !ok {
			fail("endless.growth."+key+".cap", "cap数值范围无效")
		}
		if key == "count" && ok {
			countCap = capVal
		}
	}

	regions, _ := object["regions"].(map[string]any)
	presets, _ := object["entityPresets"].(map[string]any)

	rooms, ok := sliceRange(d, "rooms", 1, 128)
	if !ok {
		fail("endless.rooms", "rooms数量无效")
	} else {
		if !uniqueEndlessIDs(rooms) {
			fail("endless.rooms", "房间层段ID无效或重复")
		}
		sorted := make([]map[string]any, 0, len(rooms))
		for _, item := range rooms {
			if m, ok := item.(map[string]any); ok {
				sorted = append(sorted, m)
			}
		}
		sort.Slice(sorted, func(i, j int) bool {
			return intField(sorted[i], "from") < intField(sorted[j], "from")
		})
		expected := int64(startLayer)
		for _, room := range sorted {
			if !validEndlessName(room) {
				fail("endless.rooms", "名称须为1～80字")
			}
			from, okFrom := intRange(room, "from", 1, endlessMaxLayer)
			to, okTo := intRange(room, "to", 0, endlessMaxLayer)
			if !okFrom || !okTo {
				fail("endless.rooms", "房间层段整数范围无效")
			} else {
				if int64(from) != expected {
					fail("endless.rooms", "房间层段必须连续且不重叠")
				}
				if to != 0 && int64(to) < expected {
					fail("endless.rooms", "层段终止层早于起始层")
				}
				if to == 0 {
					expected = int64(endlessMaxLayer) + 1
				} else {
					expected = int64(to) + 1
				}
			}
			arenaRef, _ := room["arenaRef"].(string)
			pointRef, _ := room["pointRef"].(string)
			arena, _ := regions[arenaRef].(map[string]any)
			point, _ := regions[pointRef].(map[string]any)
			if arena == nil || arena["unplaced"] == true || (arena["type"] != "VOLUME" && arena["type"] != "PLANE") {
				fail("endless.rooms", "竞技场区域缺失或未放置")
			}
			if point == nil || point["unplaced"] == true || point["type"] != "POINT" {
				fail("endless.rooms", "房间入口点缺失或未放置")
			}
		}
		if len(sorted) > 0 && intField(sorted[len(sorted)-1], "to") != 0 {
			fail("endless.rooms", "最后一个房间层段必须持续生效")
		}
	}

	rules, ok := sliceRange(d, "rules", 1, 128)
	if !ok {
		fail("endless.rules", "rules数量无效")
	} else {
		if !uniqueEndlessIDs(rules) {
			fail("endless.rules", "层规则ID无效或重复")
		}
		ruleMaps := make([]map[string]any, 0, len(rules))
		fallback := false
		for _, item := range rules {
			rule, _ := item.(map[string]any)
			if rule == nil {
				continue
			}
			ruleMaps = append(ruleMaps, rule)
			if !validEndlessName(rule) {
				fail("endless.rules", "名称须为1～80字")
			}
			kind, _ := rule["kind"].(string)
			if kind != "COMBAT" && kind != "ELITE" && kind != "BOSS" {
				fail("endless.rules", "层规则类型无效")
			}
			from, okF := intRange(rule, "from", 1, endlessMaxLayer)
			to, okT := intRange(rule, "to", 0, endlessMaxLayer)
			every, okE := intRange(rule, "every", 1, 10000)
			if !okF || !okT || !okE {
				fail("endless.rules", "层规则整数范围无效")
			}
			if _, okP := intRange(rule, "priority", -10000, 10000); !okP {
				fail("endless.rules", "priority整数范围无效")
			}
			if to != 0 && to < from {
				fail("endless.rules", "规则终止层早于起始层")
			}
			if from <= startLayer && to == 0 && every == 1 {
				fallback = true
			}
			rounds, okRounds := sliceRange(rule, "rounds", 1, 32)
			if !okRounds {
				fail("endless.rules", "rounds数量无效")
				continue
			}
			if !uniqueEndlessIDs(rounds) {
				fail("endless.rules", "轮次ID无效或重复")
			}
			layerMax := 0
			for _, rItem := range rounds {
				round, _ := rItem.(map[string]any)
				if _, ok := intRange(round, "delayTicks", 0, 72000); !ok {
					fail("endless.rules", "delayTicks整数范围无效")
				}
				waves, okWaves := sliceRange(round, "waves", 1, 32)
				if !okWaves {
					fail("endless.rules", "waves数量无效")
					continue
				}
				if !uniqueEndlessIDs(waves) {
					fail("endless.rules", "波次ID无效或重复")
				}
				for _, wItem := range waves {
					wave, _ := wItem.(map[string]any)
					if _, ok := intRange(wave, "delayTicks", 0, 72000); !ok {
						fail("endless.rules", "delayTicks整数范围无效")
					}
					spawns, okSpawns := sliceRange(wave, "spawns", 1, 64)
					if !okSpawns {
						fail("endless.rules", "spawns数量无效")
						continue
					}
					waveMax := 0
					for _, sItem := range spawns {
						spawn, _ := sItem.(map[string]any)
						cnt, okCnt := intRange(spawn, "count", 1, 64)
						if !okCnt {
							fail("endless.rules", "count整数范围无效")
						}
						presetRef, _ := spawn["presetRef"].(string)
						if _, ok := presets[presetRef].(map[string]any); !ok {
							fail("endless.rules", "刷怪预设不存在")
						}
						regionRef, _ := spawn["regionRef"].(string)
						if regionRef != "" {
							reg, _ := regions[regionRef].(map[string]any)
							if reg == nil || reg["unplaced"] == true {
								fail("endless.rules", "刷怪区域不存在或未放置")
							}
						}
						scaled := int(math.Ceil(float64(cnt) * countCap))
						if scaled > 64 {
							scaled = 64
						}
						waveMax += scaled
					}
					if waveMax > 256 {
						fail("endless.rules", "数量成长上限时每波最多256个实体")
					}
					layerMax += waveMax
				}
			}
			if layerMax > 4096 {
				fail("endless.rules", "数量成长上限时每层最多4096个实体")
			}
		}
		if !fallback {
			fail("endless.rules", "需要从起始层持续生效的每层基础规则")
		}
		for a := 0; a < len(ruleMaps); a++ {
			for b := a + 1; b < len(ruleMaps); b++ {
				if intField(ruleMaps[a], "priority") == intField(ruleMaps[b], "priority") &&
					endlessRulesIntersect(ruleMaps[a], ruleMaps[b], startLayer) {
					fail("endless.rules", "相同优先级的层规则重叠")
				}
			}
		}
	}

	milestones, ok := sliceRange(d, "milestones", 0, 128)
	if !ok {
		fail("endless.milestones", "milestones数量无效")
	} else {
		if !uniqueEndlessIDs(milestones) {
			fail("endless.milestones", "阶段奖励ID无效或重复")
		}
		for _, mItem := range milestones {
			m, _ := mItem.(map[string]any)
			if !validEndlessName(m) {
				fail("endless.milestones", "名称须为1～80字")
			}
			if _, ok := intRange(m, "every", 1, endlessMaxLayer); !ok {
				fail("endless.milestones", "every整数范围无效")
			}
			if !boolField(m, "repeat") {
				fail("endless.milestones", "repeat须为布尔值")
			}
			if exp, ok := int64Field(m, "experience"); !ok || exp < 0 || exp > 9_007_199_254_740_991 {
				fail("endless.milestones", "阶段奖励经验无效")
			}
			if _, ok := sliceRange(m, "rewards", 0, 128); !ok {
				fail("endless.milestones", "rewards数量无效")
			}
		}
	}

	exit, _ := d["exit"].(map[string]any)
	if !boolField(exit, "allowRetreat") || !boolField(exit, "keepRewardsOnFailure") {
		fail("endless.exit", "结束与恢复规则无效")
	}
	if _, ok := intRange(exit, "retreatEvery", 1, 10000); !ok {
		fail("endless.exit", "retreatEvery整数范围无效")
	}
	death, _ := exit["death"].(string)
	disconnect, _ := exit["disconnect"].(string)
	if (death != "FAIL" && death != "SETTLE") || (disconnect != "SAVE" && disconnect != "END") {
		fail("endless.exit", "结束与恢复规则无效")
	}
	return issues
}

func endlessRulesIntersect(a, b map[string]any, start int) bool {
	aFrom, bFrom := int64(intField(a, "from")), int64(intField(b, "from"))
	aTo, bTo := int64(intField(a, "to")), int64(intField(b, "to"))
	if aTo == 0 {
		aTo = endlessMaxLayer
	}
	if bTo == 0 {
		bTo = endlessMaxLayer
	}
	lower := max(int64(start), max(aFrom, bFrom))
	upper := min(aTo, bTo)
	step := int64(max(1, intField(a, "every")))
	bEvery := int64(max(1, intField(b, "every")))
	offset := int64(0)
	if lower > aFrom {
		offset = (lower - aFrom + step - 1) / step
	}
	first := aFrom + offset*step
	for n := int64(0); n < bEvery && first <= upper; n, first = n+1, first+step {
		if (first-bFrom)%bEvery == 0 {
			return true
		}
	}
	return false
}

func int64Field(m map[string]any, key string) (int64, bool) {
	if m == nil {
		return 0, false
	}
	switch v := m[key].(type) {
	case json.Number:
		i, err := v.Int64()
		return i, err == nil
	case float64:
		if math.Trunc(v) != v || math.IsNaN(v) || math.IsInf(v, 0) {
			return 0, false
		}
		return int64(v), true
	case int:
		return int64(v), true
	case int64:
		return v, true
	default:
		return 0, false
	}
}

func intField(m map[string]any, key string) int {
	v, _ := int64Field(m, key)
	return int(v)
}

func intRange(m map[string]any, key string, lo, hi int) (int, bool) {
	v, ok := int64Field(m, key)
	if !ok || v < int64(lo) || v > int64(hi) {
		return 0, false
	}
	return int(v), true
}

func numRange(m map[string]any, key string, lo, hi float64) (float64, bool) {
	if m == nil {
		return 0, false
	}
	var f float64
	switch v := m[key].(type) {
	case json.Number:
		parsed, err := v.Float64()
		if err != nil {
			return 0, false
		}
		f = parsed
	case float64:
		f = v
	case int:
		f = float64(v)
	default:
		return 0, false
	}
	if math.IsNaN(f) || math.IsInf(f, 0) || f < lo || f > hi {
		return 0, false
	}
	return f, true
}

func boolField(m map[string]any, key string) bool {
	if m == nil {
		return false
	}
	_, ok := m[key].(bool)
	return ok
}

func sliceRange(m map[string]any, key string, lo, hi int) ([]any, bool) {
	if m == nil {
		return nil, false
	}
	arr, ok := m[key].([]any)
	if !ok || len(arr) < lo || len(arr) > hi {
		return nil, false
	}
	return arr, true
}

func uniqueEndlessIDs(arr []any) bool {
	seen := make(map[string]struct{}, len(arr))
	for _, item := range arr {
		m, _ := item.(map[string]any)
		id, _ := m["id"].(string)
		if !endlessIDPattern.MatchString(id) {
			return false
		}
		if _, dup := seen[id]; dup {
			return false
		}
		seen[id] = struct{}{}
	}
	return true
}

func validEndlessName(m map[string]any) bool {
	if m == nil {
		return false
	}
	name, ok := m["name"].(string)
	if !ok {
		return false
	}
	name = strings.TrimSpace(name)
	return name != "" && len([]rune(name)) <= 80
}
