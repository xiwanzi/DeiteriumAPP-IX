package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"
)

var (
	shopOfferIDRe        = regexp.MustCompile(`^[a-z][a-z0-9._-]{0,47}$`)
	shopAssetKeyRe       = regexp.MustCompile(`^[a-z0-9_]{2,64}$`)
	shopPermNodeRe       = regexp.MustCompile(`^[a-zA-Z0-9._-]{3,160}$`)
	shopValidTabKeys     = []string{"featured", "gem", "package", "weapon", "quota", "credit", "warzone"}
	shopValidCycles      = map[string]bool{"once": true, "day": true, "week": true, "month": true, "credit": true}
	shopValidKinds       = map[string]bool{"ITEM_TEMPLATE": true, "VIRTUAL_ASSET": true, "CURRENCY": true, "PLAYER_XP": true, "PERMISSION": true}
	shopValidDeliveries  = map[string]bool{"INVENTORY": true, "MAIL": true}
	ErrShopInvalid       = errors.New("invalid procurement center configuration")
	ErrShopNotFound      = errors.New("procurement center resource not found")
	ErrQuotaInsufficient = errors.New("insufficient armory quota balance")
)

const (
	ShopConfigSingletonID = "default"
	ShopSchemaVersion     = 3
	DefaultQuotaAssetKey  = "weapon_chip_credit"
	DefaultMonthlyMaxDays = 180
	DefaultMonthlyLpNode  = "deuterium.shop.monthly_pass"
)

type ShopTabConfig struct {
	Key             string `json:"key"`
	Label           string `json:"label"`
	Visible         bool   `json:"visible"`
	HideSubTabs     bool   `json:"hideSubTabs,omitempty"`
	ShowClaimButton bool   `json:"showClaimButton,omitempty"`
	ShowHelpButton  bool   `json:"showHelpButton,omitempty"`
}

type ShopFeaturedItem struct {
	Index    int    `json:"index"`
	Key      string `json:"key"`
	Label    string `json:"label"`
	Visible  bool   `json:"visible"`
	OfferID  string `json:"offerId,omitempty"`
	Action   string `json:"action,omitempty"`
	NewBadge bool   `json:"newBadge"`
}

type ShopRewardSpec struct {
	Kind                      string `json:"kind"`
	Name                      string `json:"name"`
	Icon                      string `json:"icon"`
	Rarity                    int    `json:"rarity"`
	Count                     int    `json:"count"`
	ItemID                    string `json:"itemId,omitempty"`
	ItemRef                   string `json:"itemRef,omitempty"`
	TemplateSnbt              string `json:"templateSnbt,omitempty"`
	AssetKey                  string `json:"assetKey,omitempty"`
	Currency                  string `json:"currency,omitempty"`
	AmountCents               int64  `json:"amountCents,omitempty"`
	PlayerXP                  int    `json:"playerXp,omitempty"`
	PermissionNode            string `json:"permissionNode,omitempty"`
	PermissionDurationSeconds int64  `json:"permissionDurationSeconds,omitempty"`
	DeliveryMode              string `json:"deliveryMode"`
}

type ShopMonthlyConfig struct {
	OfferID           string           `json:"offerId"`
	Name              string           `json:"name"`
	Subtitle          string           `json:"subtitle"`
	PriceCents        int64            `json:"priceCents"`
	DurationDays      int              `json:"durationDays"`
	MaxStackDays      int              `json:"maxStackDays"`
	LpPermissionNode  string           `json:"lpPermissionNode"`
	LpSyncOnGrant     bool             `json:"lpSyncOnGrant"`
	AllowOfflineGrant bool             `json:"allowOfflineGrant"`
	DailyResetHour    int              `json:"dailyResetHour"`
	ClaimResetHour    int              `json:"claimResetHour,omitempty"`
	ClaimMode         string           `json:"claimMode,omitempty"`
	InstantRewards    []ShopRewardSpec `json:"instantRewards"`
	DailyRewards      []ShopRewardSpec `json:"dailyRewards"`
	Rules             []string         `json:"rules"`
}

type ShopSubTabConfig struct {
	Key     string `json:"key"`
	Label   string `json:"label"`
	Visible bool   `json:"visible"`
}

type ShopOffer struct {
	ID                        string           `json:"id"`
	Enabled                   bool             `json:"enabled"`
	Name                      string           `json:"name"`
	TypeLabel                 string           `json:"typeLabel,omitempty"`
	Channel                   string           `json:"channel,omitempty"`
	SubTab                    string           `json:"subTab,omitempty"`
	Currency                  string           `json:"currency"`
	Price                     int64            `json:"price"`
	OldPrice                  int64            `json:"oldPrice"`
	Quantity                  int              `json:"quantity"`
	BonusQuantity             int              `json:"bonusQuantity,omitempty"`
	Stock                     int              `json:"stock"`
	Cycle                     string           `json:"cycle"`
	TimerDays                 int              `json:"timerDays"`
	EndsAt                    int64            `json:"endsAt"`
	NewBadge                  bool             `json:"newBadge"`
	Rarity                    int              `json:"rarity"`
	Icon                      string           `json:"icon"`
	Kind                      string           `json:"kind"`
	ItemID                    string           `json:"itemId,omitempty"`
	ItemRef                   string           `json:"itemRef,omitempty"`
	TemplateSnbt              string           `json:"templateSnbt,omitempty"`
	AssetKey                  string           `json:"assetKey,omitempty"`
	RewardCurrency            string           `json:"rewardCurrency,omitempty"`
	AmountCents               int64            `json:"amountCents,omitempty"`
	PlayerXP                  int              `json:"playerXp,omitempty"`
	PermissionNode            string           `json:"permissionNode,omitempty"`
	PermissionDurationSeconds int64            `json:"permissionDurationSeconds,omitempty"`
	DeliveryMode              string           `json:"deliveryMode"`
	Description               string           `json:"description,omitempty"`
	Flavor                    string           `json:"flavor,omitempty"`
	Tag                       string           `json:"tag,omitempty"`
	Rewards                   []ShopRewardSpec `json:"rewards,omitempty"`
}

type ShopQuotaConfig struct {
	CurrencyKey  string             `json:"currencyKey"`
	CurrencyName string             `json:"currencyName"`
	CurrencyIcon string             `json:"currencyIcon"`
	HideSubTabs  bool               `json:"hideSubTabs"`
	SubTabs      []ShopSubTabConfig `json:"subTabs"`
	Offers       []ShopOffer        `json:"offers"`
}

type ShopTeamExchangeConfig struct {
	ShowClaimButton  bool        `json:"showClaimButton"`
	ShowHelpButton   bool        `json:"showHelpButton"`
	RefreshCostCents int64       `json:"refreshCostCents"`
	RefreshLimit     int         `json:"refreshLimit"`
	Offers           []ShopOffer `json:"offers"`
}

type ShopGemsConfig struct {
	Offers []ShopOffer `json:"offers"`
}

type ShopPackagesConfig struct {
	SubTabs []ShopSubTabConfig `json:"subTabs"`
	Offers  []ShopOffer        `json:"offers"`
}

type ShopWeaponConfig struct {
	Offers []ShopOffer `json:"offers"`
}

type ShopConfig struct {
	SchemaVersion int                    `json:"schemaVersion"`
	Tabs          []ShopTabConfig        `json:"tabs"`
	FeaturedItems []ShopFeaturedItem     `json:"featuredItems"`
	Monthly       ShopMonthlyConfig      `json:"monthly"`
	Quota         ShopQuotaConfig        `json:"quota"`
	TeamExchange  ShopTeamExchangeConfig `json:"teamExchange"`
	Gems          ShopGemsConfig         `json:"gems"`
	Packages      ShopPackagesConfig     `json:"packages"`
	Warzone       ShopWeaponConfig       `json:"warzone"`
	WeaponShop    ShopWeaponConfig       `json:"weaponShop"`
}

type ShopBundle struct {
	Revision int64      `json:"revision"`
	Checksum string     `json:"checksum"`
	Config   ShopConfig `json:"config"`
}

type ShopRevisionHead struct {
	Revision int64  `json:"revision"`
	Checksum string `json:"checksum"`
}

type ShopRevisionRow struct {
	Revision    int64     `json:"revision"`
	Checksum    string    `json:"checksum"`
	PublishedBy string    `json:"publishedBy"`
	Changelog   string    `json:"changelog"`
	PublishedAt time.Time `json:"publishedAt"`
}

type ShopAuditRow struct {
	ID         int64           `json:"id"`
	OperatorID string          `json:"operatorId"`
	Action     string          `json:"action"`
	Revision   int64           `json:"revision"`
	Detail     json.RawMessage `json:"detail"`
	CreatedAt  time.Time       `json:"createdAt"`
}

type ShopCatalogTemplate struct {
	ItemRef      string `json:"itemRef,omitempty"`
	CatalogKey   string `json:"catalogKey"`
	Kind         string `json:"kind"`
	Name         string `json:"name"`
	TypeLabel    string `json:"typeLabel"`
	Icon         string `json:"icon"`
	Rarity       int    `json:"rarity"`
	DefaultQty   int    `json:"defaultQty"`
	DefaultPrice int64  `json:"defaultPrice"`
	ItemID       string `json:"itemId,omitempty"`
	AssetKey     string `json:"assetKey,omitempty"`
	Currency     string `json:"currency,omitempty"`
	AmountCents  int64  `json:"amountCents,omitempty"`
	DeliveryMode string `json:"deliveryMode"`
	Description  string `json:"description"`
	Flavor       string `json:"flavor"`
}

type QuotaAccount struct {
	PlayerUUID     string    `json:"playerUuid"`
	AssetKey       string    `json:"assetKey"`
	Balance        int64     `json:"balance"`
	LifetimeEarned int64     `json:"lifetimeEarned"`
	LifetimeSpent  int64     `json:"lifetimeSpent"`
	UpdatedAt      time.Time `json:"updatedAt"`
}

type QuotaLedgerEntry struct {
	EntryID      string    `json:"entryId"`
	PlayerUUID   string    `json:"playerUuid"`
	AssetKey     string    `json:"assetKey"`
	Delta        int64     `json:"delta"`
	BalanceAfter int64     `json:"balanceAfter"`
	Source       string    `json:"source"`
	Reason       string    `json:"reason"`
	OperatorID   string    `json:"operatorId"`
	NodeID       string    `json:"nodeId"`
	CreatedAt    time.Time `json:"createdAt"`
}

type ShopMonthlyGrant struct {
	GrantID        string     `json:"grantId"`
	PlayerUUID     string     `json:"playerUuid"`
	PlayerName     string     `json:"playerName"`
	Days           int        `json:"days"`
	IncludeInstant bool       `json:"includeInstant"`
	Source         string     `json:"source"`
	Reason         string     `json:"reason"`
	OperatorID     string     `json:"operatorId"`
	Status         string     `json:"status"`
	AppliedNode    string     `json:"appliedNode"`
	AppliedDays    int        `json:"appliedDays"`
	ResultNote     string     `json:"resultNote"`
	CreatedAt      time.Time  `json:"createdAt"`
	AppliedAt      *time.Time `json:"appliedAt,omitempty"`
}

type ShopAdminState struct {
	Draft            ShopConfig            `json:"draft"`
	Published        ShopBundle            `json:"published"`
	LatestHead       ShopRevisionHead      `json:"latestHead"`
	HasUnpublished   bool                  `json:"hasUnpublished"`
	UpdatedBy        string                `json:"updatedBy"`
	UpdatedAt        time.Time             `json:"updatedAt"`
	Revisions        []ShopRevisionRow     `json:"revisions"`
	AuditLogs        []ShopAuditRow        `json:"auditLogs"`
	RecentGrants     []ShopMonthlyGrant    `json:"recentGrants"`
	OfficialCatalog  []ShopCatalogTemplate `json:"officialCatalog"`
	LpPermissionNode string                `json:"lpPermissionNode"`
}

func DefaultShopOfficialCatalog() []ShopCatalogTemplate {
	return append([]ShopCatalogTemplate{
		{
			CatalogKey: "supply_ticket_limited", Kind: "VIRTUAL_ASSET", AssetKey: "supply_ticket_limited",
			Name: "限定武器补给券", TypeLabel: "限时寻访凭证", Icon: "item-item_ticketgacha_special_single.png",
			Rarity: 6, DefaultQty: 1, DefaultPrice: 90, DeliveryMode: "INVENTORY",
			Description: "可用于限定武器补给池进行 1 次补给寻访，直接入账补给凭证账本。", Flavor: "总后勤办事处签发的限定权限凭证。",
		},
		{
			CatalogKey: "supply_ticket_standard", Kind: "VIRTUAL_ASSET", AssetKey: "supply_ticket_standard",
			Name: "常驻武器补给券", TypeLabel: "标准寻访凭证", Icon: "item-item_ticketgacha_standard_single.png",
			Rarity: 5, DefaultQty: 1, DefaultPrice: 60, DeliveryMode: "INVENTORY",
			Description: "可用于常驻武器补给池进行 1 次补给寻访，直接入账补给凭证账本。", Flavor: "常规补给线流通的标准申领券。",
		},
		{
			CatalogKey: "weapon_chip_credit", Kind: "VIRTUAL_ASSET", AssetKey: "weapon_chip_credit",
			Name: "武库配额", TypeLabel: "武库交易配额", Icon: "item-item_gachabyproducts_weapongold.png",
			Rarity: 5, DefaultQty: 50, DefaultPrice: 50, DeliveryMode: "INVENTORY",
			Description: "可用于采购中心「武库配额交易」兑换稀有凭证与养成材料，与协议通行证共享余额。", Flavor: "由总后勤部核算的通用武库配额。",
		},
		{
			CatalogKey: "weapon_exp_module", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:weapon_exp_module",
			Name: "武器经验模块", TypeLabel: "武器养成材料", Icon: "materials/weapon_exp_module.png",
			Rarity: 3, DefaultQty: 10, DefaultPrice: 20, DeliveryMode: "INVENTORY",
			Description: "包含标准武器校准数据的便携模块，可用于军械库武器升级强化。", Flavor: "每一枚模块都封存着前线实测校准曲线。",
		},
		{
			CatalogKey: "weapon_exp_module_high", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:weapon_exp_module_high",
			Name: "高级武器经验模块", TypeLabel: "高级养成材料", Icon: "materials/weapon_exp_module_high.png",
			Rarity: 5, DefaultQty: 5, DefaultPrice: 40, DeliveryMode: "INVENTORY",
			Description: "高密度弹道与结构校准核心，可大幅提升武器等级经验。", Flavor: "由高阶军械实验室封签配发，产量稀缺。",
		},
		{
			CatalogKey: "weapon_inspector", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:weapon_inspector",
			Name: "武器检查装置", TypeLabel: "军械校准工具", Icon: "materials/weapon_inspector.png",
			Rarity: 4, DefaultQty: 5, DefaultPrice: 25, DeliveryMode: "INVENTORY",
			Description: "用于武器突破检查与精密组件维护的便携检测仪。", Flavor: "可靠、稳定，任何复杂气候下都不会失准。",
		},
		{
			CatalogKey: "weapon_inspector_high", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:weapon_inspector_high",
			Name: "高级武器检查装置", TypeLabel: "精密校准套装", Icon: "materials/weapon_inspector_high.png",
			Rarity: 4, DefaultQty: 4, DefaultPrice: 35, DeliveryMode: "INVENTORY",
			Description: "面向高阶武器的全套精密检测装置，用于后期突破与精修。", Flavor: "专为高膛压制式火器设计的全谱检测套件。",
		},
		{
			CatalogKey: "blue_iron_ore", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:blue_iron_ore",
			Name: "蓝铁矿", TypeLabel: "基础工业矿物", Icon: "materials/blue_iron_ore.png",
			Rarity: 3, DefaultQty: 15, DefaultPrice: 15, DeliveryMode: "INVENTORY",
			Description: "富含特种金属成分的蓝铁原矿，广泛用于装备制造与日常整备。", Flavor: "表面泛着冷冽青灰光泽，是塔卫二外勤常见的高价值矿材。",
		},
		{
			CatalogKey: "advanced_promotion_material", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:advanced_promotion_material",
			Name: "高级晋升材料", TypeLabel: "高阶突破素材", Icon: "materials/advanced_promotion_material.png",
			Rarity: 4, DefaultQty: 6, DefaultPrice: 35, DeliveryMode: "INVENTORY",
			Description: "用于突破装备阶段上限的高纯度协议晋升组件。", Flavor: "经过多轮精炼，承受极端工况仍不失稳。",
		},
		{
			CatalogKey: "skill_mastery_material", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:skill_mastery_material",
			Name: "技能专精材料", TypeLabel: "稀缺专精核心", Icon: "materials/skill_mastery_material.png",
			Rarity: 5, DefaultQty: 4, DefaultPrice: 55, DeliveryMode: "INVENTORY",
			Description: "用于高阶战术模组与核心技能专精突破的珍稀材料。", Flavor: "仅在高危清剿与核心配给渠道中限量流出。",
		},
		{
			CatalogKey: "weapon_xp_card_advanced", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_pve:weapon_xp_card_advanced",
			Name: "中级武器经验卡", TypeLabel: "武器经验凭证", Icon: "item-item_weapon_expcard_mid.png",
			Rarity: 4, DefaultQty: 5, DefaultPrice: 25, DeliveryMode: "INVENTORY",
			Description: "可直接用于武器成长界面的中级经验卡。", Flavor: "写入标准实战弹道回放的数据卡。",
		},
		{
			CatalogKey: "weapon_xp_card_rare", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_pve:weapon_xp_card_rare",
			Name: "高级武器经验卡", TypeLabel: "高阶经验凭证", Icon: "item-item_weapon_expcard_high.png",
			Rarity: 5, DefaultQty: 4, DefaultPrice: 45, DeliveryMode: "INVENTORY",
			Description: "可直接用于武器成长界面的高阶经验卡，经验收益显著提升。", Flavor: "记录精锐小队演习数据的加密存储卡。",
		},
		{
			CatalogKey: "credit_pack", Kind: "CURRENCY", Currency: "CREDIT", AmountCents: 100000,
			Name: "信用点补给包", TypeLabel: "通用结算货币", Icon: "credit_card.png",
			Rarity: 5, DefaultQty: 1000, DefaultPrice: 30, DeliveryMode: "MAIL",
			Description: "兑换后直接发放 1000 信用点至玩家账户。", Flavor: "由总后勤部承兑的标准电子信用凭证。",
		},
	}, zoneCatalog...)
}

func NewDefaultShopConfig() ShopConfig {
	return ShopConfig{
		SchemaVersion: ShopSchemaVersion,
		Tabs: []ShopTabConfig{
			{Key: "featured", Label: "精选", Visible: true},
			{Key: "gem", Label: "源石交易所", Visible: false},
			{Key: "package", Label: "组合包", Visible: false},
			{Key: "weapon", Label: "武库交易所", Visible: false},
			{Key: "quota", Label: "武库配额交易", Visible: true, HideSubTabs: true},
			{Key: "credit", Label: "团队交易所", Visible: false, ShowClaimButton: false, ShowHelpButton: false},
			{Key: "warzone", Label: "战区点数交易", Visible: false, HideSubTabs: true},
		},
		FeaturedItems: []ShopFeaturedItem{
			{Index: 0, Key: "package.0", Label: "宏愿兵装", Visible: false, OfferID: "package.0"},
			{Index: 1, Key: "pass", Label: "协议通行证", Visible: false, Action: "pass"},
			{Index: 2, Key: "package.3", Label: "漫野寻访组合包", Visible: false, OfferID: "package.3"},
			{Index: 3, Key: "package.4", Label: "协议源流组合包", Visible: false, OfferID: "package.4"},
			{Index: 4, Key: "weapon.0", Label: "「往日的逸闻」补给", Visible: false, OfferID: "weapon.0"},
			{Index: 5, Key: "weapon.1", Label: "「熔铸火焰」补给", Visible: false, OfferID: "weapon.1"},
			{Index: 6, Key: "weapon.2", Label: "「失落的誓言」补给", Visible: false, OfferID: "weapon.2"},
			{Index: 7, Key: "weapon.3", Label: "「基础武库」补给", Visible: false, OfferID: "weapon.3"},
			{Index: 8, Key: "featured.monthly", Label: "月卡", Visible: true, OfferID: "featured.monthly"},
			{Index: 9, Key: "weapon.main", Label: "武库申领", Visible: false, Action: "weapon"},
		},
		Monthly: ShopMonthlyConfig{
			OfferID:           "featured.monthly",
			Name:              "月卡",
			Subtitle:          "月度补给配给协议",
			PriceCents:        300000, // 3000 信用点
			DurationDays:      30,
			MaxStackDays:      DefaultMonthlyMaxDays,
			LpPermissionNode:  DefaultMonthlyLpNode,
			LpSyncOnGrant:     true,
			AllowOfflineGrant: true,
			DailyResetHour:    7,
			ClaimResetHour:    4,
			ClaimMode:         "MANUAL",
			InstantRewards: []ShopRewardSpec{
				{
					Kind: "VIRTUAL_ASSET", AssetKey: DefaultQuotaAssetKey,
					Name: "武库配额", Icon: "item-item_gachabyproducts_weapongold.png",
					Rarity: 5, Count: 120, DeliveryMode: "INVENTORY",
				},
			},
			DailyRewards: []ShopRewardSpec{
				{
					Kind: "CURRENCY", Currency: "CREDIT", AmountCents: 20000,
					Name: "信用点", Icon: "credit_card.png",
					Rarity: 5, Count: 200, DeliveryMode: "MAIL",
				},
				{
					Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:blue_iron_ore",
					Name: "蓝铁矿", Icon: "materials/blue_iron_ore.png",
					Rarity: 3, Count: 3, DeliveryMode: "INVENTORY",
				},
				{
					Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:weapon_exp_module",
					Name: "武器经验模块", Icon: "materials/weapon_exp_module.png",
					Rarity: 3, Count: 4, DeliveryMode: "INVENTORY",
				},
			},
			Rules: []string{
				"购买或受赠后立即生效，购买立得奖励按原规则发放。",
				"北京时间每日 04:00 刷新，在月卡页点击「领取」或奖励图标领取当日全部配给。",
				"月卡可续购，叠加后剩余时长不能超过 180 天。",
				"当日未领取的配给不跨日补发，已登记的领取订单仍会继续处理。",
			},
		},
		Quota: ShopQuotaConfig{
			CurrencyKey:  DefaultQuotaAssetKey,
			CurrencyName: "武库配额",
			CurrencyIcon: "item-item_gachabyproducts_weapongold.png",
			HideSubTabs:  true,
			SubTabs: []ShopSubTabConfig{
				{Key: "blue", Label: "集成配额", Visible: false},
				{Key: "red", Label: "保障配额", Visible: false},
				{Key: "purple", Label: "终点配额", Visible: false},
			},
			Offers: []ShopOffer{
				{
					ID: "quota.0", Enabled: true, Name: "限定武器补给券", TypeLabel: "限时寻访凭证", Channel: "quota", SubTab: "blue",
					Currency: DefaultQuotaAssetKey, Price: 90, OldPrice: 120, Quantity: 1, Stock: 5, Cycle: "month", TimerDays: 28, NewBadge: true,
					Rarity: 6, Icon: "item-item_ticketgacha_special_single.png", Kind: "VIRTUAL_ASSET", AssetKey: "supply_ticket_limited",
					DeliveryMode: "INVENTORY", Description: "可用于限定武器补给池进行 1 次补给寻访，直接入账补给凭证账本。", Flavor: "总后勤办事处签发的限定权限凭证。",
				},
				{
					ID: "quota.1", Enabled: true, Name: "常驻武器补给券", TypeLabel: "标准寻访凭证", Channel: "quota", SubTab: "blue",
					Currency: DefaultQuotaAssetKey, Price: 60, OldPrice: 80, Quantity: 1, Stock: 5, Cycle: "month", TimerDays: 28, NewBadge: true,
					Rarity: 5, Icon: "item-item_ticketgacha_standard_single.png", Kind: "VIRTUAL_ASSET", AssetKey: "supply_ticket_standard",
					DeliveryMode: "INVENTORY", Description: "可用于常驻武器补给池进行 1 次补给寻访，直接入账补给凭证账本。", Flavor: "常规补给线流通的标准申领券。",
				},
				{
					ID: "quota.2", Enabled: true, Name: "高级武器经验模块", TypeLabel: "高级养成材料", Channel: "quota", SubTab: "blue",
					Currency: DefaultQuotaAssetKey, Price: 40, OldPrice: 50, Quantity: 5, Stock: 10, Cycle: "month", TimerDays: 28, NewBadge: false,
					Rarity: 5, Icon: "materials/weapon_exp_module_high.png", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:weapon_exp_module_high",
					DeliveryMode: "INVENTORY", Description: "高密度弹道与结构校准核心，可大幅提升武器等级经验。", Flavor: "由高阶军械实验室封签配发，产量稀缺。",
				},
				{
					ID: "quota.3", Enabled: true, Name: "技能专精材料", TypeLabel: "稀缺专精核心", Channel: "quota", SubTab: "blue",
					Currency: DefaultQuotaAssetKey, Price: 55, OldPrice: 0, Quantity: 4, Stock: 8, Cycle: "month", TimerDays: 0, NewBadge: false,
					Rarity: 5, Icon: "materials/skill_mastery_material.png", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:skill_mastery_material",
					DeliveryMode: "INVENTORY", Description: "用于高阶战术模组与核心技能专精突破的珍稀材料。", Flavor: "仅在高危清剿与核心配给渠道中限量流出。",
				},
				{
					ID: "quota.4", Enabled: true, Name: "高级武器经验卡", TypeLabel: "高阶经验凭证", Channel: "quota", SubTab: "blue",
					Currency: DefaultQuotaAssetKey, Price: 45, OldPrice: 60, Quantity: 4, Stock: 10, Cycle: "month", TimerDays: 28, NewBadge: false,
					Rarity: 5, Icon: "item-item_weapon_expcard_high.png", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_pve:weapon_xp_card_rare",
					DeliveryMode: "INVENTORY", Description: "可直接用于武器成长界面的高阶经验卡，经验收益显著提升。", Flavor: "记录精锐小队演习数据的加密存储卡。",
				},
				{
					ID: "quota.5", Enabled: true, Name: "高级武器检查装置", TypeLabel: "精密校准套装", Channel: "quota", SubTab: "blue",
					Currency: DefaultQuotaAssetKey, Price: 35, OldPrice: 0, Quantity: 4, Stock: 12, Cycle: "month", TimerDays: 0, NewBadge: false,
					Rarity: 4, Icon: "materials/weapon_inspector_high.png", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:weapon_inspector_high",
					DeliveryMode: "INVENTORY", Description: "面向高阶武器的全套精密检测装置，用于后期突破与精修。", Flavor: "专为高膛压制式火器设计的全谱检测套件。",
				},
				{
					ID: "quota.6", Enabled: true, Name: "高级晋升材料", TypeLabel: "高阶突破素材", Channel: "quota", SubTab: "blue",
					Currency: DefaultQuotaAssetKey, Price: 35, OldPrice: 0, Quantity: 6, Stock: 12, Cycle: "month", TimerDays: 0, NewBadge: false,
					Rarity: 4, Icon: "materials/advanced_promotion_material.png", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:advanced_promotion_material",
					DeliveryMode: "INVENTORY", Description: "用于突破装备阶段上限的高纯度协议晋升组件。", Flavor: "经过多轮精炼，承受极端工况仍不失稳。",
				},
				{
					ID: "quota.7", Enabled: true, Name: "武器检查装置", TypeLabel: "军械校准工具", Channel: "quota", SubTab: "blue",
					Currency: DefaultQuotaAssetKey, Price: 25, OldPrice: 0, Quantity: 5, Stock: 20, Cycle: "month", TimerDays: 0, NewBadge: false,
					Rarity: 4, Icon: "materials/weapon_inspector.png", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:weapon_inspector",
					DeliveryMode: "INVENTORY", Description: "用于武器突破检查与精密组件维护的便携检测仪。", Flavor: "可靠、稳定，任何复杂气候下都不会失准。",
				},
				{
					ID: "quota.8", Enabled: true, Name: "中级武器经验卡", TypeLabel: "武器经验凭证", Channel: "quota", SubTab: "blue",
					Currency: DefaultQuotaAssetKey, Price: 25, OldPrice: 0, Quantity: 5, Stock: -1, Cycle: "month", TimerDays: 0, NewBadge: false,
					Rarity: 4, Icon: "item-item_weapon_expcard_mid.png", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_pve:weapon_xp_card_advanced",
					DeliveryMode: "INVENTORY", Description: "可直接用于武器成长界面的中级经验卡。", Flavor: "写入标准实战弹道回放的数据卡。",
				},
				{
					ID: "quota.9", Enabled: true, Name: "武器经验模块", TypeLabel: "武器养成材料", Channel: "quota", SubTab: "blue",
					Currency: DefaultQuotaAssetKey, Price: 20, OldPrice: 0, Quantity: 10, Stock: -1, Cycle: "month", TimerDays: 0, NewBadge: false,
					Rarity: 3, Icon: "materials/weapon_exp_module.png", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:weapon_exp_module",
					DeliveryMode: "INVENTORY", Description: "包含标准武器校准数据的便携模块，可用于军械库武器升级强化。", Flavor: "每一枚模块都封存着前线实测校准曲线。",
				},
				{
					ID: "quota.10", Enabled: true, Name: "蓝铁矿", TypeLabel: "基础工业矿物", Channel: "quota", SubTab: "blue",
					Currency: DefaultQuotaAssetKey, Price: 15, OldPrice: 0, Quantity: 15, Stock: -1, Cycle: "month", TimerDays: 0, NewBadge: false,
					Rarity: 3, Icon: "materials/blue_iron_ore.png", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:blue_iron_ore",
					DeliveryMode: "INVENTORY", Description: "富含特种金属成分的蓝铁原矿，广泛用于装备制造与日常整备。", Flavor: "表面泛着冷冽青灰光泽，是塔卫二外勤常见的高价值矿材。",
				},
				{
					ID: "quota.11", Enabled: true, Name: "信用点补给包", TypeLabel: "通用结算货币", Channel: "quota", SubTab: "blue",
					Currency: DefaultQuotaAssetKey, Price: 30, OldPrice: 0, Quantity: 1000, Stock: 20, Cycle: "month", TimerDays: 0, NewBadge: false,
					Rarity: 5, Icon: "credit_card.png", Kind: "CURRENCY", RewardCurrency: "CREDIT", AmountCents: 100000,
					DeliveryMode: "MAIL", Description: "兑换后直接发放 1000 信用点至玩家账户。", Flavor: "由总后勤部承兑的标准电子信用凭证。",
				},
			},
		},
		TeamExchange: ShopTeamExchangeConfig{
			ShowClaimButton:  false,
			ShowHelpButton:   false,
			RefreshCostCents: 8000,
			RefreshLimit:     4,
			Offers: []ShopOffer{
				{
					ID: "credit.0", Enabled: true, Name: "武器经验模块", TypeLabel: "团队配给物资", Channel: "credit",
					Currency: "credit", Price: 12000, OldPrice: 15000, Quantity: 6, Stock: 5, Cycle: "credit",
					Rarity: 3, Icon: "materials/weapon_exp_module.png", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:weapon_exp_module",
					DeliveryMode: "INVENTORY", Description: "团队交易所常驻物资，使用信用点结算。",
				},
				{
					ID: "credit.1", Enabled: true, Name: "蓝铁矿", TypeLabel: "团队配给物资", Channel: "credit",
					Currency: "credit", Price: 8000, OldPrice: 0, Quantity: 12, Stock: 8, Cycle: "credit",
					Rarity: 3, Icon: "materials/blue_iron_ore.png", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:blue_iron_ore",
					DeliveryMode: "INVENTORY", Description: "团队交易所常驻矿材，使用信用点结算。",
				},
				{
					ID: "credit.2", Enabled: true, Name: "武器检查装置", TypeLabel: "团队配给物资", Channel: "credit",
					Currency: "credit", Price: 18000, OldPrice: 22000, Quantity: 4, Stock: 4, Cycle: "credit",
					Rarity: 4, Icon: "materials/weapon_inspector.png", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:weapon_inspector",
					DeliveryMode: "INVENTORY", Description: "团队交易所精密维护设备。",
				},
				{
					ID: "credit.3", Enabled: true, Name: "中级武器经验卡", TypeLabel: "团队配给物资", Channel: "credit",
					Currency: "credit", Price: 20000, OldPrice: 0, Quantity: 4, Stock: 4, Cycle: "credit",
					Rarity: 4, Icon: "item-item_weapon_expcard_mid.png", Kind: "ITEM_TEMPLATE", ItemID: "deuterium_pve:weapon_xp_card_advanced",
					DeliveryMode: "INVENTORY", Description: "用于武器等级培养。",
				},
			},
		},
		Gems: ShopGemsConfig{
			Offers: []ShopOffer{
				{ID: "gem.0", Enabled: true, Name: "开采衍质源石", Channel: "gem", Currency: "credit", Price: 600, Quantity: 6, Stock: 1, Cycle: "once", Rarity: 4, Icon: "bg_payshop_originiums_1.png", Kind: "ITEM_TEMPLATE", ItemID: "minecraft:amethyst_shard", DeliveryMode: "INVENTORY", Description: "首单特惠源石包"},
				{ID: "gem.1", Enabled: true, Name: "开采一组衍质源石", Channel: "gem", Currency: "credit", Price: 3000, Quantity: 12, BonusQuantity: 12, Stock: -1, Cycle: "once", Rarity: 4, Icon: "bg_payshop_originiums_2.png", Kind: "ITEM_TEMPLATE", ItemID: "minecraft:amethyst_shard", DeliveryMode: "INVENTORY", Description: "首购额外赠送同量"},
				{ID: "gem.2", Enabled: true, Name: "开采一堆衍质源石", Channel: "gem", Currency: "credit", Price: 9800, Quantity: 42, BonusQuantity: 42, Stock: -1, Cycle: "once", Rarity: 4, Icon: "bg_payshop_originiums_3.png", Kind: "ITEM_TEMPLATE", ItemID: "minecraft:amethyst_shard", DeliveryMode: "INVENTORY", Description: "首购额外赠送同量"},
				{ID: "gem.3", Enabled: true, Name: "开采一袋衍质源石", Channel: "gem", Currency: "credit", Price: 19800, Quantity: 85, BonusQuantity: 85, Stock: -1, Cycle: "once", Rarity: 4, Icon: "bg_payshop_originiums_4.png", Kind: "ITEM_TEMPLATE", ItemID: "minecraft:amethyst_shard", DeliveryMode: "INVENTORY", Description: "首购额外赠送同量"},
				{ID: "gem.4", Enabled: true, Name: "开采一盒衍质源石", Channel: "gem", Currency: "credit", Price: 32800, Quantity: 141, BonusQuantity: 141, Stock: -1, Cycle: "once", Rarity: 4, Icon: "bg_payshop_originiums_5.png", Kind: "ITEM_TEMPLATE", ItemID: "minecraft:amethyst_shard", DeliveryMode: "INVENTORY", Description: "首购额外赠送同量"},
				{ID: "gem.5", Enabled: true, Name: "开采一箱衍质源石", Channel: "gem", Currency: "credit", Price: 64800, Quantity: 280, BonusQuantity: 280, Stock: -1, Cycle: "once", Rarity: 4, Icon: "bg_payshop_originiums_6.png", Kind: "ITEM_TEMPLATE", ItemID: "minecraft:amethyst_shard", DeliveryMode: "INVENTORY", Description: "首购额外赠送同量"},
			},
		},
		Packages: ShopPackagesConfig{
			SubTabs: []ShopSubTabConfig{
				{Key: "starter", Label: "新人启程", Visible: true},
				{Key: "season", Label: "赛季特惠", Visible: true},
				{Key: "cycle", Label: "周期补给", Visible: true},
				{Key: "update", Label: "版本更新", Visible: true},
				{Key: "weapon", Label: "武库补给", Visible: true},
				{Key: "monthly", Label: "月度通行", Visible: true},
			},
			Offers: []ShopOffer{
				{
					ID: "package.0", Enabled: true, Name: "宏愿兵装组合包", Channel: "package", SubTab: "starter",
					Currency: "credit", Price: 600, Stock: 1, Cycle: "once", Rarity: 5, Icon: "newbie_giftpack_6_special_smallicon.png",
					Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:weapon_exp_module", Quantity: 10, DeliveryMode: "INVENTORY", Tag: "+3400%",
					Description: "新人启程精选补给组合包。",
					Rewards: []ShopRewardSpec{
						{Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:weapon_exp_module", Name: "武器经验模块", Icon: "materials/weapon_exp_module.png", Rarity: 3, Count: 10, DeliveryMode: "INVENTORY"},
						{Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:blue_iron_ore", Name: "蓝铁矿", Icon: "materials/blue_iron_ore.png", Rarity: 3, Count: 15, DeliveryMode: "INVENTORY"},
					},
				},
				{
					ID: "package.3", Enabled: true, Name: "漫野寻访组合包", Channel: "package", SubTab: "season",
					Currency: "credit", Price: 9800, Stock: 1, Cycle: "once", Rarity: 5, Icon: "seasonal_giftpack_lt_1_7_1_smallicon.png",
					Kind: "VIRTUAL_ASSET", AssetKey: "supply_ticket_limited", Quantity: 5, DeliveryMode: "INVENTORY", Tag: "超值",
					Description: "赛季限定寻访补给包。",
					Rewards: []ShopRewardSpec{
						{Kind: "VIRTUAL_ASSET", AssetKey: "supply_ticket_limited", Name: "限定武器补给券", Icon: "item-item_ticketgacha_special_single.png", Rarity: 6, Count: 5, DeliveryMode: "INVENTORY"},
						{Kind: "ITEM_TEMPLATE", ItemID: "deuterium_pve:weapon_xp_card_rare", Name: "高级武器经验卡", Icon: "item-item_weapon_expcard_high.png", Rarity: 5, Count: 3, DeliveryMode: "INVENTORY"},
					},
				},
				{
					ID: "package.4", Enabled: true, Name: "协议源流组合包", Channel: "package", SubTab: "season",
					Currency: "credit", Price: 19800, Stock: 1, Cycle: "once", Rarity: 6, Icon: "seasonal_giftpack_combine_smallicon.png",
					Kind: "VIRTUAL_ASSET", AssetKey: "supply_ticket_limited", Quantity: 10, DeliveryMode: "INVENTORY", Tag: "超值",
					Description: "赛季高阶综合组合包。",
					Rewards: []ShopRewardSpec{
						{Kind: "VIRTUAL_ASSET", AssetKey: "supply_ticket_limited", Name: "限定武器补给券", Icon: "item-item_ticketgacha_special_single.png", Rarity: 6, Count: 10, DeliveryMode: "INVENTORY"},
						{Kind: "ITEM_TEMPLATE", ItemID: "deuterium_materials:skill_mastery_material", Name: "技能专精材料", Icon: "materials/skill_mastery_material.png", Rarity: 5, Count: 4, DeliveryMode: "INVENTORY"},
					},
				},
			},
		},
		WeaponShop: ShopWeaponConfig{
			Offers: []ShopOffer{
				{
					ID: "weapon.0", Enabled: true, Name: "「往日的逸闻」补给", Channel: "weapon",
					Currency: "credit", Price: 198000, Stock: 1, Cycle: "month", Rarity: 6, Icon: "weapon_sub_0.png",
					Kind: "VIRTUAL_ASSET", AssetKey: "supply_ticket_limited", Quantity: 10, DeliveryMode: "INVENTORY",
					Description: "武库精选十连限定补给凭证。",
					Rewards: []ShopRewardSpec{
						{Kind: "VIRTUAL_ASSET", AssetKey: "supply_ticket_limited", Name: "限定武器补给券", Icon: "item-item_ticketgacha_special_single.png", Rarity: 6, Count: 10, DeliveryMode: "INVENTORY"},
					},
				},
				{
					ID: "weapon.1", Enabled: true, Name: "「熔铸火焰」补给", Channel: "weapon",
					Currency: "credit", Price: 198000, Stock: 1, Cycle: "month", Rarity: 6, Icon: "weapon_sub_1.png",
					Kind: "VIRTUAL_ASSET", AssetKey: "supply_ticket_standard", Quantity: 10, DeliveryMode: "INVENTORY",
					Description: "武库常驻十连补给凭证。",
					Rewards: []ShopRewardSpec{
						{Kind: "VIRTUAL_ASSET", AssetKey: "supply_ticket_standard", Name: "常驻武器补给券", Icon: "item-item_ticketgacha_standard_single.png", Rarity: 5, Count: 10, DeliveryMode: "INVENTORY"},
					},
				},
			},
		},
	}
}

func validateShopRewardSpec(r ShopRewardSpec, label string) (ShopRewardSpec, error) {
	r.Kind = strings.ToUpper(strings.TrimSpace(r.Kind))
	if r.Kind == "" {
		r.Kind = "ITEM_TEMPLATE"
	}
	if !shopValidKinds[r.Kind] {
		return r, fmt.Errorf("%w: %s 奖励类型无效 (%s)", ErrShopInvalid, label, r.Kind)
	}
	r.Name = strings.TrimSpace(r.Name)
	if r.Name == "" || len([]rune(r.Name)) > 80 {
		return r, fmt.Errorf("%w: %s 名称长度无效", ErrShopInvalid, label)
	}
	r.Icon = strings.TrimSpace(r.Icon)
	if r.Rarity < 1 || r.Rarity > 6 {
		r.Rarity = 4
	}
	if r.Count < 1 || r.Count > 999999 {
		return r, fmt.Errorf("%w: %s 数量超出范围", ErrShopInvalid, label)
	}
	r.DeliveryMode = strings.ToUpper(strings.TrimSpace(r.DeliveryMode))
	if r.DeliveryMode == "" {
		if r.Kind == "CURRENCY" {
			r.DeliveryMode = "MAIL"
		} else {
			r.DeliveryMode = "INVENTORY"
		}
	}
	if !shopValidDeliveries[r.DeliveryMode] {
		return r, fmt.Errorf("%w: %s 交付方式无效", ErrShopInvalid, label)
	}
	switch r.Kind {
	case "ITEM_TEMPLATE":
		r.ItemID = strings.TrimSpace(r.ItemID)
		r.ItemRef = strings.TrimSpace(r.ItemRef)
		r.TemplateSnbt = strings.TrimSpace(r.TemplateSnbt)
		if r.ItemID == "" && r.ItemRef == "" && r.TemplateSnbt == "" {
			return r, fmt.Errorf("%w: %s 缺少物品 ID 或模板 SNBT", ErrShopInvalid, label)
		}
		r.AssetKey = ""
		r.Currency = ""
		r.AmountCents = 0
		r.PlayerXP = 0
		r.PermissionNode = ""
		r.PermissionDurationSeconds = 0
	case "VIRTUAL_ASSET":
		r.AssetKey = strings.ToLower(strings.TrimSpace(r.AssetKey))
		if r.AssetKey == WarzonePoints || !shopAssetKeyRe.MatchString(r.AssetKey) {
			return r, fmt.Errorf("%w: %s 请选择有效的虚拟资产（如限定武器补给券 supply_ticket_limited）", ErrShopInvalid, label)
		}
		r.ItemID = ""
		r.ItemRef = ""
		r.TemplateSnbt = ""
		r.Currency = ""
		r.AmountCents = 0
		r.PlayerXP = 0
		r.PermissionNode = ""
		r.PermissionDurationSeconds = 0
	case "CURRENCY":
		r.Currency = strings.ToUpper(strings.TrimSpace(r.Currency))
		if r.Currency == "" {
			r.Currency = "CREDIT"
		}
		if r.AmountCents <= 0 {
			r.AmountCents = int64(r.Count) * 100
		}
		r.ItemID = ""
		r.ItemRef = ""
		r.TemplateSnbt = ""
		r.AssetKey = ""
		r.PlayerXP = 0
		r.PermissionNode = ""
		r.PermissionDurationSeconds = 0
	case "PLAYER_XP":
		if r.PlayerXP <= 0 {
			r.PlayerXP = r.Count
		}
		r.ItemID = ""
		r.ItemRef = ""
		r.TemplateSnbt = ""
		r.AssetKey = ""
		r.Currency = ""
		r.AmountCents = 0
		r.PermissionNode = ""
		r.PermissionDurationSeconds = 0
	case "PERMISSION":
		r.PermissionNode = strings.TrimSpace(r.PermissionNode)
		if !shopPermNodeRe.MatchString(r.PermissionNode) {
			return r, fmt.Errorf("%w: %s 权限节点无效", ErrShopInvalid, label)
		}
		if r.PermissionDurationSeconds < 0 {
			r.PermissionDurationSeconds = 0
		}
		r.ItemID = ""
		r.ItemRef = ""
		r.TemplateSnbt = ""
		r.AssetKey = ""
		r.Currency = ""
		r.AmountCents = 0
		r.PlayerXP = 0
	}
	return r, nil
}

func validateShopOffers(offers []ShopOffer, defaultChannel, defaultCurrency string, seen map[string]bool, models ...ShopCatalogTemplate) ([]ShopOffer, error) {
	if len(offers) > 256 {
		return nil, fmt.Errorf("%w: 货架商品数量超过上限 256", ErrShopInvalid)
	}
	out := make([]ShopOffer, 0, len(offers))
	for i, o := range offers {
		o.ID = strings.ToLower(strings.TrimSpace(o.ID))
		if o.ID == "" {
			o.ID = fmt.Sprintf("%s.%d", defaultChannel, i)
		}
		if !shopOfferIDRe.MatchString(o.ID) {
			return nil, fmt.Errorf("%w: 商品 ID 无效 (%s)", ErrShopInvalid, o.ID)
		}
		if seen[o.ID] {
			return nil, fmt.Errorf("%w: 商品 ID 重复 (%s)", ErrShopInvalid, o.ID)
		}
		seen[o.ID] = true
		o.Name = strings.TrimSpace(o.Name)
		if o.Name == "" || len([]rune(o.Name)) > 80 {
			return nil, fmt.Errorf("%w: 商品 %s 名称无效", ErrShopInvalid, o.ID)
		}
		o.Channel = strings.TrimSpace(o.Channel)
		if o.Channel == "" {
			o.Channel = defaultChannel
		}
		o.Currency = strings.TrimSpace(o.Currency)
		if o.Currency == "" {
			o.Currency = defaultCurrency
		}
		if err := validateWarzoneOffer(o, defaultChannel, models...); err != nil {
			return nil, err
		}
		if o.Price < 0 || o.Price > 100_000_000 {
			return nil, fmt.Errorf("%w: 商品 %s 价格超出范围", ErrShopInvalid, o.ID)
		}
		if o.OldPrice < 0 || o.OldPrice > 100_000_000 {
			return nil, fmt.Errorf("%w: 商品 %s 原价超出范围", ErrShopInvalid, o.ID)
		}
		if o.Quantity < 1 || o.Quantity > 999999 {
			o.Quantity = 1
		}
		if o.BonusQuantity < 0 || o.BonusQuantity > 999999 {
			o.BonusQuantity = 0
		}
		if o.Stock < -1 || o.Stock > 99999 {
			return nil, fmt.Errorf("%w: 商品 %s 库存超出范围", ErrShopInvalid, o.ID)
		}
		o.Cycle = strings.ToLower(strings.TrimSpace(o.Cycle))
		if !shopValidCycles[o.Cycle] {
			if defaultChannel == "credit" {
				o.Cycle = "credit"
			} else if defaultChannel == "quota" {
				o.Cycle = "month"
			} else {
				o.Cycle = "once"
			}
		}
		if o.TimerDays < 0 || o.TimerDays > 3650 {
			o.TimerDays = 0
		}
		if o.EndsAt < 0 {
			o.EndsAt = 0
		}
		if o.Rarity < 1 || o.Rarity > 6 {
			o.Rarity = 4
		}
		o.Icon = strings.TrimSpace(o.Icon)
		o.Kind = strings.ToUpper(strings.TrimSpace(o.Kind))
		if o.Kind == "" {
			o.Kind = "ITEM_TEMPLATE"
		}
		if !shopValidKinds[o.Kind] {
			return nil, fmt.Errorf("%w: 商品 %s 交付类型无效 (%s)", ErrShopInvalid, o.ID, o.Kind)
		}
		o.DeliveryMode = strings.ToUpper(strings.TrimSpace(o.DeliveryMode))
		if !shopValidDeliveries[o.DeliveryMode] {
			if o.Kind == "CURRENCY" {
				o.DeliveryMode = "MAIL"
			} else {
				o.DeliveryMode = "INVENTORY"
			}
		}
		if len(o.Rewards) > 0 {
			cleanRewards := make([]ShopRewardSpec, 0, len(o.Rewards))
			for idx, rw := range o.Rewards {
				cleanRw, err := validateShopRewardSpec(rw, fmt.Sprintf("%s.rewards[%d]", o.ID, idx))
				if err != nil {
					return nil, err
				}
				cleanRewards = append(cleanRewards, cleanRw)
			}
			o.Rewards = cleanRewards
		} else {
			// Ensure single-reward offer fields are valid
			spec := ShopRewardSpec{
				Kind:                      o.Kind,
				Name:                      o.Name,
				Icon:                      o.Icon,
				Rarity:                    o.Rarity,
				Count:                     o.Quantity,
				ItemID:                    o.ItemID,
				ItemRef:                   o.ItemRef,
				TemplateSnbt:              o.TemplateSnbt,
				AssetKey:                  o.AssetKey,
				Currency:                  o.RewardCurrency,
				AmountCents:               o.AmountCents,
				PlayerXP:                  o.PlayerXP,
				PermissionNode:            o.PermissionNode,
				PermissionDurationSeconds: o.PermissionDurationSeconds,
				DeliveryMode:              o.DeliveryMode,
			}
			cleanSpec, err := validateShopRewardSpec(spec, o.ID)
			if err != nil {
				return nil, err
			}
			o.Kind = cleanSpec.Kind
			o.ItemID = cleanSpec.ItemID
			o.ItemRef = cleanSpec.ItemRef
			o.TemplateSnbt = cleanSpec.TemplateSnbt
			o.AssetKey = cleanSpec.AssetKey
			o.RewardCurrency = cleanSpec.Currency
			o.AmountCents = cleanSpec.AmountCents
			o.PlayerXP = cleanSpec.PlayerXP
			o.PermissionNode = cleanSpec.PermissionNode
			o.PermissionDurationSeconds = cleanSpec.PermissionDurationSeconds
			o.DeliveryMode = cleanSpec.DeliveryMode
		}
		out = append(out, o)
	}
	return out, nil
}

func NormalizeAndValidateShopConfig(cfg ShopConfig) (ShopConfig, error) {
	return normalizeShopConfig(cfg, nil)
}

func normalizeShopConfig(cfg ShopConfig, models []ShopCatalogTemplate) (ShopConfig, error) {
	def := NewDefaultShopConfig()
	cfg.SchemaVersion = ShopSchemaVersion

	// Preserve canonical tab order.
	tabByKey := map[string]ShopTabConfig{}
	for _, t := range cfg.Tabs {
		k := strings.ToLower(strings.TrimSpace(t.Key))
		if k != "" {
			tabByKey[k] = t
		}
	}
	cleanTabs := make([]ShopTabConfig, 0, len(shopValidTabKeys))
	visibleTabs := 0
	for _, dt := range def.Tabs {
		t, ok := tabByKey[dt.Key]
		if !ok {
			t = dt
		}
		t.Key = dt.Key
		t.Label = strings.TrimSpace(t.Label)
		if t.Label == "" || len([]rune(t.Label)) > 24 {
			t.Label = dt.Label
		}
		if t.Key == "credit" {
			// Permanently disable legacy claim & help buttons on Team Exchange per product spec
			t.ShowClaimButton = false
			t.ShowHelpButton = false
		}
		if t.Visible {
			visibleTabs++
		}
		cleanTabs = append(cleanTabs, t)
	}
	if visibleTabs == 0 {
		return cfg, fmt.Errorf("%w: 至少需要保持一个顶部栏位对玩家可见", ErrShopInvalid)
	}
	cfg.Tabs = cleanTabs

	// Normalize 10 featured slots
	featByKey := map[string]ShopFeaturedItem{}
	for _, f := range cfg.FeaturedItems {
		featByKey[strings.TrimSpace(f.Key)] = f
	}
	cleanFeats := make([]ShopFeaturedItem, 0, len(def.FeaturedItems))
	for _, df := range def.FeaturedItems {
		f, ok := featByKey[df.Key]
		if !ok {
			f = df
		}
		f.Index = df.Index
		f.Key = df.Key
		f.Label = strings.TrimSpace(f.Label)
		if f.Label == "" || len([]rune(f.Label)) > 32 {
			f.Label = df.Label
		}
		if f.OfferID == "" && df.OfferID != "" {
			f.OfferID = df.OfferID
		}
		if f.Action == "" && df.Action != "" {
			f.Action = df.Action
		}
		cleanFeats = append(cleanFeats, f)
	}
	cfg.FeaturedItems = cleanFeats

	// Monthly pass validation
	m := cfg.Monthly
	if strings.TrimSpace(m.OfferID) == "" {
		m.OfferID = "featured.monthly"
	}
	m.Name = strings.TrimSpace(m.Name)
	if m.Name == "" || len([]rune(m.Name)) > 40 {
		m.Name = def.Monthly.Name
	}
	m.Subtitle = strings.TrimSpace(m.Subtitle)
	if m.PriceCents < 0 || m.PriceCents > 100_000_000 {
		return cfg, fmt.Errorf("%w: 月卡价格超出范围", ErrShopInvalid)
	}
	if m.DurationDays < 1 || m.DurationDays > 365 {
		return cfg, fmt.Errorf("%w: 月卡单次天数必须在 1~365 之间", ErrShopInvalid)
	}
	if m.MaxStackDays < m.DurationDays || m.MaxStackDays > 3650 {
		return cfg, fmt.Errorf("%w: 月卡叠加天数上限必须介于单次天数与 3650 之间", ErrShopInvalid)
	}
	m.LpPermissionNode = strings.TrimSpace(m.LpPermissionNode)
	if m.LpPermissionNode == "" {
		m.LpPermissionNode = DefaultMonthlyLpNode
	}
	if !shopPermNodeRe.MatchString(m.LpPermissionNode) {
		return cfg, fmt.Errorf("%w: 月卡 LuckPerms 权限节点格式无效", ErrShopInvalid)
	}
	if m.DailyResetHour < 0 || m.DailyResetHour > 23 {
		m.DailyResetHour = 7
	}
	// The original dailyResetHour continues to control shop inventory.
	// Older drafts omit the two independent monthly fields.
	if (m.ClaimMode != "" && m.ClaimMode != "MANUAL") || (m.ClaimResetHour != 0 && m.ClaimResetHour != 4) {
		return cfg, ErrShopInvalid
	}
	m.ClaimMode, m.ClaimResetHour = "MANUAL", 4
	if len(m.InstantRewards) > 12 || len(m.DailyRewards) == 0 || len(m.DailyRewards) > 6 {
		return cfg, fmt.Errorf("%w: 月卡每日奖励需配置 1~6 项，立得奖励不超过 12 项", ErrShopInvalid)
	}
	cleanInstant := make([]ShopRewardSpec, 0, len(m.InstantRewards))
	for i, rw := range m.InstantRewards {
		c, err := validateShopRewardSpec(rw, fmt.Sprintf("monthly.instant[%d]", i))
		if err != nil {
			return cfg, err
		}
		cleanInstant = append(cleanInstant, c)
	}
	m.InstantRewards = cleanInstant
	cleanDaily := make([]ShopRewardSpec, 0, len(m.DailyRewards))
	for i, rw := range m.DailyRewards {
		c, err := validateShopRewardSpec(rw, fmt.Sprintf("monthly.daily[%d]", i))
		if err != nil {
			return cfg, err
		}
		cleanDaily = append(cleanDaily, c)
	}
	m.DailyRewards = cleanDaily
	cleanRules := make([]string, 0, len(m.Rules))
	for _, rule := range m.Rules {
		s := strings.TrimSpace(rule)
		if s != "" {
			cleanRules = append(cleanRules, s)
		}
	}
	if len(cleanRules) == 0 {
		cleanRules = def.Monthly.Rules
	}
	m.Rules = cleanRules
	cfg.Monthly = m

	if strings.EqualFold(strings.TrimSpace(cfg.Quota.CurrencyKey), WarzonePoints) {
		return cfg, fmt.Errorf("%w: 武库配额不能使用战区点数账户", ErrShopInvalid)
	}
	// Quota tab config
	if strings.TrimSpace(cfg.Quota.CurrencyKey) == "" {
		cfg.Quota.CurrencyKey = DefaultQuotaAssetKey
	}
	if strings.TrimSpace(cfg.Quota.CurrencyName) == "" {
		cfg.Quota.CurrencyName = "武库配额"
	}
	if strings.TrimSpace(cfg.Quota.CurrencyIcon) == "" {
		cfg.Quota.CurrencyIcon = "item-item_gachabyproducts_weapongold.png"
	}
	if len(cfg.Quota.SubTabs) == 0 {
		cfg.Quota.SubTabs = def.Quota.SubTabs
	}
	// Sync quota hideSubTabs with tab flag
	for i := range cfg.Tabs {
		if cfg.Tabs[i].Key == "quota" {
			cfg.Tabs[i].HideSubTabs = cfg.Quota.HideSubTabs
		}
	}

	// Team exchange
	cfg.TeamExchange.ShowClaimButton = false
	cfg.TeamExchange.ShowHelpButton = false
	if cfg.TeamExchange.RefreshCostCents < 0 || cfg.TeamExchange.RefreshCostCents > 100_000_000 {
		return cfg, fmt.Errorf("%w: 团队交易所刷新费用超出范围", ErrShopInvalid)
	}
	if cfg.TeamExchange.RefreshLimit < 0 || cfg.TeamExchange.RefreshLimit > 100 {
		return cfg, fmt.Errorf("%w: 团队交易所刷新次数超出范围", ErrShopInvalid)
	}
	if len(cfg.Packages.SubTabs) == 0 {
		cfg.Packages.SubTabs = def.Packages.SubTabs
	}

	// Validate offers across all channels with globally unique offer IDs
	seen := map[string]bool{m.OfferID: true}
	var err error
	if cfg.Quota.Offers, err = validateShopOffers(cfg.Quota.Offers, "quota", cfg.Quota.CurrencyKey, seen); err != nil {
		return cfg, err
	}
	if cfg.TeamExchange.Offers, err = validateShopOffers(cfg.TeamExchange.Offers, "credit", "credit", seen); err != nil {
		return cfg, err
	}
	if cfg.Gems.Offers, err = validateShopOffers(cfg.Gems.Offers, "gem", "credit", seen); err != nil {
		return cfg, err
	}
	if cfg.Packages.Offers, err = validateShopOffers(cfg.Packages.Offers, "package", "credit", seen); err != nil {
		return cfg, err
	}
	if cfg.Warzone.Offers, err = validateShopOffers(cfg.Warzone.Offers, "warzone", WarzonePoints, seen, models...); err != nil {
		return cfg, err
	}
	if cfg.WeaponShop.Offers, err = validateShopOffers(cfg.WeaponShop.Offers, "weapon", "credit", seen); err != nil {
		return cfg, err
	}
	return cfg, nil
}

func shopConfigChecksum(cfg ShopConfig) (string, []byte, error) {
	raw, err := json.Marshal(cfg)
	if err != nil {
		return "", nil, err
	}
	return Digest(raw), raw, nil
}

func (s *Store) ensureShopInitialized(ctx context.Context) error {
	var count int
	if err := s.DB.QueryRowContext(ctx, "SELECT COUNT(*) FROM liveops_shop_config WHERE config_id=?", ShopConfigSingletonID).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}
	def, err := NormalizeAndValidateShopConfig(NewDefaultShopConfig())
	if err != nil {
		return err
	}
	checksum, rawCfg, err := shopConfigChecksum(def)
	if err != nil {
		return err
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// Re-check inside tx
	if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM liveops_shop_config WHERE config_id=? FOR UPDATE", ShopConfigSingletonID).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}
	now := time.Now().UTC()
	res, err := tx.ExecContext(ctx,
		"INSERT INTO liveops_shop_revisions (bundle_json, checksum, published_by, changelog, published_at) VALUES (?,?,?,?,?)",
		string(rawCfg), checksum, "system_seed", "初始采购中心 LiveOps 配置（仅开放精选月卡与武库配额交易）", now)
	if err != nil {
		return err
	}
	revID, err := res.LastInsertId()
	if err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx,
		"INSERT INTO liveops_shop_config (config_id, schema_version, draft_json, published_revision, updated_by, updated_at, created_at) VALUES (?,?,?,?,?,?,?)",
		ShopConfigSingletonID, ShopSchemaVersion, string(rawCfg), revID, "system_seed", now, now); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) LatestShopRevisionHead(ctx context.Context) (ShopRevisionHead, error) {
	if err := s.ensureShopInitialized(ctx); err != nil {
		return ShopRevisionHead{}, err
	}
	var head ShopRevisionHead
	err := s.DB.QueryRowContext(ctx,
		"SELECT revision, checksum FROM liveops_shop_revisions ORDER BY revision DESC LIMIT 1").
		Scan(&head.Revision, &head.Checksum)
	if errors.Is(err, sql.ErrNoRows) {
		return ShopRevisionHead{}, nil
	}
	return head, err
}

func (s *Store) LatestShopBundle(ctx context.Context) (ShopBundle, error) {
	if err := s.ensureShopInitialized(ctx); err != nil {
		return ShopBundle{}, err
	}
	var rev int64
	var checksum, raw string
	err := s.DB.QueryRowContext(ctx,
		"SELECT revision, checksum, bundle_json FROM liveops_shop_revisions ORDER BY revision DESC LIMIT 1").
		Scan(&rev, &checksum, &raw)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ShopBundle{}, ErrShopNotFound
		}
		return ShopBundle{}, err
	}
	var cfg ShopConfig
	if err := json.Unmarshal([]byte(raw), &cfg); err != nil {
		return ShopBundle{}, err
	}
	return ShopBundle{Revision: rev, Checksum: checksum, Config: cfg}, nil
}

func (s *Store) GetShopAdminState(ctx context.Context) (ShopAdminState, error) {
	if err := s.ensureShopInitialized(ctx); err != nil {
		return ShopAdminState{}, err
	}
	var draftRaw, updatedBy string
	var publishedRev int64
	var updatedAt time.Time
	err := s.DB.QueryRowContext(ctx,
		"SELECT draft_json, published_revision, updated_by, updated_at FROM liveops_shop_config WHERE config_id=?",
		ShopConfigSingletonID).Scan(&draftRaw, &publishedRev, &updatedBy, &updatedAt)
	if err != nil {
		return ShopAdminState{}, err
	}
	var draft ShopConfig
	if err := json.Unmarshal([]byte(draftRaw), &draft); err != nil {
		return ShopAdminState{}, err
	}
	published, err := s.LatestShopBundle(ctx)
	if err != nil {
		return ShopAdminState{}, err
	}
	draftSum, _, _ := shopConfigChecksum(draft)
	revs, err := s.ListShopRevisions(ctx, 20)
	if err != nil {
		return ShopAdminState{}, err
	}
	audits, err := s.ListShopAuditLogs(ctx, 30)
	if err != nil {
		return ShopAdminState{}, err
	}
	grants, err := s.ListShopMonthlyGrants(ctx, "", 30)
	if err != nil {
		return ShopAdminState{}, err
	}
	return ShopAdminState{
		Draft:            draft,
		Published:        published,
		LatestHead:       ShopRevisionHead{Revision: published.Revision, Checksum: published.Checksum},
		HasUnpublished:   draftSum != published.Checksum,
		UpdatedBy:        updatedBy,
		UpdatedAt:        updatedAt,
		Revisions:        revs,
		AuditLogs:        audits,
		RecentGrants:     grants,
		OfficialCatalog:  append(DefaultShopOfficialCatalog(), s.shopModels...),
		LpPermissionNode: draft.Monthly.LpPermissionNode,
	}, nil
}

func (s *Store) SaveShopDraft(ctx context.Context, actorID string, cfg ShopConfig) (ShopConfig, error) {
	if err := s.ensureShopInitialized(ctx); err != nil {
		return cfg, err
	}
	clean, err := normalizeShopConfig(cfg, s.shopModels)
	if err != nil {
		return clean, err
	}
	checksum, raw, err := shopConfigChecksum(clean)
	if err != nil {
		return clean, err
	}
	now := time.Now().UTC()
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return clean, err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx,
		"UPDATE liveops_shop_config SET schema_version=?, draft_json=?, updated_by=?, updated_at=? WHERE config_id=?",
		ShopSchemaVersion, string(raw), actorID, now, ShopConfigSingletonID); err != nil {
		return clean, err
	}
	detail, _ := json.Marshal(map[string]any{"checksum": checksum[:16], "quotaOffers": len(clean.Quota.Offers)})
	_, _ = tx.ExecContext(ctx,
		"INSERT INTO liveops_shop_audit_logs (operator_id, action, revision, detail_json, created_at) VALUES (?,?,?,?,?)",
		actorID, "SAVE_DRAFT", 0, string(detail), now)
	if err := tx.Commit(); err != nil {
		return clean, err
	}
	return clean, nil
}

func (s *Store) PublishShopConfig(ctx context.Context, actorID, changelog string) (ShopBundle, error) {
	if err := s.ensureShopInitialized(ctx); err != nil {
		return ShopBundle{}, err
	}
	changelog = strings.TrimSpace(changelog)
	if changelog == "" {
		changelog = "发布采购中心 LiveOps 配置"
	}
	if len([]rune(changelog)) > 240 {
		changelog = string([]rune(changelog)[:240])
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return ShopBundle{}, err
	}
	defer tx.Rollback()

	var draftRaw string
	if err := tx.QueryRowContext(ctx,
		"SELECT draft_json FROM liveops_shop_config WHERE config_id=? FOR UPDATE", ShopConfigSingletonID).
		Scan(&draftRaw); err != nil {
		return ShopBundle{}, err
	}
	var cfg ShopConfig
	if err := json.Unmarshal([]byte(draftRaw), &cfg); err != nil {
		return ShopBundle{}, err
	}
	clean, err := normalizeShopConfig(cfg, s.shopModels)
	if err != nil {
		return ShopBundle{}, err
	}
	checksum, raw, err := shopConfigChecksum(clean)
	if err != nil {
		return ShopBundle{}, err
	}
	now := time.Now().UTC()
	res, err := tx.ExecContext(ctx,
		"INSERT INTO liveops_shop_revisions (bundle_json, checksum, published_by, changelog, published_at) VALUES (?,?,?,?,?)",
		string(raw), checksum, actorID, changelog, now)
	if err != nil {
		return ShopBundle{}, err
	}
	revID, err := res.LastInsertId()
	if err != nil {
		return ShopBundle{}, err
	}
	if _, err := tx.ExecContext(ctx,
		"UPDATE liveops_shop_config SET draft_json=?, published_revision=?, updated_by=?, updated_at=? WHERE config_id=?",
		string(raw), revID, actorID, now, ShopConfigSingletonID); err != nil {
		return ShopBundle{}, err
	}
	detail, _ := json.Marshal(map[string]any{"changelog": changelog, "checksum": checksum[:16]})
	_, _ = tx.ExecContext(ctx,
		"INSERT INTO liveops_shop_audit_logs (operator_id, action, revision, detail_json, created_at) VALUES (?,?,?,?,?)",
		actorID, "PUBLISH", revID, string(detail), now)
	if err := tx.Commit(); err != nil {
		return ShopBundle{}, err
	}
	return ShopBundle{Revision: revID, Checksum: checksum, Config: clean}, nil
}

func (s *Store) RollbackShopRevision(ctx context.Context, actorID string, targetRevision int64) (ShopBundle, error) {
	if targetRevision < 1 {
		return ShopBundle{}, ErrShopInvalid
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return ShopBundle{}, err
	}
	defer tx.Rollback()

	var raw, checksum string
	err = tx.QueryRowContext(ctx,
		"SELECT bundle_json, checksum FROM liveops_shop_revisions WHERE revision=?", targetRevision).
		Scan(&raw, &checksum)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ShopBundle{}, ErrShopNotFound
		}
		return ShopBundle{}, err
	}
	var cfg ShopConfig
	if err := json.Unmarshal([]byte(raw), &cfg); err != nil {
		return ShopBundle{}, err
	}
	now := time.Now().UTC()
	changelog := fmt.Sprintf("回滚至版本 #%d", targetRevision)
	res, err := tx.ExecContext(ctx,
		"INSERT INTO liveops_shop_revisions (bundle_json, checksum, published_by, changelog, published_at) VALUES (?,?,?,?,?)",
		raw, checksum, actorID, changelog, now)
	if err != nil {
		return ShopBundle{}, err
	}
	newRev, err := res.LastInsertId()
	if err != nil {
		return ShopBundle{}, err
	}
	if _, err := tx.ExecContext(ctx,
		"UPDATE liveops_shop_config SET draft_json=?, published_revision=?, updated_by=?, updated_at=? WHERE config_id=?",
		raw, newRev, actorID, now, ShopConfigSingletonID); err != nil {
		return ShopBundle{}, err
	}
	detail, _ := json.Marshal(map[string]any{"rolledBackTo": targetRevision, "newRevision": newRev})
	_, _ = tx.ExecContext(ctx,
		"INSERT INTO liveops_shop_audit_logs (operator_id, action, revision, detail_json, created_at) VALUES (?,?,?,?,?)",
		actorID, "ROLLBACK", newRev, string(detail), now)
	if err := tx.Commit(); err != nil {
		return ShopBundle{}, err
	}
	return ShopBundle{Revision: newRev, Checksum: checksum, Config: cfg}, nil
}

func (s *Store) ListShopRevisions(ctx context.Context, limit int) ([]ShopRevisionRow, error) {
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	rows, err := s.DB.QueryContext(ctx,
		"SELECT revision, checksum, published_by, changelog, published_at FROM liveops_shop_revisions ORDER BY revision DESC LIMIT ?", limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]ShopRevisionRow, 0)
	for rows.Next() {
		var row ShopRevisionRow
		if err := rows.Scan(&row.Revision, &row.Checksum, &row.PublishedBy, &row.Changelog, &row.PublishedAt); err != nil {
			return nil, err
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

func (s *Store) ListShopAuditLogs(ctx context.Context, limit int) ([]ShopAuditRow, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	rows, err := s.DB.QueryContext(ctx,
		"SELECT id, operator_id, action, revision, detail_json, created_at FROM liveops_shop_audit_logs ORDER BY id DESC LIMIT ?", limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]ShopAuditRow, 0)
	for rows.Next() {
		var row ShopAuditRow
		var raw string
		if err := rows.Scan(&row.ID, &row.OperatorID, &row.Action, &row.Revision, &raw, &row.CreatedAt); err != nil {
			return nil, err
		}
		row.Detail = json.RawMessage(raw)
		out = append(out, row)
	}
	return out, rows.Err()
}

func (s *Store) UpsertShopBagSnapshot(ctx context.Context, operatorUUID, operatorName, nodeID string, slots []PassBagSlot, ttl time.Duration) error {
	raw, err := json.Marshal(slots)
	if err != nil {
		return err
	}
	now := time.Now().UTC()
	exp := now.Add(ttl)
	_, err = s.DB.ExecContext(ctx,
		`INSERT INTO liveops_shop_bag_snapshots (operator_uuid, operator_name, node_id, items_json, expires_at, updated_at)
		 VALUES (?,?,?,?,?,?)
		 ON DUPLICATE KEY UPDATE operator_name=VALUES(operator_name), node_id=VALUES(node_id), items_json=VALUES(items_json), expires_at=VALUES(expires_at), updated_at=VALUES(updated_at)`,
		strings.ToLower(strings.TrimSpace(operatorUUID)), strings.TrimSpace(operatorName), strings.TrimSpace(nodeID), string(raw), exp, now)
	return err
}

func (s *Store) GetShopBagSnapshot(ctx context.Context, operatorUUID string) (PassBagSnapshot, error) {
	var snap PassBagSnapshot
	var raw string
	err := s.DB.QueryRowContext(ctx,
		"SELECT operator_uuid, operator_name, node_id, items_json, expires_at, updated_at FROM liveops_shop_bag_snapshots WHERE operator_uuid=? AND expires_at > UTC_TIMESTAMP(6)",
		strings.ToLower(strings.TrimSpace(operatorUUID))).
		Scan(&snap.OperatorUUID, &snap.OperatorName, &snap.NodeID, &raw, &snap.ExpiresAt, &snap.UpdatedAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return snap, ErrShopNotFound
		}
		return snap, err
	}
	if err := json.Unmarshal([]byte(raw), &snap.Slots); err != nil {
		return snap, err
	}
	return snap, nil
}

// --- Shared Cross-Server Armory Quota Ledger (weapon_chip_credit) ---

func (s *Store) GetQuotaBalance(ctx context.Context, playerUUID, assetKey string) (QuotaAccount, error) {
	playerUUID = strings.ToLower(strings.TrimSpace(playerUUID))
	assetKey = strings.ToLower(strings.TrimSpace(assetKey))
	if assetKey == "" {
		assetKey = DefaultQuotaAssetKey
	}
	var acct QuotaAccount
	acct.PlayerUUID = playerUUID
	acct.AssetKey = assetKey
	err := s.DB.QueryRowContext(ctx,
		"SELECT balance, lifetime_earned, lifetime_spent, updated_at FROM liveops_quota_accounts WHERE player_uuid=? AND asset_key=?",
		playerUUID, assetKey).Scan(&acct.Balance, &acct.LifetimeEarned, &acct.LifetimeSpent, &acct.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return acct, nil
	}
	return acct, err
}

func (s *Store) MutateQuota(ctx context.Context, entryID, playerUUID, assetKey string, delta int64, source, reason, operatorID, nodeID string) (QuotaAccount, bool, error) {
	entryID = strings.TrimSpace(entryID)
	playerUUID = strings.ToLower(strings.TrimSpace(playerUUID))
	assetKey = strings.ToLower(strings.TrimSpace(assetKey))
	if assetKey == "" {
		assetKey = DefaultQuotaAssetKey
	}
	if len(entryID) < 4 || len(entryID) > 96 || delta == 0 || !shopAssetKeyRe.MatchString(assetKey) {
		return QuotaAccount{}, false, fmt.Errorf("%w: 配额流水参数无效", ErrShopInvalid)
	}
	if len([]rune(reason)) > 240 {
		reason = string([]rune(reason)[:240])
	}

	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return QuotaAccount{}, false, err
	}
	defer tx.Rollback()

	acct, replay, err := mutateQuotaTx(ctx, tx, entryID, playerUUID, assetKey, delta, source, reason, operatorID, nodeID)
	if err != nil || replay {
		return acct, replay, err
	}
	if err := tx.Commit(); err != nil {
		return QuotaAccount{}, false, err
	}
	return acct, false, nil
}

// Supply calls this inside the ticket debit transaction. Only the caller commits.
func mutateQuotaTx(ctx context.Context, tx *sql.Tx, entryID, playerUUID, assetKey string, delta int64, source, reason, operatorID, nodeID string) (QuotaAccount, bool, error) {
	// Idempotency check
	var existingDelta, existingAfter int64
	var existingPlayer, existingAsset string
	err := tx.QueryRowContext(ctx,
		"SELECT player_uuid, asset_key, delta, balance_after FROM liveops_quota_ledger WHERE entry_id=?",
		entryID).Scan(&existingPlayer, &existingAsset, &existingDelta, &existingAfter)
	if err == nil {
		if existingPlayer != playerUUID || existingAsset != assetKey || existingDelta != delta {
			return QuotaAccount{}, false, fmt.Errorf("%w: 幂等流水号冲突 (%s)", ErrShopInvalid, entryID)
		}
		acct, readErr := readQuotaAccountTx(ctx, tx, playerUUID, assetKey)
		if readErr != nil {
			acct = QuotaAccount{PlayerUUID: playerUUID, AssetKey: assetKey, Balance: existingAfter}
		}
		return acct, true, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return QuotaAccount{}, false, err
	}

	now := time.Now().UTC()
	if _, err := tx.ExecContext(ctx,
		`INSERT IGNORE INTO liveops_quota_accounts (player_uuid, asset_key, balance, lifetime_earned, lifetime_spent, updated_at)
		 VALUES (?,?,0,0,0,?)`,
		playerUUID, assetKey, now); err != nil {
		return QuotaAccount{}, false, err
	}

	var acct QuotaAccount
	acct.PlayerUUID = playerUUID
	acct.AssetKey = assetKey
	if err := tx.QueryRowContext(ctx,
		"SELECT balance, lifetime_earned, lifetime_spent, updated_at FROM liveops_quota_accounts WHERE player_uuid=? AND asset_key=? FOR UPDATE",
		playerUUID, assetKey).Scan(&acct.Balance, &acct.LifetimeEarned, &acct.LifetimeSpent, &acct.UpdatedAt); err != nil {
		return QuotaAccount{}, false, err
	}

	next := acct.Balance + delta
	if next < 0 {
		return acct, false, fmt.Errorf("%w: 当前可用 %d，需要 %d", ErrQuotaInsufficient, acct.Balance, -delta)
	}
	if delta > 0 {
		acct.LifetimeEarned += delta
	} else {
		acct.LifetimeSpent += -delta
	}
	acct.Balance = next
	acct.UpdatedAt = now

	if _, err := tx.ExecContext(ctx,
		"UPDATE liveops_quota_accounts SET balance=?, lifetime_earned=?, lifetime_spent=?, updated_at=? WHERE player_uuid=? AND asset_key=?",
		acct.Balance, acct.LifetimeEarned, acct.LifetimeSpent, now, playerUUID, assetKey); err != nil {
		return QuotaAccount{}, false, err
	}
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO liveops_quota_ledger (entry_id, player_uuid, asset_key, delta, balance_after, source, reason, operator_id, node_id, created_at)
		 VALUES (?,?,?,?,?,?,?,?,?,?)`,
		entryID, playerUUID, assetKey, delta, acct.Balance, source, reason, operatorID, nodeID, now); err != nil {
		return QuotaAccount{}, false, err
	}
	return acct, false, nil
}

func readQuotaAccountTx(ctx context.Context, tx *sql.Tx, playerUUID, assetKey string) (QuotaAccount, error) {
	var acct QuotaAccount
	acct.PlayerUUID = playerUUID
	acct.AssetKey = assetKey
	err := tx.QueryRowContext(ctx,
		"SELECT balance, lifetime_earned, lifetime_spent, updated_at FROM liveops_quota_accounts WHERE player_uuid=? AND asset_key=?",
		playerUUID, assetKey).Scan(&acct.Balance, &acct.LifetimeEarned, &acct.LifetimeSpent, &acct.UpdatedAt)
	return acct, err
}

func (s *Store) ListQuotaAccounts(ctx context.Context, assetKey, playerUUID string, limit int) ([]QuotaAccount, error) {
	if assetKey == "" {
		assetKey = DefaultQuotaAssetKey
	}
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	var rows *sql.Rows
	var err error
	if playerUUID != "" {
		rows, err = s.DB.QueryContext(ctx,
			"SELECT player_uuid, asset_key, balance, lifetime_earned, lifetime_spent, updated_at FROM liveops_quota_accounts WHERE asset_key=? AND player_uuid=? ORDER BY updated_at DESC LIMIT ?",
			assetKey, strings.ToLower(strings.TrimSpace(playerUUID)), limit)
	} else {
		rows, err = s.DB.QueryContext(ctx,
			"SELECT player_uuid, asset_key, balance, lifetime_earned, lifetime_spent, updated_at FROM liveops_quota_accounts WHERE asset_key=? ORDER BY updated_at DESC LIMIT ?",
			assetKey, limit)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]QuotaAccount, 0)
	for rows.Next() {
		var a QuotaAccount
		if err := rows.Scan(&a.PlayerUUID, &a.AssetKey, &a.Balance, &a.LifetimeEarned, &a.LifetimeSpent, &a.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

// --- Multi-Channel Monthly Pass Grant Queue (Web Admin / Activity API / Offline Players) ---

func (s *Store) CreateShopMonthlyGrant(ctx context.Context, grant ShopMonthlyGrant) (ShopMonthlyGrant, bool, error) {
	grant.GrantID = strings.TrimSpace(grant.GrantID)
	if grant.GrantID == "" {
		grant.GrantID = ID("mgrant_")
	}
	if len(grant.GrantID) > 96 {
		return grant, false, fmt.Errorf("%w: 发放幂等键过长", ErrShopInvalid)
	}
	grant.PlayerUUID = strings.ToLower(strings.TrimSpace(grant.PlayerUUID))
	grant.PlayerName = strings.TrimSpace(grant.PlayerName)
	if grant.Days < 1 || grant.Days > 365 {
		return grant, false, fmt.Errorf("%w: 单次发放天数必须在 1~365 之间", ErrShopInvalid)
	}
	if grant.Source == "" {
		grant.Source = "ADMIN_WEB"
	}
	if len([]rune(grant.Reason)) > 240 {
		grant.Reason = string([]rune(grant.Reason)[:240])
	}
	grant.Status = "PENDING"
	now := time.Now().UTC()
	grant.CreatedAt = now

	_, err := s.DB.ExecContext(ctx,
		`INSERT INTO liveops_shop_monthly_grants
		 (grant_id, player_uuid, player_name, days, include_instant, source, reason, operator_id, status, applied_node, applied_days, result_note, created_at)
		 VALUES (?,?,?,?,?,?,?,?, 'PENDING', '', 0, '', ?)`,
		grant.GrantID, grant.PlayerUUID, grant.PlayerName, grant.Days, grant.IncludeInstant, grant.Source, grant.Reason, grant.OperatorID, now)
	if err != nil {
		if duplicate(err) {
			existing, getErr := s.GetShopMonthlyGrant(ctx, grant.GrantID)
			if getErr == nil {
				return existing, true, nil
			}
		}
		return grant, false, err
	}
	detail, _ := json.Marshal(map[string]any{
		"grantId":        grant.GrantID,
		"playerUuid":     grant.PlayerUUID,
		"playerName":     grant.PlayerName,
		"days":           grant.Days,
		"includeInstant": grant.IncludeInstant,
		"source":         grant.Source,
		"reason":         grant.Reason,
	})
	_, _ = s.DB.ExecContext(ctx,
		"INSERT INTO liveops_shop_audit_logs (operator_id, action, revision, detail_json, created_at) VALUES (?,?,?,?,?)",
		grant.OperatorID, "MONTHLY_GRANT", 0, string(detail), now)
	return grant, false, nil
}

func (s *Store) GetShopMonthlyGrant(ctx context.Context, grantID string) (ShopMonthlyGrant, error) {
	var g ShopMonthlyGrant
	var appliedAt sql.NullTime
	err := s.DB.QueryRowContext(ctx,
		`SELECT grant_id, player_uuid, player_name, days, include_instant, source, reason, operator_id,
		        status, applied_node, applied_days, result_note, created_at, applied_at
		 FROM liveops_shop_monthly_grants WHERE grant_id=?`, grantID).
		Scan(&g.GrantID, &g.PlayerUUID, &g.PlayerName, &g.Days, &g.IncludeInstant, &g.Source, &g.Reason,
			&g.OperatorID, &g.Status, &g.AppliedNode, &g.AppliedDays, &g.ResultNote, &g.CreatedAt, &appliedAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return g, ErrShopNotFound
		}
		return g, err
	}
	if appliedAt.Valid {
		t := appliedAt.Time
		g.AppliedAt = &t
	}
	return g, nil
}

func (s *Store) ListPendingShopMonthlyGrants(ctx context.Context, playerUUID string, limit int) ([]ShopMonthlyGrant, error) {
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	rows, err := s.DB.QueryContext(ctx,
		`SELECT grant_id, player_uuid, player_name, days, include_instant, source, reason, operator_id,
		        status, applied_node, applied_days, result_note, created_at, applied_at
		 FROM liveops_shop_monthly_grants
		 WHERE player_uuid=? AND status='PENDING'
		 ORDER BY created_at ASC LIMIT ?`,
		strings.ToLower(strings.TrimSpace(playerUUID)), limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanShopMonthlyGrants(rows)
}

func (s *Store) AckShopMonthlyGrant(ctx context.Context, grantID, playerUUID, nodeID, status string, appliedDays int, note string) (bool, error) {
	status = strings.ToUpper(strings.TrimSpace(status))
	if status != "APPLIED" && status != "REJECTED_CAP" && status != "REVOKED" {
		return false, fmt.Errorf("%w: 回执状态无效 (%s)", ErrShopInvalid, status)
	}
	if len([]rune(note)) > 240 {
		note = string([]rune(note)[:240])
	}
	res, err := s.DB.ExecContext(ctx,
		`UPDATE liveops_shop_monthly_grants
		 SET status=?, applied_node=?, applied_days=?, result_note=?, applied_at=UTC_TIMESTAMP(6)
		 WHERE grant_id=? AND player_uuid=? AND status='PENDING'`,
		status, strings.TrimSpace(nodeID), appliedDays, note, strings.TrimSpace(grantID), strings.ToLower(strings.TrimSpace(playerUUID)))
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

func (s *Store) ListShopMonthlyGrants(ctx context.Context, playerUUID string, limit int) ([]ShopMonthlyGrant, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	var rows *sql.Rows
	var err error
	if strings.TrimSpace(playerUUID) != "" {
		rows, err = s.DB.QueryContext(ctx,
			`SELECT grant_id, player_uuid, player_name, days, include_instant, source, reason, operator_id,
			        status, applied_node, applied_days, result_note, created_at, applied_at
			 FROM liveops_shop_monthly_grants WHERE player_uuid=? ORDER BY created_at DESC LIMIT ?`,
			strings.ToLower(strings.TrimSpace(playerUUID)), limit)
	} else {
		rows, err = s.DB.QueryContext(ctx,
			`SELECT grant_id, player_uuid, player_name, days, include_instant, source, reason, operator_id,
			        status, applied_node, applied_days, result_note, created_at, applied_at
			 FROM liveops_shop_monthly_grants ORDER BY created_at DESC LIMIT ?`, limit)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanShopMonthlyGrants(rows)
}

func scanShopMonthlyGrants(rows *sql.Rows) ([]ShopMonthlyGrant, error) {
	out := make([]ShopMonthlyGrant, 0)
	for rows.Next() {
		var g ShopMonthlyGrant
		var appliedAt sql.NullTime
		if err := rows.Scan(&g.GrantID, &g.PlayerUUID, &g.PlayerName, &g.Days, &g.IncludeInstant, &g.Source, &g.Reason,
			&g.OperatorID, &g.Status, &g.AppliedNode, &g.AppliedDays, &g.ResultNote, &g.CreatedAt, &appliedAt); err != nil {
			return nil, err
		}
		if appliedAt.Valid {
			t := appliedAt.Time
			g.AppliedAt = &t
		}
		out = append(out, g)
	}
	return out, rows.Err()
}
