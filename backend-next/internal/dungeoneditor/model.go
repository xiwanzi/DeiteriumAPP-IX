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
	if draft.Mode != "STAGE_ROUTES" && draft.Mode != "ENDLESS" {
		return false
	}
	return (object["orchestrationMode"] == nil || object["orchestrationMode"] == draft.Mode) &&
		(object["provider"] == nil || object["provider"] == draft.Provider)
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
	return issues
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
