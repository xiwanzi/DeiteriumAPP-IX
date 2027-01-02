package dungeoneditor

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
)

var (
	ErrNotFound    = errors.New("副本或版本不存在")
	ErrConflict    = errors.New("草稿或场景版本已变化")
	ErrReview      = errors.New("请重新预检后发布")
	ErrInvalid     = errors.New("副本数据无效")
	ErrUnavailable = errors.New("PVE 权威节点不可用")
	templateID     = regexp.MustCompile("^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$")
	providerID     = regexp.MustCompile("^[A-Za-z0-9_.:-]{1,64}$")
	combatPartID   = regexp.MustCompile("^[a-z][a-z0-9_]{0,47}$")
	validDamageTypes = map[string]bool{
		"BALLISTIC": true, "EXPLOSIVE": true, "LASER": true, "STREAM": true, "MELEE": true, "DOT": true,
	}
)

type Summary struct {
	ID                string `json:"id"`
	DisplayName       string `json:"displayName"`
	Provider          string `json:"provider"`
	Mode              string `json:"orchestrationMode"`
	DraftRevision     int64  `json:"draftRevision"`
	PublishedRevision int64  `json:"publishedRevision"`
	Size              int    `json:"sizeBytes"`
	Updated           int64  `json:"updatedAtEpochMillis"`
	Source            string `json:"sourceNode"`
	SceneSHA          string `json:"sceneSha256,omitempty"`
}

type Draft struct {
	Summary
	Content json.RawMessage `json:"content"`
}

type Seed struct {
	Scene       SceneVersion    `json:"sceneVersion"`
	ID          string          `json:"id"`
	DisplayName string          `json:"displayName"`
	Provider    string          `json:"provider"`
	Mode        string          `json:"orchestrationMode"`
	Content     json.RawMessage `json:"content"`
}

type SaveDraft struct {
	ExpectedRevision *int64          `json:"expectedRevision"`
	DisplayName      string          `json:"displayName"`
	Content          json.RawMessage `json:"content"`
	Note             string          `json:"note"`
}

type ReviewRequest struct {
	ExpectedRevision *int64          `json:"expectedRevision"`
	Content          json.RawMessage `json:"content"`
}

type Issue struct {
	Severity string `json:"severity"`
	Code     string `json:"code"`
	Path     string `json:"path"`
	Message  string `json:"message"`
}

type ReviewResult struct {
	Issues []Issue `json:"issues"`
}

type Review struct {
	ID            string                  `json:"id"`
	DraftRevision int64                   `json:"draftRevision"`
	ContentSHA    string                  `json:"contentSha256"`
	SceneSHA      string                  `json:"sceneSha256"`
	Targets       []string                `json:"targets"`
	Results       map[string]ReviewResult `json:"results"`
}

type SceneVersion struct {
	Revision int64  `json:"sceneRevision"`
	SHA      string `json:"sha256"`
}

type PublishRequest struct {
	ExpectedRevision *int64 `json:"expectedDraftRevision"`
	ReviewID         string `json:"reviewId"`
	Note             string `json:"note"`
}

type RevisionInfo struct {
	DungeonID string `json:"dungeonId"`
	Revision  int64  `json:"revision"`
	Created   int64  `json:"createdAtEpochMillis"`
	SHA       string `json:"sha256"`
	Size      int    `json:"sizeBytes"`
	Actor     string `json:"publishedBy"`
	Note      string `json:"note"`
}

type Revision struct {
	RevisionInfo
	Content json.RawMessage `json:"content"`
}

type Publication struct {
	ID            string            `json:"publicationId"`
	DungeonID     string            `json:"dungeonId"`
	DisplayName   string            `json:"displayName"`
	Revision      int64             `json:"revision"`
	DraftRevision int64             `json:"draftRevision"`
	Scene         SceneVersion      `json:"scene"`
	ContentSHA    string            `json:"contentSha256"`
	Content       json.RawMessage   `json:"content"`
	Images        map[string][]byte `json:"images,omitempty"`
}

type Receipt struct {
	State        string  `json:"state"`
	GameRevision int64   `json:"gameRevision"`
	Message      string  `json:"message"`
	Issues       []Issue `json:"issues"`
}

type Application struct {
	Receipt
	DungeonID  string `json:"dungeonId"`
	Revision   int64  `json:"revision"`
	NodeID     string `json:"nodeId"`
	Updated    int64  `json:"updatedAtEpochMillis"`
	Attempts   int    `json:"attempts,omitempty"`
	RetryAfter int64  `json:"retryAfterEpochMillis,omitempty"`
}

func ValidID(id string) bool { return templateID.MatchString(id) }

func Digest(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func normalize(content json.RawMessage) (json.RawMessage, map[string]any, error) {
	if !json.Valid(content) {
		return nil, nil, fmt.Errorf("%w：content 必须是有效 JSON 对象", ErrInvalid)
	}
	decoder := json.NewDecoder(bytes.NewReader(content))
	decoder.UseNumber()
	var object map[string]any
	if err := decoder.Decode(&object); err != nil || object == nil {
		return nil, nil, fmt.Errorf("%w：content 必须是 JSON 对象", ErrInvalid)
	}
	normalizeStageScene(object)
	canonical, err := json.Marshal(object)
	return canonical, object, err
}

func displayName(value string) (string, error) {
	value = strings.TrimSpace(value)
	if value == "" || len([]rune(value)) > 120 {
		return "", fmt.Errorf("%w：名称长度需在 1 到 120 字之间", ErrInvalid)
	}
	return value, nil
}

func trimNote(note string) string {
	note = strings.TrimSpace(note)
	runes := []rune(note)
	if len(runes) > 500 {
		return string(runes[:500])
	}
	return note
}

func matchesDefinition(draft Draft, object map[string]any) bool {
	if object["provider"] != nil && object["provider"] != draft.Provider {
		return false
	}
	switch draft.Mode {
	case "STAGE_ROUTES":
		return (object["orchestrationMode"] == nil || object["orchestrationMode"] == draft.Mode) && object["openZone"] == nil
	case "WAVE_ARENA":
		policy, _ := object["runPolicy"].(map[string]any)
		return object["orchestrationMode"] == draft.Mode && object["openZone"] == nil && intField(policy, "maxPlayers") == 1
	case "OPEN_ZONE":
		_, zone := object["openZone"].(map[string]any)
		policy, _ := object["runPolicy"].(map[string]any)
		return zone && object["orchestrationMode"] == draft.Mode && intField(policy, "maxPlayers") == 1
	default:
		return false
	}
}

func localIssues(mode string, object map[string]any) []Issue {
	issues := []Issue{}
	regions, _ := object["regions"].(map[string]any)
	bounds, _ := regions["template_bounds"].(map[string]any)
	_, hasMin := bounds["min"].(map[string]any)
	_, hasMax := bounds["max"].(map[string]any)
	if bounds["type"] != "VOLUME" || bounds["unplaced"] == true || !hasMin || !hasMax {
		issues = append(issues, Issue{"ERROR", "TEMPLATE_BOUNDS", "regions.template_bounds", "发布需要已放置的体积模板边界"})
	}
	if mode == "ENDLESS" {
		return append(issues, validateEndless(object)...)
	}
	graph, ok := object["taskGraph"].(map[string]any)
	if !ok {
		return append(issues, Issue{"ERROR", "TASK_GRAPH", "taskGraph", "发布需要副本任务图"})
	}
	start, _ := graph["start"].(map[string]any)
	spawn, _ := start["spawnPointRef"].(string)
	point, _ := regions[strings.TrimSpace(spawn)].(map[string]any)
	if strings.TrimSpace(spawn) == "" || point["type"] != "POINT" || point["unplaced"] == true {
		issues = append(issues, Issue{"ERROR", "START_POINT_INVALID", "Tasks/$start/spawnPointRef", "进入副本节点必须绑定已放置的定位点"})
	}
	if mode == "OPEN_ZONE" {
		issues = append(issues, validateOpenZone(object)...)
	}
	if mode == "WAVE_ARENA" {
		issues = append(issues, validateWaves(object, graph)...)
	}
	issues = append(issues, validateD9Fields(object)...)
	return issues
}

func validateD9Fields(object map[string]any) []Issue {
	var issues []Issue
	if pres, ok := object["presentation"].(map[string]any); ok {
		if rawAP, exists := pres["recommendedArmorPenetration"]; exists && rawAP != nil {
			ap, ok := jsonFloat(rawAP)
			if !ok || ap < 0 || ap > 10 || ap != float64(int(ap)) {
				issues = append(issues, Issue{"ERROR", "RECOMMENDED_AP_INVALID", "presentation.recommendedArmorPenetration", "推荐穿甲等级必须是 0 到 10 的整数"})
			}
		}
		if rawTypes, exists := pres["recommendedDamageTypes"]; exists && rawTypes != nil {
			list, ok := rawTypes.([]any)
			if !ok {
				issues = append(issues, Issue{"ERROR", "RECOMMENDED_DAMAGE_TYPE_INVALID", "presentation.recommendedDamageTypes", "推荐伤害类型必须是数组"})
			} else {
				for idx, item := range list {
					s, ok := item.(string)
					if !ok || !validDamageTypes[strings.ToUpper(strings.TrimSpace(s))] {
						issues = append(issues, Issue{"ERROR", "RECOMMENDED_DAMAGE_TYPE_INVALID", fmt.Sprintf("presentation.recommendedDamageTypes[%d]", idx), "未知的推荐伤害类型"})
					}
				}
			}
		}
	}
	presets, _ := object["entityPresets"].(map[string]any)
	for presetID, rawPreset := range presets {
		preset, _ := rawPreset.(map[string]any)
		combat, _ := preset["mmoCombat"].(map[string]any)
		if combat == nil {
			continue
		}
		def, _ := combat["definition"].(map[string]any)
		if def == nil {
			continue
		}
		basePath := "entityPresets." + presetID + ".mmoCombat.definition"
		if rawParts, exists := def["parts"]; exists && rawParts != nil {
			parts, ok := rawParts.(map[string]any)
			if !ok {
				issues = append(issues, Issue{"ERROR", "MMO_PARTS_INVALID", basePath + ".parts", "多部位护甲配置必须是对象"})
			} else {
				if len(parts) > 32 {
					issues = append(issues, Issue{"ERROR", "MMO_PARTS_LIMIT", basePath + ".parts", "单个敌人最多配置 32 个部位"})
				}
				for partID, rawPart := range parts {
					partPath := basePath + ".parts." + partID
					if !combatPartID.MatchString(partID) {
						issues = append(issues, Issue{"ERROR", "MMO_PART_ID_INVALID", partPath, "部位 ID 仅允许小写字母、数字和下划线且需以字母开头"})
					}
					part, ok := rawPart.(map[string]any)
					if !ok {
						issues = append(issues, Issue{"ERROR", "MMO_PART_INVALID", partPath, "部位配置必须是对象"})
						continue
					}
					if surface, ok := part["surface"].(map[string]any); ok {
						if lvl, ok := jsonFloat(surface["armorLevel"]); !ok || lvl < -1 || lvl > 11 || lvl != float64(int(lvl)) {
							issues = append(issues, Issue{"ERROR", "MMO_PART_ARMOR_LEVEL", partPath + ".surface.armorLevel", "部位护甲等级必须是 -1 到 11 的整数"})
						}
						if tr, ok := jsonFloat(surface["transferRate"]); !ok || tr < 0 {
							issues = append(issues, Issue{"ERROR", "MMO_PART_TRANSFER_RATE", partPath + ".surface.transferRate", "部位传导率不能为负数"})
						}
					} else {
						issues = append(issues, Issue{"ERROR", "MMO_PART_SURFACE", partPath + ".surface", "部位必须包含护甲表面配置"})
					}
					if hp, exists := part["partHp"]; exists && hp != nil {
						if v, ok := jsonFloat(hp); !ok || v < 0 {
							issues = append(issues, Issue{"ERROR", "MMO_PART_HP", partPath + ".partHp", "部位耐久不能为负数"})
						}
					}
					if capVal, exists := part["maxTransferDamage"]; exists && capVal != nil {
						if v, ok := jsonFloat(capVal); !ok || v < 0 {
							issues = append(issues, Issue{"ERROR", "MMO_PART_MAX_TRANSFER", partPath + ".maxTransferDamage", "单次传导上限不能为负数"})
						}
					}
				}
			}
		}
		if rawBase, exists := def["baseDamageByType"]; exists && rawBase != nil {
			byType, ok := rawBase.(map[string]any)
			if !ok {
				issues = append(issues, Issue{"ERROR", "MMO_BASE_DAMAGE_INVALID", basePath + ".baseDamageByType", "原生出伤覆写必须是键值映射"})
			} else {
				if len(byType) > 64 {
					issues = append(issues, Issue{"ERROR", "MMO_BASE_DAMAGE_LIMIT", basePath + ".baseDamageByType", "原生出伤覆写最多配置 64 项"})
				}
				for key, rawVal := range byType {
					if strings.TrimSpace(key) == "" {
						issues = append(issues, Issue{"ERROR", "MMO_BASE_DAMAGE_KEY", basePath + ".baseDamageByType", "原生出伤类型键不能为空"})
					}
					if v, ok := jsonFloat(rawVal); !ok || v < 0 {
						issues = append(issues, Issue{"ERROR", "MMO_BASE_DAMAGE_VALUE", basePath + ".baseDamageByType." + key, "原生出伤基础值必须是非负数"})
					}
				}
			}
		}
	}
	return issues
}

func jsonFloat(v any) (float64, bool) {
	switch n := v.(type) {
	case json.Number:
		f, err := n.Float64()
		return f, err == nil
	case float64:
		return n, true
	case int:
		return float64(n), true
	case int64:
		return float64(n), true
	default:
		return 0, false
	}
}

func (r Review) passed() bool {
	if len(r.Targets) != 1 {
		return false
	}
	result, ok := r.Results[r.Targets[0]]
	if !ok {
		return false
	}
	for _, issue := range result.Issues {
		if issue.Severity == "ERROR" {
			return false
		}
	}
	return true
}
