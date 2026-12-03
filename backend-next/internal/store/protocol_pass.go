package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"sort"
	"strings"
	"time"
)

var (
	passSeasonIDRe   = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,47}$`)
	passValidTracks  = map[string]bool{"free": true, "ration": true, "custom": true}
	passValidGroups  = map[string]bool{"week": true, "now": true, "act": true, "start": true}
	passValidKinds   = map[string]bool{"ITEM_TEMPLATE": true, "CURRENCY": true, "VIRTUAL_ASSET": true, "PLAYER_XP": true, "PERMISSION": true}
	ErrPassInvalid   = errors.New("invalid protocol pass configuration")
	ErrPassConflict  = errors.New("protocol pass schedule conflict")
	ErrPassNotFound  = errors.New("protocol pass resource not found")
)

const (
	DefaultPassMaxLevel           = 60
	DefaultPassXPPerLevel         = 1000
	DefaultPassLoopXPStep         = 1000
	DefaultPassDailyKillXPCap     = 1000
	DefaultPassKillXPPerMob       = 100
	DefaultPassRationPriceCents   = 2000000 // 20,000 信用点
	DefaultPassCustomPriceCents   = 6000000 // 60,000 信用点
	DefaultPassCustomBonusXP      = 12500
	DefaultPassTrackBonusPercent  = 3
)

type PassOffer struct {
	Title          string `json:"title"`
	PriceCents     int64  `json:"priceCents"`
	BonusXP        int    `json:"bonusXp"`
	XPBonusPercent int    `json:"xpBonusPercent"`
}

type PassOffers struct {
	Ration PassOffer `json:"ration"`
	Custom PassOffer `json:"custom"`
}

type PassTaskDef struct {
	ID              string `json:"id"`
	Group           string `json:"group"`
	Title           string `json:"title"`
	Metric          string `json:"metric"`
	Goal            int    `json:"goal"`
	XP              int    `json:"xp"`
	Route           string `json:"route"`
	PermanentWeekly bool   `json:"permanentWeekly"`
}

type PassRewardDef struct {
	Level                     int    `json:"level"`
	Track                     string `json:"track"`
	Kind                      string `json:"kind"`
	Icon                      string `json:"icon"`
	ItemID                    string `json:"itemId"`
	ItemRef                   string `json:"itemRef,omitempty"`
	TemplateSnbt              string `json:"templateSnbt"`
	Currency                  string `json:"currency"`
	AmountCents               int64  `json:"amountCents"`
	AssetKey                  string `json:"assetKey"`
	PermissionNode            string `json:"permissionNode"`
	PermissionDurationSeconds int64  `json:"permissionDurationSeconds"`
	PlayerXP                  int    `json:"playerXp"`
	DeliveryMode              string `json:"deliveryMode"`
	Name                      string `json:"name"`
	Count                     int    `json:"count"`
	Rarity                    int    `json:"rarity"`
	Tooltip                   string `json:"tooltip"`
}

type PassSeason struct {
	SeasonID       string                   `json:"seasonId"`
	Title          string                   `json:"title"`
	StartsAt       int64                    `json:"startsAt"`
	SalesCutoffAt  int64                    `json:"salesCutoffAt"`
	EndsAt         int64                    `json:"endsAt"`
	MaxLevel       int                      `json:"maxLevel"`
	XPPerLevel     int                      `json:"xpPerLevel"`
	LoopXPStep     int                      `json:"loopXpStep"`
	DailyKillXPCap int                      `json:"dailyKillXpCap"`
	KillXPPerMob   int                      `json:"killXpPerMob"`
	Offers         PassOffers               `json:"offers"`
	Tasks          []PassTaskDef            `json:"tasks"`
	Rewards        []PassRewardDef          `json:"rewards"`
	LoopRewards    map[string]PassRewardDef `json:"loopRewards"`
}

type PassSeasonRow struct {
	SeasonID          string              `json:"seasonId"`
	Title             string              `json:"title"`
	Status            string              `json:"status"`
	StartsAt          int64               `json:"startsAt"`
	SalesCutoffAt     int64               `json:"salesCutoffAt"`
	EndsAt            int64               `json:"endsAt"`
	MaxLevel          int                 `json:"maxLevel"`
	PreviewEnabled    bool                `json:"previewEnabled"`
	PublishedRevision int64               `json:"publishedRevision"`
	UpdatedBy         string              `json:"updatedBy"`
	UpdatedAt         time.Time           `json:"updatedAt"`
	CreatedAt         time.Time           `json:"createdAt"`
	Draft             PassSeason          `json:"draft"`
	Summary           PassEconomySummary  `json:"summary"`
}

type PassTrackSummary struct {
	SlotCount       int   `json:"slotCount"`
	FiveStarCount   int   `json:"fiveStarCount"`
	SixStarCount    int   `json:"sixStarCount"`
	TotalItemUnits  int64 `json:"totalItemUnits"`
	TotalCreditCents int64 `json:"totalCreditCents"`
	TotalPlayerXP   int64 `json:"totalPlayerXp"`
	VirtualGrants   int   `json:"virtualGrants"`
	PermissionCount int   `json:"permissionCount"`
}

type PassEconomySummary struct {
	Tracks     map[string]PassTrackSummary `json:"tracks"`
	LoopTracks int                         `json:"loopTracks"`
	TaskCount  int                         `json:"taskCount"`
}

type PassBundle struct {
	Revision        int64        `json:"revision"`
	Checksum        string       `json:"checksum"`
	PreviewChecksum string       `json:"previewChecksum"`
	LiveSeasons     []PassSeason `json:"liveSeasons"`
	PreviewSeason   *PassSeason  `json:"previewSeason,omitempty"`
}

type PassRevisionHead struct {
	Revision        int64  `json:"revision"`
	Checksum        string `json:"checksum"`
	PreviewChecksum string `json:"previewChecksum"`
}

type PassRevisionRow struct {
	Revision    int64     `json:"revision"`
	Checksum    string    `json:"checksum"`
	PublishedBy string    `json:"publishedBy"`
	Changelog   string    `json:"changelog"`
	PublishedAt time.Time `json:"publishedAt"`
	SeasonCount int       `json:"seasonCount"`
}

type PassVirtualAsset struct {
	AssetKey       string `json:"assetKey"`
	Kind           string `json:"kind"`
	DisplayName    string `json:"displayName"`
	DefaultIcon    string `json:"defaultIcon"`
	DefaultRarity  int    `json:"defaultRarity"`
	ItemID         string `json:"itemId"`
	Currency       string `json:"currency"`
	UnitCents      int64  `json:"unitCents"`
	PermissionNode string `json:"permissionNode"`
	Tooltip        string `json:"tooltip"`
	Enabled        bool   `json:"enabled"`
}

type PassBagSlot struct {
	Slot          string `json:"slot"`
	Name          string `json:"name"`
	ItemID        string `json:"itemId"`
	GunID         string `json:"gunId"`
	Amount        int    `json:"amount"`
	DefaultRarity int    `json:"defaultRarity"`
	MmoItem       bool   `json:"mmoItem"`
	Savable       bool   `json:"savable"`
	Reason        string `json:"reason"`
	TemplateSnbt  string `json:"templateSnbt"`
}

type PassBagSnapshot struct {
	OperatorUUID string        `json:"operatorUuid"`
	OperatorName string        `json:"operatorName"`
	NodeID       string        `json:"nodeId"`
	Slots        []PassBagSlot `json:"slots"`
	ExpiresAt    time.Time     `json:"expiresAt"`
	UpdatedAt    time.Time     `json:"updatedAt"`
}

type PassMetricEvent struct {
	EventID    string `json:"eventId"`
	PlayerUUID string `json:"playerUuid"`
	Metric     string `json:"metric"`
	Delta      int    `json:"delta"`
	SourceNode string `json:"sourceNode"`
	OccurredAt int64  `json:"occurredAt"`
}

func DefaultPassOffers() PassOffers {
	return PassOffers{
		Ration: PassOffer{
			Title:          "源石配给",
			PriceCents:     DefaultPassRationPriceCents,
			BonusXP:        0,
			XPBonusPercent: DefaultPassTrackBonusPercent,
		},
		Custom: PassOffer{
			Title:          "协议定制",
			PriceCents:     DefaultPassCustomPriceCents,
			BonusXP:        DefaultPassCustomBonusXP,
			XPBonusPercent: DefaultPassTrackBonusPercent,
		},
	}
}

func PermanentWeeklyLoginTask() PassTaskDef {
	return PassTaskDef{
		ID:              "w_login",
		Group:           "week",
		Title:           "累计登录5天",
		Metric:          "days",
		Goal:            5,
		XP:              1500,
		Route:           "",
		PermanentWeekly: true,
	}
}

func EnsurePermanentWeeklyLogin(tasks []PassTaskDef) []PassTaskDef {
	for i := range tasks {
		if tasks[i].Group == "week" && tasks[i].Metric == "days" && tasks[i].Goal == 5 {
			tasks[i].PermanentWeekly = true
			return tasks
		}
	}
	return append([]PassTaskDef{PermanentWeeklyLoginTask()}, tasks...)
}

func NormalizeAndValidatePassSeason(in PassSeason, requireSchedule bool) (PassSeason, error) {
	s := in
	s.SeasonID = strings.TrimSpace(strings.ToLower(s.SeasonID))
	s.Title = strings.TrimSpace(s.Title)
	if !passSeasonIDRe.MatchString(s.SeasonID) {
		return s, fmt.Errorf("%w: 赛季 ID 须为小写字母/数字/下划线/连字符 (1~48位)", ErrPassInvalid)
	}
	if s.Title == "" || len([]rune(s.Title)) > 80 {
		return s, fmt.Errorf("%w: 赛季标题不能为空且不超过 80 字", ErrPassInvalid)
	}
	if s.MaxLevel <= 0 {
		s.MaxLevel = DefaultPassMaxLevel
	}
	if s.MaxLevel > 200 {
		return s, fmt.Errorf("%w: 最大等级不能超过 200", ErrPassInvalid)
	}
	if s.XPPerLevel <= 0 {
		s.XPPerLevel = DefaultPassXPPerLevel
	}
	if s.LoopXPStep < 0 || s.LoopXPStep > 100000 {
		return s, fmt.Errorf("%w: 循环经验步长超出范围", ErrPassInvalid)
	}
	if s.DailyKillXPCap <= 0 {
		s.DailyKillXPCap = DefaultPassDailyKillXPCap
	}
	if s.KillXPPerMob <= 0 {
		s.KillXPPerMob = DefaultPassKillXPPerMob
	}

	defOffers := DefaultPassOffers()
	if s.Offers.Ration.Title == "" {
		s.Offers.Ration.Title = defOffers.Ration.Title
	}
	if s.Offers.Ration.PriceCents <= 0 {
		s.Offers.Ration.PriceCents = defOffers.Ration.PriceCents
	}
	if s.Offers.Ration.XPBonusPercent < 0 {
		s.Offers.Ration.XPBonusPercent = defOffers.Ration.XPBonusPercent
	}
	if s.Offers.Custom.Title == "" {
		s.Offers.Custom.Title = defOffers.Custom.Title
	}
	if s.Offers.Custom.PriceCents <= 0 {
		s.Offers.Custom.PriceCents = defOffers.Custom.PriceCents
	}
	if s.Offers.Custom.BonusXP < 0 {
		s.Offers.Custom.BonusXP = defOffers.Custom.BonusXP
	}
	if s.Offers.Custom.XPBonusPercent < 0 {
		s.Offers.Custom.XPBonusPercent = defOffers.Custom.XPBonusPercent
	}

	if requireSchedule {
		if s.StartsAt <= 0 || s.EndsAt <= s.StartsAt {
			return s, fmt.Errorf("%w: 发布前必须配置有效的赛季开始与结束时间", ErrPassInvalid)
		}
		if s.SalesCutoffAt <= 0 || s.SalesCutoffAt > s.EndsAt {
			s.SalesCutoffAt = s.EndsAt
		}
		if s.SalesCutoffAt < s.StartsAt {
			return s, fmt.Errorf("%w: 停售时间不能早于开始时间", ErrPassInvalid)
		}
	} else if s.EndsAt > 0 && s.StartsAt > 0 {
		if s.EndsAt <= s.StartsAt {
			return s, fmt.Errorf("%w: 赛季结束时间必须晚于开始时间", ErrPassInvalid)
		}
		if s.SalesCutoffAt <= 0 || s.SalesCutoffAt > s.EndsAt {
			s.SalesCutoffAt = s.EndsAt
		}
	}

	if s.Tasks == nil {
		s.Tasks = []PassTaskDef{}
	}
	seenTasks := map[string]bool{}
	for i := range s.Tasks {
		t := &s.Tasks[i]
		t.ID = strings.TrimSpace(t.ID)
		t.Title = strings.TrimSpace(t.Title)
		t.Metric = strings.TrimSpace(t.Metric)
		if t.ID == "" || len(t.ID) > 64 || seenTasks[t.ID] {
			return s, fmt.Errorf("%w: 任务 ID 无效或重复 (%s)", ErrPassInvalid, t.ID)
		}
		seenTasks[t.ID] = true
		if !passValidGroups[t.Group] {
			return s, fmt.Errorf("%w: 任务分组无效 (%s)", ErrPassInvalid, t.Group)
		}
		if t.Title == "" || t.Metric == "" || t.Goal <= 0 || t.XP < 0 {
			return s, fmt.Errorf("%w: 任务参数无效 (%s)", ErrPassInvalid, t.ID)
		}
	}

	if s.Rewards == nil {
		s.Rewards = []PassRewardDef{}
	}
	seenSlots := map[string]bool{}
	for i := range s.Rewards {
		r, err := normalizeReward(s.Rewards[i], false, s.MaxLevel)
		if err != nil {
			return s, err
		}
		slotKey := fmt.Sprintf("%d:%s", r.Level, r.Track)
		if seenSlots[slotKey] {
			return s, fmt.Errorf("%w: 奖励格子重复 (%s)", ErrPassInvalid, slotKey)
		}
		seenSlots[slotKey] = true
		s.Rewards[i] = r
	}
	sort.Slice(s.Rewards, func(i, j int) bool {
		if s.Rewards[i].Level != s.Rewards[j].Level {
			return s.Rewards[i].Level < s.Rewards[j].Level
		}
		return trackOrder(s.Rewards[i].Track) < trackOrder(s.Rewards[j].Track)
	})

	cleanLoops := map[string]PassRewardDef{}
	for track, r := range s.LoopRewards {
		if !passValidTracks[track] {
			return s, fmt.Errorf("%w: 循环奖励轨道无效 (%s)", ErrPassInvalid, track)
		}
		r.Track = track
		r.Level = 0
		norm, err := normalizeReward(r, true, s.MaxLevel)
		if err != nil {
			return s, err
		}
		cleanLoops[track] = norm
	}
	s.LoopRewards = cleanLoops
	return s, nil
}

func normalizeReward(r PassRewardDef, isLoop bool, maxLevel int) (PassRewardDef, error) {
	if !passValidTracks[r.Track] {
		return r, fmt.Errorf("%w: 奖励轨道无效 (%s)", ErrPassInvalid, r.Track)
	}
	if isLoop {
		r.Level = 0
	} else if r.Level < 1 || r.Level > maxLevel {
		return r, fmt.Errorf("%w: 奖励等级超出 1~%d (%d)", ErrPassInvalid, maxLevel, r.Level)
	}
	if r.Kind == "" {
		r.Kind = "ITEM_TEMPLATE"
	}
	if !passValidKinds[r.Kind] {
		return r, fmt.Errorf("%w: 奖励类型无效 (%s)", ErrPassInvalid, r.Kind)
	}
	r.Name = strings.TrimSpace(r.Name)
	if r.Name == "" || len([]rune(r.Name)) > 120 {
		return r, fmt.Errorf("%w: 奖励名称无效 (LV.%d %s)", ErrPassInvalid, r.Level, r.Track)
	}
	if r.Count <= 0 || r.Count > 10000000 {
		return r, fmt.Errorf("%w: 奖励数量超出范围 (%s)", ErrPassInvalid, r.Name)
	}
	if r.Rarity < 1 || r.Rarity > 6 {
		return r, fmt.Errorf("%w: 奖励品质必须在 1~6 星之间 (%s)", ErrPassInvalid, r.Name)
	}
	if strings.EqualFold(r.DeliveryMode, "MAIL") {
		r.DeliveryMode = "MAIL"
	} else {
		r.DeliveryMode = "INVENTORY"
	}
	if r.Currency == "" {
		r.Currency = "CREDIT"
	}
	switch r.Kind {
	case "ITEM_TEMPLATE":
		if strings.TrimSpace(r.ItemID) == "" && strings.TrimSpace(r.TemplateSnbt) == "" && strings.TrimSpace(r.ItemRef) == "" {
			return r, fmt.Errorf("%w: 实体物品奖励缺少 itemId / itemRef / templateSnbt (%s)", ErrPassInvalid, r.Name)
		}
	case "CURRENCY":
		if r.AmountCents <= 0 {
			r.AmountCents = int64(r.Count) * 100
		}
	case "VIRTUAL_ASSET":
		if strings.TrimSpace(r.AssetKey) == "" {
			return r, fmt.Errorf("%w: 虚拟资产奖励缺少 assetKey (%s)", ErrPassInvalid, r.Name)
		}
	case "PLAYER_XP":
		if r.PlayerXP <= 0 {
			r.PlayerXP = r.Count
		}
	case "PERMISSION":
		if strings.TrimSpace(r.PermissionNode) == "" {
			return r, fmt.Errorf("%w: 权限奖励缺少 permissionNode (%s)", ErrPassInvalid, r.Name)
		}
	}
	return r, nil
}

func trackOrder(t string) int {
	switch t {
	case "free":
		return 0
	case "ration":
		return 1
	case "custom":
		return 2
	default:
		return 3
	}
}

func ComputePassEconomySummary(s PassSeason) PassEconomySummary {
	tracks := map[string]PassTrackSummary{
		"free":   {},
		"ration": {},
		"custom": {},
	}
	for _, r := range s.Rewards {
		st := tracks[r.Track]
		st.SlotCount++
		if r.Rarity == 5 {
			st.FiveStarCount++
		} else if r.Rarity == 6 {
			st.SixStarCount++
		}
		switch r.Kind {
		case "ITEM_TEMPLATE":
			st.TotalItemUnits += int64(r.Count)
		case "CURRENCY":
			st.TotalCreditCents += r.AmountCents
		case "PLAYER_XP":
			st.TotalPlayerXP += int64(r.PlayerXP)
		case "VIRTUAL_ASSET":
			st.VirtualGrants += r.Count
		case "PERMISSION":
			st.PermissionCount++
		}
		tracks[r.Track] = st
	}
	return PassEconomySummary{
		Tracks:     tracks,
		LoopTracks: len(s.LoopRewards),
		TaskCount:  len(s.Tasks),
	}
}

func NewDefaultPassSeason(seasonID, title string) PassSeason {
	return PassSeason{
		SeasonID:       seasonID,
		Title:          title,
		MaxLevel:       DefaultPassMaxLevel,
		XPPerLevel:     DefaultPassXPPerLevel,
		LoopXPStep:     DefaultPassLoopXPStep,
		DailyKillXPCap: DefaultPassDailyKillXPCap,
		KillXPPerMob:   DefaultPassKillXPPerMob,
		Offers:         DefaultPassOffers(),
		Tasks:          []PassTaskDef{},
		Rewards:        []PassRewardDef{},
		LoopRewards:    map[string]PassRewardDef{},
	}
}

func (s *Store) ListPassSeasons(ctx context.Context) ([]PassSeasonRow, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT season_id,title,status,starts_at,sales_cutoff_at,ends_at,max_level,
		preview_enabled,published_revision,updated_by,updated_at,created_at,draft_json
		FROM liveops_pass_seasons ORDER BY starts_at DESC, created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]PassSeasonRow, 0)
	for rows.Next() {
		row, err := scanPassSeasonRow(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

func (s *Store) GetPassSeason(ctx context.Context, seasonID string) (PassSeasonRow, error) {
	row := s.DB.QueryRowContext(ctx, `SELECT season_id,title,status,starts_at,sales_cutoff_at,ends_at,max_level,
		preview_enabled,published_revision,updated_by,updated_at,created_at,draft_json
		FROM liveops_pass_seasons WHERE season_id=?`, strings.TrimSpace(seasonID))
	res, err := scanPassSeasonRow(row)
	if errors.Is(err, sql.ErrNoRows) {
		return res, ErrPassNotFound
	}
	return res, err
}

func scanPassSeasonRow(scanner interface{ Scan(...any) error }) (PassSeasonRow, error) {
	var row PassSeasonRow
	var raw string
	if err := scanner.Scan(&row.SeasonID, &row.Title, &row.Status, &row.StartsAt, &row.SalesCutoffAt, &row.EndsAt,
		&row.MaxLevel, &row.PreviewEnabled, &row.PublishedRevision, &row.UpdatedBy, &row.UpdatedAt, &row.CreatedAt, &raw); err != nil {
		return row, err
	}
	if err := json.Unmarshal([]byte(raw), &row.Draft); err != nil {
		return row, err
	}
	row.Summary = ComputePassEconomySummary(row.Draft)
	return row, nil
}

func (s *Store) SavePassSeasonDraft(ctx context.Context, operatorID string, in PassSeason) (PassSeasonRow, error) {
	clean, err := NormalizeAndValidatePassSeason(in, false)
	if err != nil {
		return PassSeasonRow{}, err
	}
	raw, err := json.Marshal(clean)
	if err != nil {
		return PassSeasonRow{}, err
	}
	now := time.Now().UTC()
	_, err = s.DB.ExecContext(ctx, `INSERT INTO liveops_pass_seasons
		(season_id,title,status,starts_at,sales_cutoff_at,ends_at,max_level,xp_per_level,loop_xp_step,
		 daily_kill_xp_cap,kill_xp_per_mob,preview_enabled,draft_json,published_revision,updated_by,updated_at,created_at)
		VALUES (?,?,'DRAFT',?,?,?,?,?,?,?,?,FALSE,?,0,?,?,?)
		ON DUPLICATE KEY UPDATE
		 title=VALUES(title),starts_at=VALUES(starts_at),sales_cutoff_at=VALUES(sales_cutoff_at),ends_at=VALUES(ends_at),
		 max_level=VALUES(max_level),xp_per_level=VALUES(xp_per_level),loop_xp_step=VALUES(loop_xp_step),
		 daily_kill_xp_cap=VALUES(daily_kill_xp_cap),kill_xp_per_mob=VALUES(kill_xp_per_mob),
		 draft_json=VALUES(draft_json),updated_by=VALUES(updated_by),updated_at=VALUES(updated_at)`,
		clean.SeasonID, clean.Title, clean.StartsAt, clean.SalesCutoffAt, clean.EndsAt,
		clean.MaxLevel, clean.XPPerLevel, clean.LoopXPStep, clean.DailyKillXPCap, clean.KillXPPerMob,
		string(raw), operatorID, now, now)
	if err != nil {
		return PassSeasonRow{}, err
	}
	_ = s.recordPassAudit(ctx, operatorID, "save_draft", clean.SeasonID, 0, map[string]any{"title": clean.Title, "rewards": len(clean.Rewards), "tasks": len(clean.Tasks)})
	return s.GetPassSeason(ctx, clean.SeasonID)
}

func (s *Store) ClonePassSeason(ctx context.Context, operatorID, sourceID, newSeasonID, newTitle string) (PassSeasonRow, error) {
	src, err := s.GetPassSeason(ctx, sourceID)
	if err != nil {
		return PassSeasonRow{}, err
	}
	nextID := strings.TrimSpace(strings.ToLower(newSeasonID))
	if nextID == "" {
		nextID = fmt.Sprintf("%s_copy_%s", src.SeasonID, time.Now().UTC().Format("01021504"))
		if len(nextID) > 48 {
			nextID = nextID[:48]
		}
	}
	if !passSeasonIDRe.MatchString(nextID) {
		return PassSeasonRow{}, fmt.Errorf("%w: 新赛季 ID 格式无效", ErrPassInvalid)
	}
	if _, lookupErr := s.GetPassSeason(ctx, nextID); lookupErr == nil {
		return PassSeasonRow{}, fmt.Errorf("%w: 目标赛季 ID 已存在 (%s)", ErrPassConflict, nextID)
	}
	cloned := src.Draft
	cloned.SeasonID = nextID
	if strings.TrimSpace(newTitle) != "" {
		cloned.Title = strings.TrimSpace(newTitle)
	} else {
		cloned.Title = src.Title + " (新季草稿)"
	}
	// Force reset schedule timestamps to prevent accidental overlap or instant activation.
	cloned.StartsAt = 0
	cloned.SalesCutoffAt = 0
	cloned.EndsAt = 0
	cloned.Tasks = EnsurePermanentWeeklyLogin(cloned.Tasks)

	out, err := s.SavePassSeasonDraft(ctx, operatorID, cloned)
	if err != nil {
		return PassSeasonRow{}, err
	}
	_ = s.recordPassAudit(ctx, operatorID, "clone_season", out.SeasonID, 0, map[string]any{"sourceSeasonId": sourceID})
	return out, nil
}

func (s *Store) SetPassSeasonPreview(ctx context.Context, operatorID, seasonID string, enabled bool) (PassSeasonRow, error) {
	row, err := s.GetPassSeason(ctx, seasonID)
	if err != nil {
		return PassSeasonRow{}, err
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return PassSeasonRow{}, err
	}
	defer tx.Rollback()
	if enabled {
		if _, err := tx.ExecContext(ctx, `UPDATE liveops_pass_seasons SET preview_enabled=FALSE WHERE preview_enabled=TRUE`); err != nil {
			return PassSeasonRow{}, err
		}
	}
	if _, err := tx.ExecContext(ctx, `UPDATE liveops_pass_seasons SET preview_enabled=?, updated_by=?, updated_at=UTC_TIMESTAMP(6) WHERE season_id=?`,
		enabled, operatorID, row.SeasonID); err != nil {
		return PassSeasonRow{}, err
	}
	if err := tx.Commit(); err != nil {
		return PassSeasonRow{}, err
	}
	_ = s.recordPassAudit(ctx, operatorID, "toggle_preview", row.SeasonID, 0, map[string]any{"previewEnabled": enabled})
	return s.GetPassSeason(ctx, row.SeasonID)
}

func (s *Store) PublishPassSchedule(ctx context.Context, operatorID string, seasonIDs []string, changelog string) (PassBundle, error) {
	if len(seasonIDs) == 0 {
		return PassBundle{}, fmt.Errorf("%w: 至少选择一个要发布的线上赛季", ErrPassInvalid)
	}
	liveSeasons := make([]PassSeason, 0, len(seasonIDs))
	seen := map[string]bool{}
	for _, id := range seasonIDs {
		id = strings.TrimSpace(id)
		if id == "" || seen[id] {
			continue
		}
		seen[id] = true
		row, err := s.GetPassSeason(ctx, id)
		if err != nil {
			return PassBundle{}, err
		}
		validated, err := NormalizeAndValidatePassSeason(row.Draft, true)
		if err != nil {
			return PassBundle{}, fmt.Errorf("赛季 %s 校验失败: %w", id, err)
		}
		liveSeasons = append(liveSeasons, validated)
	}
	sort.Slice(liveSeasons, func(i, j int) bool { return liveSeasons[i].StartsAt < liveSeasons[j].StartsAt })
	for i := 1; i < len(liveSeasons); i++ {
		if liveSeasons[i-1].EndsAt > liveSeasons[i].StartsAt {
			return PassBundle{}, fmt.Errorf("%w: 赛季 %s 与 %s 时间重叠", ErrPassConflict, liveSeasons[i-1].SeasonID, liveSeasons[i].SeasonID)
		}
	}

	preview, previewChecksum, err := s.currentPreviewSeason(ctx)
	if err != nil {
		return PassBundle{}, err
	}
	bundle := PassBundle{
		LiveSeasons:     liveSeasons,
		PreviewSeason:   preview,
		PreviewChecksum: previewChecksum,
	}
	liveRaw, err := json.Marshal(liveSeasons)
	if err != nil {
		return PassBundle{}, err
	}
	bundle.Checksum = Digest(liveRaw)

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return PassBundle{}, err
	}
	defer tx.Rollback()

	// Insert immutable revision snapshot (live seasons only; previewSeason is resolved dynamically at read time).
	storedDoc, _ := json.Marshal(PassBundle{Checksum: bundle.Checksum, LiveSeasons: liveSeasons})
	res, err := tx.ExecContext(ctx, `INSERT INTO liveops_pass_revisions (bundle_json,checksum,published_by,changelog,published_at)
		VALUES (?,?,?,?,UTC_TIMESTAMP(6))`, string(storedDoc), bundle.Checksum, operatorID, strings.TrimSpace(changelog))
	if err != nil {
		return PassBundle{}, err
	}
	rev, err := res.LastInsertId()
	if err != nil {
		return PassBundle{}, err
	}
	bundle.Revision = rev

	for _, ls := range liveSeasons {
		if _, err := tx.ExecContext(ctx, `UPDATE liveops_pass_seasons SET status='PUBLISHED', published_revision=?, updated_by=?, updated_at=UTC_TIMESTAMP(6) WHERE season_id=?`,
			rev, operatorID, ls.SeasonID); err != nil {
			return PassBundle{}, err
		}
	}
	if err := tx.Commit(); err != nil {
		return PassBundle{}, err
	}
	_ = s.recordPassAudit(ctx, operatorID, "publish", "", rev, map[string]any{"seasonIds": seasonIDs, "changelog": changelog})
	return bundle, nil
}

func (s *Store) RollbackPassRevision(ctx context.Context, operatorID string, targetRevision int64) (PassBundle, error) {
	var raw, checksum string
	err := s.DB.QueryRowContext(ctx, `SELECT bundle_json,checksum FROM liveops_pass_revisions WHERE revision=?`, targetRevision).Scan(&raw, &checksum)
	if errors.Is(err, sql.ErrNoRows) {
		return PassBundle{}, ErrPassNotFound
	}
	if err != nil {
		return PassBundle{}, err
	}
	var old PassBundle
	if err := json.Unmarshal([]byte(raw), &old); err != nil {
		return PassBundle{}, err
	}
	res, err := s.DB.ExecContext(ctx, `INSERT INTO liveops_pass_revisions (bundle_json,checksum,published_by,changelog,published_at)
		VALUES (?,?,?,?,UTC_TIMESTAMP(6))`, raw, checksum, operatorID, fmt.Sprintf("回滚至 Revision #%d", targetRevision))
	if err != nil {
		return PassBundle{}, err
	}
	newRev, _ := res.LastInsertId()
	_ = s.recordPassAudit(ctx, operatorID, "rollback", "", newRev, map[string]any{"targetRevision": targetRevision})
	return s.LatestPassBundle(ctx)
}

func (s *Store) ListPassRevisions(ctx context.Context, limit int) ([]PassRevisionRow, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	rows, err := s.DB.QueryContext(ctx, `SELECT revision,checksum,published_by,changelog,published_at,bundle_json
		FROM liveops_pass_revisions ORDER BY revision DESC LIMIT ?`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]PassRevisionRow, 0)
	for rows.Next() {
		var r PassRevisionRow
		var raw string
		if err := rows.Scan(&r.Revision, &r.Checksum, &r.PublishedBy, &r.Changelog, &r.PublishedAt, &raw); err != nil {
			return nil, err
		}
		var b PassBundle
		if json.Unmarshal([]byte(raw), &b) == nil {
			r.SeasonCount = len(b.LiveSeasons)
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) LatestPassRevisionHead(ctx context.Context) (PassRevisionHead, error) {
	var head PassRevisionHead
	err := s.DB.QueryRowContext(ctx, `SELECT revision,checksum FROM liveops_pass_revisions ORDER BY revision DESC LIMIT 1`).Scan(&head.Revision, &head.Checksum)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return head, err
	}
	_, previewChecksum, err := s.currentPreviewSeason(ctx)
	if err != nil {
		return head, err
	}
	head.PreviewChecksum = previewChecksum
	return head, nil
}

func (s *Store) LatestPassBundle(ctx context.Context) (PassBundle, error) {
	var bundle PassBundle
	bundle.LiveSeasons = []PassSeason{}
	var raw string
	err := s.DB.QueryRowContext(ctx, `SELECT revision,checksum,bundle_json FROM liveops_pass_revisions ORDER BY revision DESC LIMIT 1`).
		Scan(&bundle.Revision, &bundle.Checksum, &raw)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return bundle, err
	}
	if raw != "" {
		var stored PassBundle
		if err := json.Unmarshal([]byte(raw), &stored); err != nil {
			return bundle, err
		}
		bundle.LiveSeasons = stored.LiveSeasons
	}
	preview, previewChecksum, err := s.currentPreviewSeason(ctx)
	if err != nil {
		return bundle, err
	}
	bundle.PreviewSeason = preview
	bundle.PreviewChecksum = previewChecksum
	return bundle, nil
}

func (s *Store) currentPreviewSeason(ctx context.Context) (*PassSeason, string, error) {
	var raw string
	err := s.DB.QueryRowContext(ctx, `SELECT draft_json FROM liveops_pass_seasons WHERE preview_enabled=TRUE ORDER BY updated_at DESC LIMIT 1`).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, "", nil
	}
	if err != nil {
		return nil, "", err
	}
	var season PassSeason
	if err := json.Unmarshal([]byte(raw), &season); err != nil {
		return nil, "", err
	}
	// Ensure valid preview timestamps for display even on unscheduled drafts.
	if season.StartsAt <= 0 {
		season.StartsAt = time.Now().UTC().UnixMilli()
	}
	if season.EndsAt <= season.StartsAt {
		season.EndsAt = season.StartsAt + 42*86400*1000
	}
	if season.SalesCutoffAt <= 0 || season.SalesCutoffAt > season.EndsAt {
		season.SalesCutoffAt = season.EndsAt
	}
	return &season, Digest([]byte(raw)), nil
}

func (s *Store) ListPassVirtualAssets(ctx context.Context) ([]PassVirtualAsset, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT asset_key,kind,display_name,default_icon,default_rarity,item_id,currency,unit_cents,permission_node,tooltip,enabled
		FROM liveops_pass_virtual_assets WHERE enabled=TRUE
		ORDER BY CASE
			WHEN asset_key='credit' THEN 1
			WHEN asset_key='supply_ticket_limited' THEN 2
			WHEN asset_key='supply_ticket_standard' THEN 3
			WHEN asset_key='weapon_xp_card_basic' THEN 4
			WHEN asset_key='weapon_xp_card_advanced' THEN 5
			WHEN asset_key='weapon_xp_card_rare' THEN 6
			WHEN asset_key LIKE 'mat_%' THEN 7
			ELSE 8
		END, asset_key`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]PassVirtualAsset, 0)
	for rows.Next() {
		var a PassVirtualAsset
		if err := rows.Scan(&a.AssetKey, &a.Kind, &a.DisplayName, &a.DefaultIcon, &a.DefaultRarity,
			&a.ItemID, &a.Currency, &a.UnitCents, &a.PermissionNode, &a.Tooltip, &a.Enabled); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

func (s *Store) UpsertPassBagSnapshot(ctx context.Context, operatorUUID, operatorName, nodeID string, slots []PassBagSlot, ttl time.Duration) error {
	raw, err := json.Marshal(slots)
	if err != nil {
		return err
	}
	now := time.Now().UTC()
	exp := now.Add(ttl)
	_, err = s.DB.ExecContext(ctx, `INSERT INTO liveops_pass_bag_snapshots
		(operator_uuid,operator_name,node_id,items_json,expires_at,updated_at) VALUES (?,?,?,?,?,?)
		ON DUPLICATE KEY UPDATE
		 operator_name=VALUES(operator_name),node_id=VALUES(node_id),items_json=VALUES(items_json),
		 expires_at=VALUES(expires_at),updated_at=VALUES(updated_at)`,
		strings.ToLower(strings.TrimSpace(operatorUUID)), strings.TrimSpace(operatorName), strings.TrimSpace(nodeID),
		string(raw), exp, now)
	return err
}

func (s *Store) GetPassBagSnapshot(ctx context.Context, operatorUUID string) (PassBagSnapshot, error) {
	var snap PassBagSnapshot
	var raw string
	err := s.DB.QueryRowContext(ctx, `SELECT operator_uuid,operator_name,node_id,items_json,expires_at,updated_at
		FROM liveops_pass_bag_snapshots WHERE operator_uuid=? AND expires_at > UTC_TIMESTAMP(6)`,
		strings.ToLower(strings.TrimSpace(operatorUUID))).
		Scan(&snap.OperatorUUID, &snap.OperatorName, &snap.NodeID, &raw, &snap.ExpiresAt, &snap.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return snap, ErrPassNotFound
	}
	if err != nil {
		return snap, err
	}
	if err := json.Unmarshal([]byte(raw), &snap.Slots); err != nil {
		return snap, err
	}
	return snap, nil
}

func (s *Store) recordPassAudit(ctx context.Context, operatorID, action, seasonID string, revision int64, detail map[string]any) error {
	raw, _ := json.Marshal(detail)
	_, err := s.DB.ExecContext(ctx, `INSERT INTO liveops_pass_audit_logs (operator_id,action,season_id,revision,detail_json,created_at)
		VALUES (?,?,?,?,?,UTC_TIMESTAMP(6))`, operatorID, action, seasonID, revision, string(raw))
	return err
}

var passMetricKeyRe = regexp.MustCompile(`^[a-z][a-z0-9_]{0,63}$`)

// RecordPassMetricEvent idempotently persists a cross-server task event (e.g. PVP match completed on warzone node).
func (s *Store) RecordPassMetricEvent(ctx context.Context, ev PassMetricEvent) (bool, error) {
	ev.EventID = strings.TrimSpace(ev.EventID)
	ev.PlayerUUID = strings.ToLower(strings.TrimSpace(ev.PlayerUUID))
	ev.Metric = strings.TrimSpace(ev.Metric)
	ev.SourceNode = strings.TrimSpace(ev.SourceNode)
	if len(ev.EventID) < 4 || len(ev.EventID) > 96 || !passMetricKeyRe.MatchString(ev.Metric) || ev.Delta <= 0 || ev.Delta > 1000000 {
		return false, fmt.Errorf("%w: 跨服任务事件参数无效", ErrPassInvalid)
	}
	if ev.OccurredAt <= 0 {
		ev.OccurredAt = time.Now().UTC().UnixMilli()
	}
	res, err := s.DB.ExecContext(ctx, `INSERT IGNORE INTO liveops_pass_metric_events
		(event_id,player_uuid,metric,delta,source_node,occurred_at,created_at)
		VALUES (?,?,?,?,?,?,UTC_TIMESTAMP(6))`,
		ev.EventID, ev.PlayerUUID, ev.Metric, ev.Delta, ev.SourceNode, ev.OccurredAt)
	if err != nil {
		return false, err
	}
	affected, _ := res.RowsAffected()
	return affected > 0, nil
}

func (s *Store) PendingPassMetricEvents(ctx context.Context, playerUUID string, limit int) ([]PassMetricEvent, error) {
	if limit <= 0 || limit > 200 {
		limit = 100
	}
	rows, err := s.DB.QueryContext(ctx, `SELECT event_id,player_uuid,metric,delta,source_node,occurred_at
		FROM liveops_pass_metric_events
		WHERE player_uuid=? AND consumed_at IS NULL
		ORDER BY occurred_at ASC, event_id ASC LIMIT ?`,
		strings.ToLower(strings.TrimSpace(playerUUID)), limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]PassMetricEvent, 0)
	for rows.Next() {
		var ev PassMetricEvent
		if err := rows.Scan(&ev.EventID, &ev.PlayerUUID, &ev.Metric, &ev.Delta, &ev.SourceNode, &ev.OccurredAt); err != nil {
			return nil, err
		}
		out = append(out, ev)
	}
	return out, rows.Err()
}

func (s *Store) AckPassMetricEvents(ctx context.Context, playerUUID, nodeID string, eventIDs []string) (int64, error) {
	if len(eventIDs) == 0 {
		return 0, nil
	}
	cleanUUID := strings.ToLower(strings.TrimSpace(playerUUID))
	cleanNode := strings.TrimSpace(nodeID)
	var total int64
	for _, id := range eventIDs {
		id = strings.TrimSpace(id)
		if id == "" || len(id) > 96 {
			continue
		}
		res, err := s.DB.ExecContext(ctx, `UPDATE liveops_pass_metric_events
			SET consumed_at=UTC_TIMESTAMP(6), consumed_by_node=?
			WHERE event_id=? AND player_uuid=? AND consumed_at IS NULL`,
			cleanNode, id, cleanUUID)
		if err != nil {
			return total, err
		}
		n, _ := res.RowsAffected()
		total += n
	}
	return total, nil
}
