import React, { useEffect, useMemo, useState } from "react";
import {
  Plus,
  RefreshCw,
  Rocket,
  RotateCcw,
  Save,
  Copy,
  Trash2,
  ArrowUp,
  ArrowDown,
  Backpack,
  Coins,
  Send,
  SlidersHorizontal,
  History,
  Check,
  Search,
  Sparkles,
  ShieldCheck,
} from "lucide-react";
import { Badge, Button, Empty, Field, Modal, PageHead } from "./components.jsx";
import { id as makeId } from "./format.js";
import { isPackItem, matchesTemplate, filterCatalog } from "./shop-pack.js";
import "./shop-admin.css";

const RARITIES = [
  { value: 1, label: "1★ 灰", color: "#9B9B9B" },
  { value: 2, label: "2★ 绿", color: "#3ECF76" },
  { value: 3, label: "3★ 蓝", color: "#39A4EF" },
  { value: 4, label: "4★ 紫", color: "#9451F8" },
  { value: 5, label: "5★ 金", color: "#FFBA12" },
  { value: 6, label: "6★ 橙红", color: "#FB760C" },
];
const RARITY_COLOR = Object.fromEntries(RARITIES.map((r) => [r.value, r.color]));

const CYCLES = [
  { value: "once", label: "一次性" },
  { value: "day", label: "每日" },
  { value: "week", label: "每周" },
  { value: "month", label: "每月" },
  { value: "credit", label: "随刷新" },
];

const KINDS = [
  { value: "ITEM_TEMPLATE", label: "物品/枪械模板" },
  { value: "VIRTUAL_ASSET", label: "虚拟资产(补给券/配额)" },
  { value: "CURRENCY", label: "信用点货币" },
  { value: "PLAYER_XP", label: "玩家经验" },
  { value: "PERMISSION", label: "LuckPerms 权限" },
];

const KIND_LABELS = Object.fromEntries(KINDS.map((k) => [k.value, k.label]));

const VIRTUAL_ASSETS = [
  {
    assetKey: "supply_ticket_limited",
    name: "限定武器补给券",
    icon: "item-item_ticketgacha_special_single.png",
    rarity: 6,
    defaultCount: 1,
    hint: "限定武器补给池寻访凭证（直入补给账本）",
  },
  {
    assetKey: "supply_ticket_standard",
    name: "常驻武器补给券",
    icon: "item-item_ticketgacha_standard_single.png",
    rarity: 5,
    defaultCount: 1,
    hint: "常驻武器补给池寻访凭证（直入补给账本）",
  },
  {
    assetKey: "weapon_chip_credit",
    name: "武库配额",
    icon: "item-item_gachabyproducts_weapongold.png",
    rarity: 5,
    defaultCount: 50,
    hint: "通行证与采购中心共享武库配额",
  },
];
const VIRTUAL_ASSET_MAP = Object.fromEntries(VIRTUAL_ASSETS.map((v) => [v.assetKey, v]));

function makeVirtualAssetReward(assetKey, customCount) {
  const va = VIRTUAL_ASSET_MAP[assetKey] || VIRTUAL_ASSETS[0];
  return {
    kind: "VIRTUAL_ASSET",
    assetKey: va.assetKey,
    name: va.name,
    icon: va.icon,
    rarity: va.rarity,
    count: Math.max(1, Number(customCount ?? va.defaultCount) || 1),
    deliveryMode: "INVENTORY",
  };
}

function makeRewardFromTemplate(tpl, customCount) {
  const count = Math.max(1, Number(customCount ?? tpl.defaultQty) || 1);
  const kind = tpl.kind || "ITEM_TEMPLATE";
  if (kind === "VIRTUAL_ASSET") {
    return {
      kind: "VIRTUAL_ASSET",
      assetKey: tpl.assetKey || "supply_ticket_limited",
      name: tpl.name || "限定武器补给券",
      icon: tpl.icon || "item-item_ticketgacha_special_single.png",
      rarity: tpl.rarity || 6,
      count,
      deliveryMode: "INVENTORY",
    };
  }
  if (kind === "CURRENCY") {
    return {
      kind: "CURRENCY",
      currency: tpl.currency || "CREDIT",
      amountCents: count * 100,
      name: tpl.name || "信用点",
      icon: tpl.icon || "credit_card.png",
      rarity: tpl.rarity || 5,
      count,
      deliveryMode: tpl.deliveryMode || "MAIL",
    };
  }
  return {
    kind: "ITEM_TEMPLATE",
    itemId: tpl.itemId || "deuterium_materials:blue_iron_ore",
    itemRef: tpl.itemRef || "",
    name: tpl.name || "蓝铁矿",
    icon: tpl.icon || "materials/blue_iron_ore.png",
    rarity: tpl.rarity || 4,
    count,
    deliveryMode: tpl.deliveryMode || "INVENTORY",
  };
}

function applyRewardKindChange(rw, nextKind) {
  const baseCount = Math.max(1, Number(rw.count) || 1);
  if (nextKind === "VIRTUAL_ASSET") {
    const va = VIRTUAL_ASSET_MAP[rw.assetKey] || VIRTUAL_ASSETS[0];
    return {
      kind: "VIRTUAL_ASSET",
      assetKey: va.assetKey,
      name: va.name,
      icon: va.icon,
      rarity: va.rarity,
      count: va.defaultCount,
      deliveryMode: "INVENTORY",
    };
  }
  if (nextKind === "CURRENCY") {
    const c = rw.kind === "CURRENCY" ? baseCount : 200;
    return {
      kind: "CURRENCY",
      currency: "CREDIT",
      amountCents: c * 100,
      name: "信用点",
      icon: "credit_card.png",
      rarity: 5,
      count: c,
      deliveryMode: "MAIL",
    };
  }
  if (nextKind === "PLAYER_XP") {
    const xp = rw.kind === "PLAYER_XP" ? baseCount : 500;
    return {
      kind: "PLAYER_XP",
      playerXp: xp,
      name: "玩家成长经验",
      icon: "materials/weapon_exp_module.png",
      rarity: 4,
      count: xp,
      deliveryMode: "INVENTORY",
    };
  }
  if (nextKind === "PERMISSION") {
    return {
      kind: "PERMISSION",
      permissionNode: rw.permissionNode || "deuterium.title.monthly_vip",
      permissionDurationSeconds: rw.permissionDurationSeconds || 0,
      name: "专属权限节点",
      icon: "icon_shop_groupbagitem02.png",
      rarity: 5,
      count: 1,
      deliveryMode: "INVENTORY",
    };
  }
  return {
    kind: "ITEM_TEMPLATE",
    itemId: rw.itemId || "deuterium_materials:blue_iron_ore",
    itemRef: rw.itemRef || "",
    templateSnbt: rw.templateSnbt || "",
    name: rw.itemId ? rw.name || "蓝铁矿" : "蓝铁矿",
    icon: rw.itemId ? rw.icon || "materials/blue_iron_ore.png" : "materials/blue_iron_ore.png",
    rarity: rw.itemId ? rw.rarity || 3 : 3,
    count: rw.kind === "ITEM_TEMPLATE" ? baseCount : 3,
    deliveryMode: "INVENTORY",
  };
}

const SHELF_CHANNELS = {
  warzone: { field: "warzone", currency: "warzone_points", currencyLabel: "战区点数", cents: false },
  quota: { field: "quota", currency: "weapon_chip_credit", currencyLabel: "武库配额", cents: false },
  credit: { field: "teamExchange", currency: "credit", currencyLabel: "信用点", cents: true },
  gem: { field: "gems", currency: "credit", currencyLabel: "信用点", cents: true },
  package: { field: "packages", currency: "credit", currencyLabel: "信用点", cents: true },
  weapon: { field: "weaponShop", currency: "credit", currencyLabel: "信用点", cents: true },
};

function fmtTime(val) {
  if (!val) return "—";
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? String(val) : d.toLocaleString("zh-CN", { hour12: false });
}

function toDisplayPrice(val, isCents) {
  const n = Number(val || 0);
  return isCents ? Number((n / 100).toFixed(2)) : Math.round(n);
}

function fromDisplayPrice(val, isCents) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return isCents ? Math.round(n * 100) : Math.round(n);
}

function cloneJson(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function MonthlyRewardEditor({
  title,
  subtitle,
  bucket,
  rewards,
  durationDays,
  maxItems,
  officialCatalog,
  onAdd,
  onUpdate,
  onMove,
  onRemove,
}) {
  const itemTemplates = useMemo(
    () => (officialCatalog || []).filter((t) => t.kind === "ITEM_TEMPLATE" && t.itemId),
    [officialCatalog],
  );
  const full = rewards.length >= maxItems;
  const isDaily = bucket === "daily";

  return (
    <div className="shop-lo-card shop-lo-monthly-card">
      <div className="shop-lo-monthly-head">
        <div>
          <h3>
            <span>{title}</span>
            <span className="shop-lo-pill is-muted">{rewards.length} / {maxItems} 项</span>
          </h3>
          {subtitle && <p className="shop-lo-subnote">{subtitle}</p>}
        </div>
        <div className="shop-lo-quick-chips">
          <button
            type="button"
            className="shop-lo-chip is-primary"
            disabled={full}
            onClick={() => onAdd(makeVirtualAssetReward("supply_ticket_limited", 1))}
          >
            <Plus size={12} />限定武器补给券 ×1
          </button>
          <button
            type="button"
            className="shop-lo-chip"
            disabled={full}
            onClick={() => onAdd(makeVirtualAssetReward("supply_ticket_standard", 1))}
          >
            <Plus size={12} />常驻武器补给券 ×1
          </button>
          <button
            type="button"
            className="shop-lo-chip"
            disabled={full}
            onClick={() => onAdd(makeVirtualAssetReward("weapon_chip_credit", isDaily ? 20 : 120))}
          >
            <Plus size={12} />武库配额 ×{isDaily ? 20 : 120}
          </button>
          <button
            type="button"
            className="shop-lo-chip"
            disabled={full}
            onClick={() =>
              onAdd({
                kind: "CURRENCY",
                currency: "CREDIT",
                amountCents: 20000,
                name: "信用点",
                icon: "credit_card.png",
                rarity: 5,
                count: 200,
                deliveryMode: "MAIL",
              })
            }
          >
            <Plus size={12} />信用点 ×200
          </button>
          <button
            type="button"
            className="shop-lo-chip"
            disabled={full}
            onClick={() =>
              onAdd({
                kind: "ITEM_TEMPLATE",
                itemId: "deuterium_materials:blue_iron_ore",
                name: "蓝铁矿",
                icon: "materials/blue_iron_ore.png",
                rarity: 3,
                count: 3,
                deliveryMode: "INVENTORY",
              })
            }
          >
            <Plus size={12} />官方材料
          </button>
        </div>
      </div>

      {rewards.length === 0 ? (
        <div className="shop-lo-empty-inline">
          当前未配置{isDaily ? "每日" : "立得"}奖励，可点击上方快捷按钮或右侧「快捷上架 / 背包抓物」一键加入。
        </div>
      ) : (
        <div className="shop-lo-rows">
          {rewards.map((rw, idx) => {
            const matchedVa = VIRTUAL_ASSET_MAP[rw.assetKey];
            const matchedItem = itemTemplates.find((t) => matchesTemplate(t, rw));
            return (
              <div key={idx} className="shop-lo-row" style={{ "--rarity": RARITY_COLOR[rw.rarity || 5] }}>
                <div className="shop-lo-row-top">
                  <span className={`shop-lo-slot-idx ${isDaily && idx < 3 ? "is-poster" : ""}`} title={isDaily && idx < 3 ? "前 3 项会直接展示在月卡海报槽位上" : ""}>
                    #{idx + 1}
                  </span>
                  <button type="button" className="shop-lo-btn-sm" disabled={idx === 0} title="上移" onClick={() => onMove(idx, -1)}>
                    <ArrowUp size={12} />
                  </button>
                  <button type="button" className="shop-lo-btn-sm" disabled={idx === rewards.length - 1} title="下移" onClick={() => onMove(idx, 1)}>
                    <ArrowDown size={12} />
                  </button>
                  <select
                    className="shop-lo-inline-select"
                    value={rw.rarity || 5}
                    onChange={(e) => onUpdate(idx, { rarity: Number(e.target.value) })}
                  >
                    {RARITIES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                  </select>
                  <select
                    className="shop-lo-inline-select"
                    value={rw.kind || "ITEM_TEMPLATE"}
                    onChange={(e) => onUpdate(idx, (cur) => applyRewardKindChange(cur, e.target.value))}
                  >
                    {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                  </select>
                  <input
                    className="shop-lo-inline-input"
                    style={{ flex: 1, minWidth: 130, fontWeight: 600 }}
                    placeholder="玩家可见奖励名称"
                    value={rw.name || ""}
                    onChange={(e) => onUpdate(idx, { name: e.target.value })}
                  />
                  <label className="shop-lo-row-field">
                    {isDaily ? "每日×" : "数量×"}
                    <input
                      type="number"
                      min={1}
                      max={999999}
                      className="shop-lo-inline-input"
                      style={{ width: 72 }}
                      value={rw.count}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const c = Math.max(1, Number(e.target.value) || 1);
                        onUpdate(idx, (cur) => ({
                          ...cur,
                          count: c,
                          ...(cur.kind === "CURRENCY" ? { amountCents: c * 100 } : {}),
                          ...(cur.kind === "PLAYER_XP" ? { playerXp: c } : {}),
                        }));
                      }}
                    />
                  </label>
                  {isDaily && (
                    <span className="shop-lo-pill is-live">
                      {durationDays}天累计 ×{Math.max(1, Number(rw.count) || 1) * durationDays}
                    </span>
                  )}
                  <button
                    type="button"
                    className="shop-lo-btn-sm is-danger"
                    disabled={isDaily && rewards.length <= 1}
                    title={isDaily && rewards.length <= 1 ? "月卡每日奖励至少需保留 1 项" : "删除此奖励"}
                    onClick={() => onRemove(idx)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>

                <div className="shop-lo-row-bottom">
                  {rw.kind === "VIRTUAL_ASSET" && (
                    <>
                      <label className="shop-lo-row-field" style={{ flex: 1, minWidth: 240 }}>
                        虚拟资产
                        <select
                          className="shop-lo-inline-select"
                          style={{ flex: 1, minWidth: 210 }}
                          value={rw.assetKey || "supply_ticket_limited"}
                          onChange={(e) => {
                            const nextKey = e.target.value;
                            const va = VIRTUAL_ASSET_MAP[nextKey];
                            onUpdate(idx, (cur) => ({
                              ...cur,
                              assetKey: nextKey,
                              ...(va ? { name: va.name, icon: va.icon, rarity: va.rarity } : {}),
                            }));
                          }}
                        >
                          {VIRTUAL_ASSETS.map((va) => (
                            <option key={va.assetKey} value={va.assetKey}>
                              {va.name} ({va.assetKey})
                            </option>
                          ))}
                          {!matchedVa && rw.assetKey && (
                            <option value={rw.assetKey}>自定义资产 ({rw.assetKey})</option>
                          )}
                        </select>
                      </label>
                      <span className="shop-lo-pill is-muted">
                        {matchedVa?.hint || "直入后端虚拟资产账本"}
                      </span>
                    </>
                  )}

                  {rw.kind === "ITEM_TEMPLATE" && (
                    <>
                      <label className="shop-lo-row-field">
                        官方预置
                        <select
                          className="shop-lo-inline-select"
                          value={matchedItem ? matchedItem.catalogKey : "__custom__"}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === "__custom__") return;
                            const tpl = itemTemplates.find((t) => t.catalogKey === val);
                            if (tpl) {
                              onUpdate(idx, (cur) => ({
                                ...cur,
                                itemId: tpl.itemId,
                                itemRef: tpl.itemRef || "",
                                templateSnbt: "",
                                name: tpl.name,
                                icon: tpl.icon,
                                rarity: tpl.rarity,
                              }));
                            }
                          }}
                        >
                          <option value="__custom__">自定义物品 / 背包抓取</option>
                          {itemTemplates.map((t) => (
                            <option key={t.catalogKey} value={t.catalogKey}>
                              {t.name} ({t.itemRef || t.itemId})
                            </option>
                          ))}
                        </select>
                      </label>
                      <input
                        className="shop-lo-inline-input shop-lo-mono"
                        style={{ flex: 1, minWidth: 180 }}
                        placeholder="物品 ID，例如 deuterium_materials:blue_iron_ore"
                        value={rw.itemId || ""}
                        onChange={(e) => onUpdate(idx, { itemId: e.target.value, itemRef: "" })}
                      />
                      {isPackItem(rw) && !rw.templateSnbt && (
                        <input className="shop-lo-inline-input shop-lo-mono" aria-label="枪包型号"
                          placeholder="命名空间:型号" value={rw.itemRef || ""}
                          onChange={(e) => onUpdate(idx, { itemRef: e.target.value })} />
                      )}
                      {rw.templateSnbt && (
                        <span className="shop-lo-pill is-live" title={rw.templateSnbt}>已绑定背包 SNBT 模板</span>
                      )}
                      <select
                        className="shop-lo-inline-select"
                        value={rw.deliveryMode || "INVENTORY"}
                        onChange={(e) => onUpdate(idx, { deliveryMode: e.target.value })}
                      >
                        <option value="INVENTORY">优先背包(满寄邮箱)</option>
                        <option value="MAIL">直发游戏邮箱</option>
                      </select>
                    </>
                  )}

                  {rw.kind === "CURRENCY" && (
                    <>
                      <span className="shop-lo-pill is-muted">
                        结算货币：信用点 (CREDIT) · 自动折算 {Math.max(1, Number(rw.count) || 1)} 信用点
                      </span>
                      <select
                        className="shop-lo-inline-select"
                        value={rw.deliveryMode || "MAIL"}
                        onChange={(e) => onUpdate(idx, { deliveryMode: e.target.value })}
                      >
                        <option value="MAIL">直发游戏邮箱（推荐）</option>
                        <option value="INVENTORY">直入 XConomy 钱包</option>
                      </select>
                    </>
                  )}

                  {rw.kind === "PLAYER_XP" && (
                    <span className="shop-lo-pill is-muted">
                      发放 MMO 玩家成长经验 +{Math.max(1, Number(rw.count) || 1)} XP
                    </span>
                  )}

                  {rw.kind === "PERMISSION" && (
                    <>
                      <input
                        className="shop-lo-inline-input shop-lo-mono"
                        style={{ flex: 1, minWidth: 180 }}
                        placeholder="LuckPerms 权限节点，例如 deuterium.title.vip"
                        value={rw.permissionNode || ""}
                        onChange={(e) => onUpdate(idx, { permissionNode: e.target.value })}
                      />
                      <label className="shop-lo-row-field">
                        有效期(秒，0=永久)
                        <input
                          type="number"
                          min={0}
                          className="shop-lo-inline-input"
                          style={{ width: 92 }}
                          value={rw.permissionDurationSeconds || 0}
                          onChange={(e) => onUpdate(idx, { permissionDurationSeconds: Math.max(0, Number(e.target.value) || 0) })}
                        />
                      </label>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function ShopManagement({ client, user }) {
  const [state, setState] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  // Active workspace channel: featured | quota | gem | package | weapon | credit | quota-ledger | audit
  const [channel, setChannel] = useState("featured");
  const [dockTab, setDockTab] = useState("catalog"); // catalog | bag | inspector
  const [selectedOfferId, setSelectedOfferId] = useState("");
  const [checkedIds, setCheckedIds] = useState({});
  const [searchText, setSearchText] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  // Publish / Rollback modals
  const [publishOpen, setPublishOpen] = useState(false);
  const [changelog, setChangelog] = useState("");
  const [revisionsOpen, setRevisionsOpen] = useState(false);

  // Operator bag
  const [bagQuery, setBagQuery] = useState(user?.gameId || "");
  const [bagData, setBagData] = useState(null);
  const [bagBusy, setBagBusy] = useState(false);

  // Monthly direct grant form
  const [grantPlayer, setGrantPlayer] = useState("");
  const [grantDays, setGrantDays] = useState(30);
  const [grantInstant, setGrantInstant] = useState(true);
  const [grantReason, setGrantReason] = useState("活动赠送月卡");
  const [grantKey, setGrantKey] = useState("");

  // Quota ledger view & adjust
  const [ledgerAsset, setLedgerAsset] = useState("weapon_chip_credit");
  const ledgerName = ledgerAsset === "warzone_points" ? "战区点数" : "武库配额";
  const [quotaQuery, setQuotaQuery] = useState("");
  const [quotaAccounts, setQuotaAccounts] = useState([]);
  const [adjPlayer, setAdjPlayer] = useState("");
  const [adjAction, setAdjAction] = useState("add");
  const [adjAmount, setAdjAmount] = useState(100);
  const [adjReason, setAdjReason] = useState("活动配额补偿");

  const loadState = async (preserveDraft = false) => {
    setBusy(true);
    setError("");
    try {
      const res = await client.request("/api/v1/admin/shop/state");
      const data = res.data || res;
      setState(data);
      if (!preserveDraft || !draft) {
        setDraft(cloneJson(data.draft));
      }
    } catch (e) {
      setError(e.message || "加载采购中心配置失败");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    loadState(false);
  }, []);

  const loadQuotaAccounts = async (q = quotaQuery) => {
    try {
      const qs = "?assetKey=" + ledgerAsset + (q.trim() ? `&player=${encodeURIComponent(q.trim())}` : "");
      const res = await client.request(`/api/v1/admin/shop/quota/accounts${qs}`);
      setQuotaAccounts((res.data || res).items || []);
    } catch (e) {
      setError(e.message || "查询账本失败");
    }
  };

  useEffect(() => {
    if (channel === "quota-ledger") loadQuotaAccounts();
  }, [channel, ledgerAsset]);

  const dirty = useMemo(() => {
    if (!draft || !state?.draft) return false;
    return JSON.stringify(draft) !== JSON.stringify(state.draft);
  }, [draft, state]);

  const mutateDraft = (updater) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = cloneJson(prev);
      updater(next);
      return next;
    });
  };

  const [catalogSearch, setCatalogSearch] = useState("");
  const [pack, setPack] = useState("");
  const [pricing, setPricing] = useState(null);
  const catalog = state?.officialCatalog || [];
  const packs = [...new Set(catalog.filter(isPackItem).map(t => t.itemRef?.split(":")[0]).filter(Boolean))].sort();
  const palette = filterCatalog(catalog, channel, pack, catalogSearch);
  const activeShelfMeta = SHELF_CHANNELS[channel] || null;

  const activeOffers = useMemo(() => {
    if (!draft || !activeShelfMeta) return [];
    return draft[activeShelfMeta.field]?.offers || [];
  }, [draft, activeShelfMeta]);

  const selectedOffer = useMemo(() => {
    if (!selectedOfferId || !activeOffers.length) return null;
    return activeOffers.find((o) => o.id === selectedOfferId) || null;
  }, [activeOffers, selectedOfferId]);

  const filteredOffers = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return activeOffers.filter((o) => {
      if (statusFilter === "on" && !o.enabled) return false;
      if (statusFilter === "off" && o.enabled) return false;
      if (!q) return true;
      return `${o.id} ${o.name} ${o.itemId || ""} ${o.assetKey || ""} ${o.typeLabel || ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [activeOffers, searchText, statusFilter]);

  const saveDraft = async () => {
    if (!draft || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await client.request("/api/v1/admin/shop/draft", {
        method: "PUT",
        body: draft,
      });
      const data = res.data || res;
      if (data.draft) {
        setState(data);
        setDraft(cloneJson(data.draft));
      }
      setNotice("采购中心草稿已保存（尚未发布至游戏服）。");
    } catch (e) {
      setError(e.message || "保存草稿失败");
    } finally {
      setBusy(false);
    }
  };

  const publishNow = async () => {
    if (!draft || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await client.request("/api/v1/admin/shop/publish", {
        method: "POST",
        body: { changelog: changelog.trim() || "更新采购中心 LiveOps 配置", draft },
      });
      const data = res.data || res;
      setState(data);
      setDraft(cloneJson(data.draft));
      setPublishOpen(false);
      setChangelog("");
      setNotice(`已发布 Revision #${data.latestHead?.revision || "?"}，所有游戏服将在 30 秒内热同步（或执行 /shop admin sync 立即拉取）。`);
    } catch (e) {
      setError(e.message || "发布失败");
    } finally {
      setBusy(false);
    }
  };

  const rollbackTo = async (rev) => {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await client.request(`/api/v1/admin/shop/rollback/${rev}`, { method: "POST" });
      const data = res.data || res;
      setState(data);
      setDraft(cloneJson(data.draft));
      setRevisionsOpen(false);
      setNotice(`已回滚至版本 #${rev} 并生成新发布版本 #${data.latestHead?.revision || "?"}。`);
    } catch (e) {
      setError(e.message || "回滚失败");
    } finally {
      setBusy(false);
    }
  };

  const loadOperatorBag = async () => {
    setBagBusy(true);
    setError("");
    try {
      const qs = bagQuery.trim() ? `?player=${encodeURIComponent(bagQuery.trim())}` : "";
      const res = await client.request(`/api/v1/admin/shop/operator-bag${qs}`);
      setBagData(res.data || res);
    } catch (e) {
      setError(e.message || "读取管理员背包失败");
    } finally {
      setBagBusy(false);
    }
  };

  const addMonthlyReward = (bucket, reward) => {
    const field = bucket === "instant" ? "instantRewards" : "dailyRewards";
    const limit = bucket === "instant" ? 12 : 6;
    const listLabel = bucket === "instant" ? "立得一次性奖励" : "每日手动领取奖励";
    if (!draft) return;
    if ((draft.monthly[field] || []).length >= limit) {
      setError(`月卡「${listLabel}」最多支持配置 ${limit} 项，请先删除不需要的条目后再添加。`);
      return;
    }
    setError("");
    mutateDraft((d) => {
      d.monthly[field].push(reward);
    });
    setNotice(`已加入月卡「${listLabel}」：${reward.name} ×${reward.count}。别忘了点击顶部「发布上线」让游戏服热同步生效。`);
  };

  const updateMonthlyReward = (bucket, idx, updater) => {
    const field = bucket === "instant" ? "instantRewards" : "dailyRewards";
    mutateDraft((d) => {
      const list = d.monthly[field];
      if (!list || idx < 0 || idx >= list.length) return;
      const cur = list[idx];
      const next = typeof updater === "function" ? updater(cur) : { ...cur, ...updater };
      list[idx] = next;
    });
  };

  const moveMonthlyReward = (bucket, idx, dir) => {
    const field = bucket === "instant" ? "instantRewards" : "dailyRewards";
    mutateDraft((d) => {
      const list = d.monthly[field];
      const target = idx + dir;
      if (!list || idx < 0 || target < 0 || target >= list.length) return;
      [list[idx], list[target]] = [list[target], list[idx]];
    });
  };

  const removeMonthlyReward = (bucket, idx) => {
    const field = bucket === "instant" ? "instantRewards" : "dailyRewards";
    mutateDraft((d) => {
      const list = d.monthly[field];
      if (!list || idx < 0 || idx >= list.length) return;
      if (bucket === "daily" && list.length <= 1) return;
      list.splice(idx, 1);
    });
  };

  const addOfferFromCatalog = (tpl, customPrice) => {
    const targetChannel = activeShelfMeta ? channel : "quota";
    const meta = SHELF_CHANNELS[targetChannel];
    const nextId = `${targetChannel}.${Date.now().toString(36).slice(-5)}`;
    if (customPrice == null && isPackItem(tpl) && (targetChannel !== "warzone" || !tpl.defaultPrice)) {
      setPricing({ tpl, meta, value: "" });
      return;
    }
    const priceVal = customPrice ?? (meta.cents ? fromDisplayPrice(tpl.defaultPrice, true) : tpl.defaultPrice);
    const offer = {
      id: nextId,
      enabled: true,
      name: tpl.name,
      typeLabel: tpl.typeLabel || "兑换物品",
      channel: targetChannel,
      subTab: targetChannel === "quota" ? "blue" : targetChannel === "package" ? "season" : "",
      currency: meta.currency,
      price: targetChannel === "warzone" && !isPackItem(tpl) ? (tpl.defaultPrice || draft.warzone?.offers?.[0]?.price || 32) : priceVal,
      oldPrice: 0,
      quantity: tpl.defaultQty || 1,
      bonusQuantity: 0,
      stock: 10,
      cycle: targetChannel === "credit" ? "credit" : targetChannel === "quota" ? "month" : "once",
      timerDays: 0,
      endsAt: 0,
      newBadge: true,
      rarity: tpl.rarity || 4,
      icon: tpl.icon || "materials/weapon_exp_module.png",
      kind: tpl.kind || "ITEM_TEMPLATE",
      itemId: tpl.itemId || "",
      itemRef: tpl.itemRef || "",
      templateSnbt: "",
      assetKey: tpl.assetKey || "",
      rewardCurrency: tpl.currency || "",
      amountCents: tpl.amountCents || 0,
      playerXp: 0,
      permissionNode: "",
      permissionDurationSeconds: 0,
      deliveryMode: tpl.deliveryMode || "INVENTORY",
      description: tpl.description || "",
      flavor: tpl.flavor || "",
    };
    mutateDraft((d) => {
      d[meta.field] ??= { offers: [] };
      d[meta.field].offers.unshift(offer);
    });
    if (channel !== targetChannel) setChannel(targetChannel);
    setSelectedOfferId(nextId);
    setNotice(`已一键上架「${tpl.name}」至当前货架，可直接行内改价或点击发布生效。`);
  };

  const captureBagSlot = async (slot) => {
    if (!slot.savable && slot.savable !== undefined) {
      setError(slot.reason || "该物品槽位不可入库");
      return null;
    }
    let itemRef = "";
    let templateSnbt = slot.templateSnbt || "";
    let displayName = slot.name || slot.itemId;
    if (bagData?.channel === "live" && !templateSnbt) {
      try {
        setBagBusy(true);
        const cap = await client.request("/api/v1/admin/shop/operator-bag/capture", {
          method: "POST",
          body: {
            playerUuid: bagData.playerUuid,
            serverId: bagData.serverId,
            sessionEpoch: bagData.sessionEpoch,
            slot: slot.slot,
            clientRequestId: makeId(),
          },
        });
        const data = cap.data || cap;
        itemRef = data.itemRef || "";
        templateSnbt = data.templateSnbt || "";
        displayName = data.displayName || displayName;
      } catch (e) {
        setError(e.message || "捕获实时背包物品模板失败");
        return null;
      } finally {
        setBagBusy(false);
      }
    }
    return { itemRef, templateSnbt, displayName };
  };

  const addMonthlyRewardFromBagSlot = async (bucket, slot) => {
    const cap = await captureBagSlot(slot);
    if (!cap) return;
    addMonthlyReward(bucket, {
      kind: "ITEM_TEMPLATE",
      itemId: slot.itemId || "",
      itemRef: cap.itemRef,
      templateSnbt: cap.templateSnbt,
      name: cap.displayName,
      icon: "materials/weapon_exp_module.png",
      rarity: slot.defaultRarity || 4,
      count: Math.max(1, Number(slot.amount || 1)),
      deliveryMode: "INVENTORY",
    });
  };

  const addOfferFromBagSlot = async (slot) => {
    const cap = await captureBagSlot(slot);
    if (!cap) return;
    const { itemRef, templateSnbt, displayName } = cap;
    const targetChannel = activeShelfMeta ? channel : "quota";
    const meta = SHELF_CHANNELS[targetChannel];
    const nextId = `${targetChannel}.${Date.now().toString(36).slice(-5)}`;
    mutateDraft((d) => {
      d[meta.field].offers.unshift({
        id: nextId,
        enabled: true,
        name: displayName,
        typeLabel: slot.gunId ? "实装枪械模板" : "游戏内物品",
        channel: targetChannel,
        subTab: targetChannel === "quota" ? "blue" : targetChannel === "package" ? "season" : "",
        currency: meta.currency,
        price: meta.cents ? 10000 : 50,
        oldPrice: 0,
        quantity: Math.max(1, Number(slot.amount || 1)),
        bonusQuantity: 0,
        stock: 5,
        cycle: targetChannel === "credit" ? "credit" : "month",
        timerDays: 0,
        endsAt: 0,
        newBadge: true,
        rarity: slot.defaultRarity || 4,
        icon: "materials/weapon_exp_module.png",
        kind: "ITEM_TEMPLATE",
        itemId: slot.itemId || "",
        itemRef,
        templateSnbt,
        deliveryMode: "INVENTORY",
        description: `来源：游戏内背包捕获（${slot.itemId || itemRef}）`,
        flavor: "",
      });
    });
    if (channel !== targetChannel) setChannel(targetChannel);
    setSelectedOfferId(nextId);
    setDockTab("inspector");
    setNotice(`已从背包上架「${displayName}」（已剥离实例 ID 并安全模板化）。`);
  };

  const updateOffer = (offerId, patch) => {
    if (!activeShelfMeta) return;
    mutateDraft((d) => {
      const list = d[activeShelfMeta.field].offers;
      const idx = list.findIndex((o) => o.id === offerId);
      if (idx >= 0) Object.assign(list[idx], patch);
    });
  };

  const moveOffer = (offerId, dir) => {
    if (!activeShelfMeta) return;
    mutateDraft((d) => {
      const list = d[activeShelfMeta.field].offers;
      const idx = list.findIndex((o) => o.id === offerId);
      const next = idx + dir;
      if (idx < 0 || next < 0 || next >= list.length) return;
      [list[idx], list[next]] = [list[next], list[idx]];
    });
  };

  const duplicateOffer = (offer) => {
    if (!activeShelfMeta) return;
    const copy = cloneJson(offer);
    copy.id = `${channel}.${Date.now().toString(36).slice(-5)}`;
    copy.name = `${offer.name} (副本)`;
    mutateDraft((d) => {
      d[activeShelfMeta.field].offers.unshift(copy);
    });
    setSelectedOfferId(copy.id);
  };

  const deleteOffer = (offerId) => {
    if (!activeShelfMeta) return;
    mutateDraft((d) => {
      d[activeShelfMeta.field].offers = d[activeShelfMeta.field].offers.filter((o) => o.id !== offerId);
    });
    if (selectedOfferId === offerId) setSelectedOfferId("");
  };

  const checkedList = useMemo(
    () => activeOffers.filter((o) => checkedIds[o.id]).map((o) => o.id),
    [activeOffers, checkedIds],
  );

  const batchUpdate = (fn) => {
    if (!activeShelfMeta || checkedList.length === 0) return;
    const set = new Set(checkedList);
    mutateDraft((d) => {
      d[activeShelfMeta.field].offers = d[activeShelfMeta.field].offers
        .map((o) => (set.has(o.id) ? fn(o) : o))
        .filter(Boolean);
    });
    setCheckedIds({});
  };

  const submitMonthlyGrant = async (e) => {
    e.preventDefault();
    if (!grantPlayer.trim()) {
      setError("请输入目标玩家游戏 ID 或正版 UUID。");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await client.request("/api/v1/admin/shop/monthly/grant", {
        method: "POST",
        body: {
          player: grantPlayer.trim(),
          days: Number(grantDays),
          includeInstant: grantInstant,
          reason: grantReason.trim() || "后台活动发放月卡",
          grantKey: grantKey.trim() || `web_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          source: "ADMIN_WEB",
        },
      });
      const g = (res.data || res).grant;
      setNotice(`已为 ${g.playerName || g.playerUuid} 登记 ${g.days} 天月卡发放（单号 ${g.grantId}），玩家登录或打开商城时将自动叠加（严格遵守 ${draft.monthly.maxStackDays} 天上限）并同步 LuckPerms 节点。`);
      setGrantPlayer("");
      setGrantKey("");
      await loadState(true);
    } catch (err) {
      setError(err.message || "直发月卡失败");
    } finally {
      setBusy(false);
    }
  };

  const submitQuotaAdjust = async (e) => {
    e.preventDefault();
    if (!adjPlayer.trim()) {
      setError("请输入玩家游戏 ID 或 UUID。");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await client.request("/api/v1/admin/shop/quota/adjust", {
        method: "POST",
        body: {
          assetKey: ledgerAsset,
          player: adjPlayer.trim(),
          action: adjAction,
          amount: Number(adjAmount),
          reason: adjReason.trim() || "后台调整" + ledgerName,
          clientRequestId: makeId(),
        },
      });
      const acct = (res.data || res).account;
      setNotice(`调账成功：${acct.playerUuid} 当前${ledgerName}余额为 ${acct.balance}。`);
      setAdjPlayer("");
      await loadQuotaAccounts();
    } catch (err) {
      setError(err.message || "调整余额失败");
    } finally {
      setBusy(false);
    }
  };

  const copyText = async (txt) => {
    try {
      await navigator.clipboard.writeText(txt);
      setNotice("已复制到剪贴板。");
    } catch {
      setNotice(txt);
    }
  };

  if (!draft) {
    return (
      <div className="shop-liveops">
        <PageHead eyebrow="PROCUREMENT CENTER LIVEOPS" title="采购中心" subtitle="正在加载采购中心 LiveOps 配置…" />
        {error ? <div className="shop-lo-banner is-err">{error}</div> : null}
      </div>
    );
  }

  const activeTabObj = draft.tabs.find((t) => t.key === channel);
  const lpNode = draft.monthly.lpPermissionNode || "deuterium.shop.monthly_pass";
  const lpCmd = `lp user <玩家名> permission settemp ${lpNode} true ${draft.monthly.durationDays}d`;
  const opCmd = `/shop admin monthly grant <玩家名> ${draft.monthly.durationDays} with_instant 活动赠礼`;

  return (
    <div className="shop-liveops">
      <PageHead
        eyebrow="PROCUREMENT CENTER LIVEOPS"
        title="采购中心"
        subtitle="所见即所得管理 7 大栏位显隐与改名、精选月卡（LP 权限 + 180 天叠加上限 + 多通道直发）、武库配额交易货架及热发布版本。"
      >
        <Button secondary disabled={busy} onClick={() => loadState(false)}>
          <RefreshCw size={15} />刷新
        </Button>
        <Button secondary disabled={busy} onClick={() => setRevisionsOpen(true)}>
          <History size={15} />历史版本 ({state?.revisions?.length || 0})
        </Button>
        <Button secondary disabled={busy || !dirty} onClick={saveDraft}>
          <Save size={15} />保存草稿
        </Button>
        <Button disabled={busy} onClick={() => { setError(""); setPublishOpen(true); }}>
          <Rocket size={15} />发布上线
        </Button>
      </PageHead>

      <div className="shop-lo-topbar">
        <div className="shop-lo-topbar-meta">
          <span className="shop-lo-pill is-live">线上版本 Rev #{state?.latestHead?.revision || 1}</span>
          <span className={`shop-lo-pill ${dirty || state?.hasUnpublished ? "is-dirty" : "is-muted"}`}>
            {dirty ? "本地有未保存修改" : state?.hasUnpublished ? "草稿待发布" : "草稿与线上一致"}
          </span>
          <span className="shop-lo-pill is-muted">
            可见栏位：{draft.tabs.filter((t) => t.visible).map((t) => t.label).join(" / ")}
          </span>
          <span className="shop-lo-pill is-muted">
            月卡上限：{draft.monthly.maxStackDays} 天 · LP：{lpNode}
          </span>
        </div>
        <div className="shop-lo-topbar-actions">
          <Button
            secondary
            disabled={!dirty}
            onClick={() => {
              setDraft(cloneJson(state.draft));
              setNotice("已撤销本地未保存修改。");
            }}
          >
            <RotateCcw size={14} />撤销未保存
          </Button>
        </div>
      </div>

      {notice && <div className="shop-lo-banner is-ok"><span>{notice}</span><button type="button" className="shop-lo-btn-sm" onClick={() => setNotice("")}>关闭</button></div>}
      {error && <div className="shop-lo-banner is-err"><span>{error}</span><button type="button" className="shop-lo-btn-sm" onClick={() => setError("")}>关闭</button></div>}

      <div className="shop-lo-studio">
        {/* LEFT RAIL: 1:1 Storefront Channel Mirror + Inline Visibility Toggles */}
        <aside className="shop-lo-card">
          <h3>栏位显隐与编辑</h3>
          <div className="shop-lo-rail">
            <div className="shop-lo-rail-title">游戏内 7 大栏位（点击即编辑）</div>
            {draft.tabs.map((tab) => {
              const count =
                tab.key === "featured"
                  ? `${draft.featuredItems.filter((f) => f.visible).length}/10 项可见`
                  : tab.key === "warzone" ? (draft.warzone?.offers || []).filter(o => o.enabled).length + " 在售"
                  : tab.key === "quota"
                    ? `${draft.quota.offers.filter((o) => o.enabled).length} 在售`
                    : tab.key === "credit"
                      ? `${draft.teamExchange.offers.filter((o) => o.enabled).length} 在售`
                      : tab.key === "gem"
                        ? `${draft.gems.offers.filter((o) => o.enabled).length} 档`
                        : tab.key === "package"
                          ? `${draft.packages.offers.filter((o) => o.enabled).length} 礼包`
                          : `${draft.weaponShop.offers.filter((o) => o.enabled).length} 补给`;
              return (
                <div
                  key={tab.key}
                  className={`shop-lo-chan ${channel === tab.key ? "is-active" : ""}`}
                  onClick={() => {
                    setChannel(tab.key);
                    setCheckedIds({});
                    setSelectedOfferId("");
                  }}
                >
                  <div className="shop-lo-chan-main">
                    <span className="shop-lo-chan-name">{tab.label}</span>
                    <span className="shop-lo-chan-sub">
                      {tab.visible ? "玩家可见" : "已隐藏"} · {count}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label={`切换 ${tab.label} 玩家可见性`}
                    className={`shop-lo-switch ${tab.visible ? "is-on" : ""}`}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      mutateDraft((d) => {
                        const target = d.tabs.find((x) => x.key === tab.key);
                        if (!target) return;
                        if (target.visible && d.tabs.filter((x) => x.visible).length <= 1) return;
                        target.visible = !target.visible;
                      });
                    }}
                  />
                </div>
              );
            })}

            <div className="shop-lo-rail-title">账本与运营</div>
            <button
              type="button"
              className={`shop-lo-chan ${channel === "quota-ledger" ? "is-active" : ""}`}
              onClick={() => setChannel("quota-ledger")}
            >
              <div className="shop-lo-chan-main">
                <span className="shop-lo-chan-name">虚拟资产账本</span>
                <span className="shop-lo-chan-sub">查询与手动调账</span>
              </div>
              <Coins size={15} />
            </button>
            <button
              type="button"
              className={`shop-lo-chan ${channel === "audit" ? "is-active" : ""}`}
              onClick={() => setChannel("audit")}
            >
              <div className="shop-lo-chan-main">
                <span className="shop-lo-chan-name">发放与发布审计</span>
                <span className="shop-lo-chan-sub">{state?.auditLogs?.length || 0} 条记录</span>
              </div>
              <ShieldCheck size={15} />
            </button>
          </div>
        </aside>

        {/* CENTER WORKSPACE */}
        <section className="shop-lo-center">
          {activeTabObj && (
            <div className="shop-lo-card">
              <div className="shop-lo-chan-header">
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <strong style={{ fontSize: 15 }}>栏位名称：</strong>
                  <input
                    className="shop-lo-inline-input"
                    style={{ width: 170, fontWeight: 700 }}
                    value={activeTabObj.label}
                    onChange={(e) =>
                      mutateDraft((d) => {
                        const t = d.tabs.find((x) => x.key === activeTabObj.key);
                        if (t) t.label = e.target.value;
                      })
                    }
                  />
                  <span className={`shop-lo-pill ${activeTabObj.visible ? "is-live" : "is-muted"}`}>
                    {activeTabObj.visible ? "当前对玩家可见" : "当前隐藏（可先编辑再开启）"}
                  </span>
                </div>
                {channel === "quota" && (
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5 }}>
                    <input
                      type="checkbox"
                      checked={!!draft.quota.hideSubTabs}
                      onChange={(e) =>
                        mutateDraft((d) => {
                          d.quota.hideSubTabs = e.target.checked;
                        })
                      }
                    />
                    隐藏旧 3 子页签（全宽 7 列直铺）
                  </label>
                )}
                {channel === "credit" && (
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", fontSize: 12.5 }}>
                    <span className="shop-lo-pill is-muted">已永久移除「收取信用」与「?」</span>
                    <label className="shop-lo-row-field">
                      刷新费(信用点)
                      <input
                        type="number"
                        className="shop-lo-inline-input"
                        value={toDisplayPrice(draft.teamExchange.refreshCostCents, true)}
                        onChange={(e) =>
                          mutateDraft((d) => {
                            d.teamExchange.refreshCostCents = fromDisplayPrice(e.target.value, true);
                          })
                        }
                      />
                    </label>
                    <label className="shop-lo-row-field">
                      每日次数
                      <input
                        type="number"
                        className="shop-lo-inline-input"
                        style={{ width: 56 }}
                        value={draft.teamExchange.refreshLimit}
                        onChange={(e) =>
                          mutateDraft((d) => {
                            d.teamExchange.refreshLimit = Math.max(0, Number(e.target.value) || 0);
                          })
                        }
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* FEATURED + MONTHLY PASS WORKSPACE */}
              {channel === "featured" && (
                <>
                  <div>
                    <h3 style={{ marginBottom: 8 }}>左侧精选推荐槽位（默认仅开启「月卡」，打开任意项即可向玩家展示）</h3>
                    <div className="shop-lo-feat-grid">
                      {draft.featuredItems.map((item) => (
                        <div key={item.key} className={`shop-lo-feat-item ${item.visible ? "is-on" : ""}`}>
                          <button
                            type="button"
                            className={`shop-lo-switch ${item.visible ? "is-on" : ""}`}
                            onClick={() =>
                              mutateDraft((d) => {
                                const f = d.featuredItems.find((x) => x.key === item.key);
                                if (f) f.visible = !f.visible;
                              })
                            }
                          />
                          <input
                            className="shop-lo-inline-input"
                            style={{ flex: 1, minWidth: 0 }}
                            value={item.label}
                            onChange={(e) =>
                              mutateDraft((d) => {
                                const f = d.featuredItems.find((x) => x.key === item.key);
                                if (f) f.label = e.target.value;
                              })
                            }
                          />
                          <button
                            type="button"
                            className={`shop-lo-btn-sm ${item.newBadge ? "is-active" : ""}`}
                            onClick={() =>
                              mutateDraft((d) => {
                                const f = d.featuredItems.find((x) => x.key === item.key);
                                if (f) f.newBadge = !f.newBadge;
                              })
                            }
                          >
                            NEW
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <hr style={{ border: 0, borderTop: "1px solid var(--line, #e4e4e7)" }} />

                  <div>
                    <h3 style={{ marginBottom: 10 }}>
                      <span>月卡核心参数 · 叠加防溢出 & LuckPerms 联动</span>
                      <span className="shop-lo-pill is-live">支持 4 种发放通道</span>
                    </h3>
                    <div className="shop-lo-grid-2">
                      <Field label="月卡显示名称">
                        <input
                          value={draft.monthly.name}
                          onChange={(e) => mutateDraft((d) => { d.monthly.name = e.target.value; })}
                        />
                      </Field>
                      <Field label="售价（信用点 / 30天）">
                        <input
                          type="number"
                          min={0}
                          value={toDisplayPrice(draft.monthly.priceCents, true)}
                          onChange={(e) => mutateDraft((d) => { d.monthly.priceCents = fromDisplayPrice(e.target.value, true); })}
                        />
                      </Field>
                      <Field label="单次开通天数">
                        <input
                          type="number"
                          min={1}
                          max={365}
                          value={draft.monthly.durationDays}
                          onChange={(e) => mutateDraft((d) => { d.monthly.durationDays = Math.max(1, Number(e.target.value) || 30); })}
                        />
                      </Field>
                      <Field label="最高叠加天数上限（防溢出）">
                        <input
                          type="number"
                          min={30}
                          max={3650}
                          value={draft.monthly.maxStackDays}
                          onChange={(e) => mutateDraft((d) => { d.monthly.maxStackDays = Math.max(30, Number(e.target.value) || 180); })}
                        />
                      </Field>
                      <Field label="LuckPerms 权限节点（直查 LP，不穿透 OP）">
                        <input
                          value={draft.monthly.lpPermissionNode}
                          onChange={(e) => mutateDraft((d) => { d.monthly.lpPermissionNode = e.target.value; })}
                        />
                      </Field>
                      <Field label="商城库存刷新时间（北京时间，不影响月卡配给）">
                        <input
                          type="number"
                          min={0}
                          max={23}
                          value={draft.monthly.dailyResetHour}
                          onChange={(e) => mutateDraft((d) => { d.monthly.dailyResetHour = Math.min(23, Math.max(0, Number(e.target.value) || 0)); })}
                        />
                      </Field>
                    </div>
                  </div>

                  {/* Monthly live preview */}
                  <div className="shop-lo-monthly-preview">
                    <div>
                      <strong>玩家视角权益预览：</strong>
                      <span>
                        开通立得：
                        {draft.monthly.instantRewards.length > 0
                          ? draft.monthly.instantRewards.map((r) => `${r.name || "未命名"} ×${r.count}`).join("、")
                          : "无（仅开通月卡天数与 LP 节点）"}
                      </span>
                    </div>
                    <div>
                      <strong>每日 04:00 刷新，前往月卡页手动领取</strong>
                      <span>
                        {draft.monthly.dailyRewards.map((r) => `${r.name || "未命名"} ×${r.count}`).join("、")}
                      </span>
                      <span className="shop-lo-pill is-live" style={{ marginLeft: 8 }}>
                        {draft.monthly.durationDays} 天累计：
                        {draft.monthly.dailyRewards.map((r) => `${r.name || "未命名"} ×${r.count * draft.monthly.durationDays}`).join("、")}
                      </span>
                    </div>
                  </div>

                  {/* Daily & Instant rewards (full-width spacious editors) */}
                  <MonthlyRewardEditor
                    title={`每日手动领取奖励（连续 ${draft.monthly.durationDays} 天）`}
                    subtitle="支持虚拟资产（限定/常驻武器补给券、武库配额）、官方材料、信用点、玩家经验、LP 权限及右侧背包抓物；前 3 项直接展示在月卡界面上。"
                    bucket="daily"
                    rewards={draft.monthly.dailyRewards}
                    durationDays={draft.monthly.durationDays}
                    maxItems={6}
                    officialCatalog={state?.officialCatalog}
                    onAdd={(rw) => addMonthlyReward("daily", rw)}
                    onUpdate={(idx, u) => updateMonthlyReward("daily", idx, u)}
                    onMove={(idx, dir) => moveMonthlyReward("daily", idx, dir)}
                    onRemove={(idx) => removeMonthlyReward("daily", idx)}
                  />

                  <MonthlyRewardEditor
                    title="立得一次性奖励（购买或勾选含立得直发时立即发放）"
                    subtitle="可留空（0 项）或配置最多 12 项立得奖励。"
                    bucket="instant"
                    rewards={draft.monthly.instantRewards}
                    durationDays={draft.monthly.durationDays}
                    maxItems={12}
                    officialCatalog={state?.officialCatalog}
                    onAdd={(rw) => addMonthlyReward("instant", rw)}
                    onUpdate={(idx, u) => updateMonthlyReward("instant", idx, u)}
                    onMove={(idx, dir) => moveMonthlyReward("instant", idx, dir)}
                    onRemove={(idx) => removeMonthlyReward("instant", idx)}
                  />

                  <div className="shop-lo-monthly-savebar">
                    <span className="shop-lo-subnote">
                      {dirty
                        ? "当前有未保存的月卡修改，点击「发布上线」将直接保存并热同步到所有游戏服。"
                        : state?.hasUnpublished
                          ? "草稿已保存，点击「发布上线」同步至线上游戏服。"
                          : "月卡配置已与线上版本同步。"}
                    </span>
                    <div style={{ display: "flex", gap: 8 }}>
                      <Button secondary disabled={busy || !dirty} onClick={saveDraft}>
                        <Save size={14} />保存草稿
                      </Button>
                      <Button disabled={busy} onClick={() => { setError(""); setPublishOpen(true); }}>
                        <Rocket size={14} />保存并发布上线
                      </Button>
                    </div>
                  </div>

                  {/* Direct grant console + copyable LP/OP commands */}
                  <div className="shop-lo-card" style={{ padding: 12 }}>
                    <h3>非购买通道 · 活动直发月卡 & LP/OP 指令</h3>
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <div className="shop-lo-cmd-box">
                        <span>LuckPerms 直授：{lpCmd}</span>
                        <button type="button" className="shop-lo-btn-sm" onClick={() => copyText(lpCmd)}><Copy size={12} />复制</button>
                      </div>
                      <div className="shop-lo-cmd-box">
                        <span>游戏内 OP 指令：{opCmd}</span>
                        <button type="button" className="shop-lo-btn-sm" onClick={() => copyText(opCmd)}><Copy size={12} />复制</button>
                      </div>
                    </div>

                    <form onSubmit={submitMonthlyGrant} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 8, marginTop: 6 }}>
                      <Field label="玩家游戏 ID / UUID">
                        <input placeholder="例如 Steve 或 36 位 UUID" value={grantPlayer} onChange={(e) => setGrantPlayer(e.target.value)} />
                      </Field>
                      <Field label="发放天数">
                        <input type="number" min={1} max={365} value={grantDays} onChange={(e) => setGrantDays(e.target.value)} />
                      </Field>
                      <Field label="发放原因（写审计）">
                        <input value={grantReason} onChange={(e) => setGrantReason(e.target.value)} />
                      </Field>
                      <Field label="幂等单号（可选）">
                        <input placeholder="留空自动生成" value={grantKey} onChange={(e) => setGrantKey(e.target.value)} />
                      </Field>
                      <div style={{ display: "flex", alignItems: "flex-end", gap: 10 }}>
                        <label style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12.5, paddingBottom: 7 }}>
                          <input type="checkbox" checked={grantInstant} onChange={(e) => setGrantInstant(e.target.checked)} />
                          含立得奖励
                        </label>
                        <Button type="submit" disabled={busy}>
                          <Send size={14} />直发月卡
                        </Button>
                      </div>
                    </form>

                    {state?.recentGrants?.length > 0 && (
                      <table className="shop-lo-table">
                        <thead>
                          <tr><th>单号</th><th>玩家</th><th>天数</th><th>渠道</th><th>状态</th><th>原因 / 回执</th></tr>
                        </thead>
                        <tbody>
                          {state.recentGrants.slice(0, 8).map((g) => (
                            <tr key={g.grantId}>
                              <td className="shop-lo-mono">{g.grantId}</td>
                              <td>{g.playerName || g.playerUuid}</td>
                              <td>+{g.days}天{g.includeInstant ? " (含立得)" : ""}</td>
                              <td>{g.source}</td>
                              <td>
                                <Badge tone={g.status === "APPLIED" ? "ok" : g.status === "REJECTED_CAP" ? "danger" : "warn"}>
                                  {g.status}
                                </Badge>
                              </td>
                              <td>{g.resultNote || g.reason}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </>
              )}

              {/* SHELF WORKSPACE (Quota / TeamExchange / Gem / Package / Weapon) */}
              {activeShelfMeta && (
                <>
                  <div className="shop-lo-shelf-toolbar">
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <label className="adm-search-box" style={{ minWidth: 210 }}>
                        <Search size={14} />
                        <input
                          placeholder="搜索商品名称 / ID / 物品…"
                          value={searchText}
                          onChange={(e) => setSearchText(e.target.value)}
                        />
                      </label>
                      <select
                        className="shop-lo-inline-select"
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                      >
                        <option value="all">全部 ({activeOffers.length})</option>
                        <option value="on">在售 ({activeOffers.filter((o) => o.enabled).length})</option>
                        <option value="off">已下架 ({activeOffers.filter((o) => !o.enabled).length})</option>
                      </select>
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        type="button"
                        className="shop-lo-btn-sm"
                        onClick={() => {
                          const allChecked = filteredOffers.length > 0 && filteredOffers.every((o) => checkedIds[o.id]);
                          const next = {};
                          if (!allChecked) filteredOffers.forEach((o) => { next[o.id] = true; });
                          setCheckedIds(next);
                        }}
                      >
                        <Check size={12} />全选当前
                      </button>
                      <button
                        type="button"
                        className="shop-lo-btn-sm"
                        disabled={!palette.length} onClick={() => addOfferFromCatalog(palette[0])}
                      >
                        <Plus size={12} />新增商品
                      </button>
                    </div>
                  </div>

                  {checkedList.length > 0 && (
                    <div className="shop-lo-batchbar">
                      <strong>已选 {checkedList.length} 项：</strong>
                      <button type="button" className="shop-lo-btn-sm" onClick={() => batchUpdate((o) => ({ ...o, enabled: true }))}>批量上架</button>
                      <button type="button" className="shop-lo-btn-sm" onClick={() => batchUpdate((o) => ({ ...o, enabled: false }))}>批量下架</button>
                      <button
                        type="button"
                        className="shop-lo-btn-sm"
                        onClick={() => batchUpdate((o) => ({ ...o, oldPrice: Math.max(o.oldPrice, o.price), price: Math.max(1, Math.round(o.price * 0.8)) }))}
                      >
                        统一 8 折
                      </button>
                      <button
                        type="button"
                        className="shop-lo-btn-sm"
                        onClick={() => batchUpdate((o) => ({ ...o, price: o.oldPrice > o.price ? o.oldPrice : o.price, oldPrice: 0 }))}
                      >
                        恢复原价
                      </button>
                      <button
                        type="button"
                        className="shop-lo-btn-sm is-danger"
                        onClick={() => batchUpdate(() => null)}
                      >
                        批量删除
                      </button>
                    </div>
                  )}

                  {filteredOffers.length === 0 ? (
                    <Empty title="当前货架暂无商品" subtitle="可从右侧「快捷上架」或「背包抓物」一键加入商品。" />
                  ) : (
                    <div className="shop-lo-rows">
                      {filteredOffers.map((offer, idx) => {
                        const discount =
                          offer.oldPrice > offer.price && offer.oldPrice > 0
                            ? Math.round(100 * (1 - offer.price / offer.oldPrice))
                            : 0;
                        return (
                          <div
                            key={offer.id}
                            className={`shop-lo-row ${selectedOfferId === offer.id ? "is-selected" : ""} ${!offer.enabled ? "is-disabled" : ""}`}
                            style={{ "--rarity": RARITY_COLOR[offer.rarity || 4] }}
                          >
                            {/* Line 1: select + reorder + rarity + name + actions */}
                            <div className="shop-lo-row-top">
                              <input
                                type="checkbox"
                                checked={!!checkedIds[offer.id]}
                                onChange={(e) => setCheckedIds((m) => ({ ...m, [offer.id]: e.target.checked }))}
                              />
                              <button type="button" className="shop-lo-btn-sm" disabled={idx === 0} onClick={() => moveOffer(offer.id, -1)}><ArrowUp size={12} /></button>
                              <button type="button" className="shop-lo-btn-sm" disabled={idx === filteredOffers.length - 1} onClick={() => moveOffer(offer.id, 1)}><ArrowDown size={12} /></button>
                              <select
                                className="shop-lo-inline-select"
                                value={offer.rarity}
                                onChange={(e) => updateOffer(offer.id, { rarity: Number(e.target.value) })}
                              >
                                {RARITIES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                              </select>
                              <input
                                className="shop-lo-inline-input"
                                style={{ flex: 1, minWidth: 140, fontWeight: 600 }}
                                value={offer.name}
                                onChange={(e) => updateOffer(offer.id, { name: e.target.value })}
                              />
                              <span className="shop-lo-kind-tag">{KIND_LABELS[offer.kind] || offer.kind}</span>
                              {discount > 0 && <span className="shop-lo-discount">-{discount}%</span>}
                              <button
                                type="button"
                                className={`shop-lo-btn-sm ${offer.newBadge ? "is-active" : ""}`}
                                onClick={() => updateOffer(offer.id, { newBadge: !offer.newBadge })}
                              >
                                NEW
                              </button>
                              <button
                                type="button"
                                className={`shop-lo-switch ${offer.enabled ? "is-on" : ""}`}
                                title={offer.enabled ? "已上架（点击下架）" : "已下架（点击上架）"}
                                onClick={() => updateOffer(offer.id, { enabled: !offer.enabled })}
                              />
                            </div>

                            {/* Line 2: inline price / oldPrice / qty / stock / cycle / timer / edit / copy / del */}
                            <div className="shop-lo-row-bottom">
                              <label className="shop-lo-row-field">
                                现价({activeShelfMeta.currencyLabel})
                                <input
                                  type="number"
                                  min={0}
                                  className="shop-lo-inline-input"
                                  value={toDisplayPrice(offer.price, activeShelfMeta.cents)}
                                  onChange={(e) => updateOffer(offer.id, { price: fromDisplayPrice(e.target.value, activeShelfMeta.cents) })}
                                />
                              </label>
                              <label className="shop-lo-row-field">
                                原价
                                <input
                                  type="number"
                                  min={0}
                                  className="shop-lo-inline-input"
                                  value={toDisplayPrice(offer.oldPrice, activeShelfMeta.cents)}
                                  onChange={(e) => updateOffer(offer.id, { oldPrice: fromDisplayPrice(e.target.value, activeShelfMeta.cents) })}
                                />
                              </label>
                              <label className="shop-lo-row-field">
                                每份×
                                <input
                                  type="number"
                                  min={1}
                                  className="shop-lo-inline-input"
                                  style={{ width: 58 }}
                                  value={offer.quantity}
                                  onChange={(e) => updateOffer(offer.id, { quantity: Math.max(1, Number(e.target.value) || 1) })}
                                />
                              </label>
                              <label className="shop-lo-row-field">
                                库存(-1无限)
                                <input
                                  type="number"
                                  min={-1}
                                  className="shop-lo-inline-input"
                                  style={{ width: 58 }}
                                  value={offer.stock}
                                  onChange={(e) => updateOffer(offer.id, { stock: Number(e.target.value) })}
                                />
                              </label>
                              <select
                                className="shop-lo-inline-select"
                                value={offer.cycle}
                                onChange={(e) => updateOffer(offer.id, { cycle: e.target.value })}
                              >
                                {CYCLES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                              </select>
                              <label className="shop-lo-row-field">
                                倒计时(天)
                                <input
                                  type="number"
                                  min={0}
                                  className="shop-lo-inline-input"
                                  style={{ width: 52 }}
                                  value={offer.timerDays || 0}
                                  onChange={(e) => updateOffer(offer.id, { timerDays: Math.max(0, Number(e.target.value) || 0) })}
                                />
                              </label>
                              <div style={{ marginLeft: "auto", display: "flex", gap: 5 }}>
                                <button
                                  type="button"
                                  className={`shop-lo-btn-sm ${selectedOfferId === offer.id ? "is-active" : ""}`}
                                  onClick={() => {
                                    setSelectedOfferId(offer.id);
                                    setDockTab("inspector");
                                  }}
                                >
                                  <SlidersHorizontal size={12} />详情
                                </button>
                                <button type="button" className="shop-lo-btn-sm" onClick={() => duplicateOffer(offer)}><Copy size={12} /></button>
                                <button type="button" className="shop-lo-btn-sm is-danger" onClick={() => deleteOffer(offer.id)}><Trash2 size={12} /></button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* QUOTA LEDGER WORKSPACE */}
          {channel === "quota-ledger" && (
            <div className="shop-lo-card">
              <h3>{ledgerName}账本</h3>
              <Field label="账户类型">
                <select disabled={busy} value={ledgerAsset} onChange={(e) => {
                  setQuotaAccounts([]); setLedgerAsset(e.target.value); setNotice("");
                }}>
                  <option value="weapon_chip_credit">武库配额</option>
                  <option value="warzone_points">战区点数</option>
                </select>
              </Field>
              <form onSubmit={submitQuotaAdjust} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
                <Field label="玩家游戏 ID / UUID">
                  <input value={adjPlayer} onChange={(e) => setAdjPlayer(e.target.value)} placeholder="玩家名或 UUID" />
                </Field>
                <Field label="操作">
                  <select value={adjAction} onChange={(e) => setAdjAction(e.target.value)}>
                    <option value="add">发放 (+)</option>
                    <option value="deduct">扣除 (-)</option>
                  </select>
                </Field>
                <Field label="数量">
                  <input type="number" min={1} max={1000000} value={adjAmount} onChange={(e) => setAdjAmount(e.target.value)} />
                </Field>
                <Field label="原因">
                  <input value={adjReason} onChange={(e) => setAdjReason(e.target.value)} />
                </Field>
                <div style={{ display: "flex", alignItems: "flex-end" }}>
                  <Button type="submit" disabled={busy}>执行调账</Button>
                </div>
              </form>

              <div style={{ display: "flex", gap: 8 }}>
                <input
                  className="shop-lo-inline-input"
                  style={{ flex: 1 }}
                  placeholder="按玩家名或 UUID 筛选账户…"
                  value={quotaQuery}
                  onChange={(e) => setQuotaQuery(e.target.value)}
                />
                <Button secondary onClick={() => loadQuotaAccounts(quotaQuery)}>查询</Button>
              </div>

              {quotaAccounts.length === 0 ? (
                <Empty title="暂无账户" subtitle="首笔入账后将在此显示。" />
              ) : (
                <table className="shop-lo-table">
                  <thead>
                    <tr><th>玩家 UUID</th><th>当前余额</th><th>累计获得</th><th>累计消费</th><th>更新时间</th></tr>
                  </thead>
                  <tbody>
                    {quotaAccounts.map((a) => (
                      <tr key={a.playerUuid}>
                        <td className="shop-lo-mono">{a.playerUuid}</td>
                        <td><strong>{a.balance}</strong></td>
                        <td>{a.lifetimeEarned}</td>
                        <td>{a.lifetimeSpent}</td>
                        <td>{fmtTime(a.updatedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* AUDIT WORKSPACE */}
          {channel === "audit" && (
            <div className="shop-lo-card">
              <h3>采购中心发布与直发审计日志</h3>
              <table className="shop-lo-table">
                <thead>
                  <tr><th>时间</th><th>操作人</th><th>动作</th><th>版本</th><th>详情</th></tr>
                </thead>
                <tbody>
                  {(state?.auditLogs || []).map((log) => (
                    <tr key={log.id}>
                      <td>{fmtTime(log.createdAt)}</td>
                      <td className="shop-lo-mono">{log.operatorId}</td>
                      <td><Badge>{log.action}</Badge></td>
                      <td>{log.revision > 0 ? `#${log.revision}` : "—"}</td>
                      <td className="shop-lo-mono" style={{ maxWidth: 360, wordBreak: "break-all" }}>
                        {typeof log.detail === "string" ? log.detail : JSON.stringify(log.detail)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* RIGHT DOCK: 1-Click Official Catalog / Operator Bag / Advanced Property Inspector */}
        <aside className="shop-lo-card shop-lo-dock">
          <div className="shop-lo-dock-tabs">
            <button type="button" className={`shop-lo-dock-tab ${dockTab === "catalog" ? "is-active" : ""}`} onClick={() => setDockTab("catalog")}>
              <Sparkles size={12} /> 快捷上架
            </button>
            <button type="button" className={`shop-lo-dock-tab ${dockTab === "bag" ? "is-active" : ""}`} onClick={() => setDockTab("bag")}>
              <Backpack size={12} /> 背包抓物
            </button>
            <button type="button" className={`shop-lo-dock-tab ${dockTab === "inspector" ? "is-active" : ""}`} onClick={() => setDockTab("inspector")}>
              <SlidersHorizontal size={12} /> 详情编辑
            </button>
          </div>

          {dockTab === "catalog" && (
            <div className="shop-lo-palette">
              <div style={{display:"flex", gap:6}}>
                <input className="shop-lo-inline-input" style={{minWidth:0, flex:1}} placeholder="名称、枪包或型号"
                  value={catalogSearch} onChange={(e) => setCatalogSearch(e.target.value)} />
                <select className="shop-lo-inline-select" aria-label="筛选枪包" value={pack} onChange={(e) => setPack(e.target.value)}>
                  <option value="">全部枪包</option>
                  {packs.map(ns => <option key={ns} value={ns}>{ns}</option>)}
                </select>
              </div>
              {channel === "featured" ? (
                <div className="shop-lo-dock-context">
                  当前正在编辑 <strong>精选 · 月卡</strong>：点击「+ 每日」或「+ 立得」直接加入月卡奖励（不会跳转页面）。
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: 12, color: "var(--muted, #71717a)" }}>
                  {channel === "warzone" && <>每次可兑换一件枪械、模组或配件。战区点数在撤离或死亡结算后入账。<br /></>}点击「+ 上架」添加到当前货架「{activeTabObj?.label || "武库配额交易"}」。
                </p>
              )}
              {palette.map((tpl) => (
                <div key={tpl.catalogKey} className="shop-lo-palette-item" style={{ "--rarity": RARITY_COLOR[tpl.rarity || 4] }}>
                  <div className="shop-lo-palette-info">
                    <div className="shop-lo-palette-name">{tpl.name}</div>
                    <div className="shop-lo-palette-sub">
                      {KIND_LABELS[tpl.kind] || tpl.kind} · 默认 ×{tpl.defaultQty}
                      {tpl.itemRef && <div className="shop-lo-mono">{tpl.itemRef}</div>}
                      {channel !== "featured" && (isPackItem(tpl) && (channel !== "warzone" || !tpl.defaultPrice)
                        ? " · 上架时定价" : channel === "warzone" ? ` · ${tpl.defaultPrice || 32} 战区点数` : ` · 参考价 ${tpl.defaultPrice}`)}
                    </div>
                  </div>
                  {channel === "featured" ? (
                    <div className="shop-lo-palette-actions">
                      <button
                        type="button"
                        className="shop-lo-btn-sm is-active"
                        title="加入月卡每日手动领取奖励"
                        onClick={() => addMonthlyReward("daily", makeRewardFromTemplate(tpl, tpl.kind === "VIRTUAL_ASSET" && tpl.assetKey?.startsWith("supply_ticket") ? 1 : tpl.defaultQty))}
                      >
                        <Plus size={11} />每日
                      </button>
                      <button
                        type="button"
                        className="shop-lo-btn-sm"
                        title="加入月卡立得一次性奖励"
                        onClick={() => addMonthlyReward("instant", makeRewardFromTemplate(tpl))}
                      >
                        <Plus size={11} />立得
                      </button>
                    </div>
                  ) : (
                    <button type="button" className="shop-lo-btn-sm" onClick={() => addOfferFromCatalog(tpl)}>
                      <Plus size={12} />上架
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {dockTab === "bag" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  className="shop-lo-inline-input"
                  style={{ flex: 1, minWidth: 0 }}
                  placeholder="管理员游戏 ID（或执行 /shop admin bag）"
                  value={bagQuery}
                  onChange={(e) => setBagQuery(e.target.value)}
                />
                <Button secondary disabled={bagBusy} onClick={loadOperatorBag}>
                  {bagBusy ? "读取中…" : "拉取"}
                </Button>
              </div>
              {bagData ? (
                <div className="shop-lo-palette">
                  <div className="shop-lo-pill is-live">
                    通道：{bagData.channel === "live" ? "在线节点实时" : "命令快照"} · {bagData.gameId || bagData.playerUuid}
                  </div>
                  {(bagData.slots || []).length === 0 ? (
                    <Empty title="背包为空" subtitle="请把待上架的物品/枪械放入背包后重新拉取。" />
                  ) : (
                    bagData.slots.map((slot, i) => (
                      <div key={`${slot.slot}-${i}`} className="shop-lo-palette-item" style={{ "--rarity": RARITY_COLOR[slot.defaultRarity || 4] }}>
                        <div className="shop-lo-palette-info">
                          <div className="shop-lo-palette-name">{slot.name || slot.itemId} ×{slot.amount}</div>
                          <div className="shop-lo-palette-sub">
                            {slot.slot} · {slot.gunId || slot.itemId}
                          </div>
                        </div>
                        {channel === "featured" ? (
                          <div className="shop-lo-palette-actions">
                            <button
                              type="button"
                              className="shop-lo-btn-sm is-active"
                              disabled={bagBusy || slot.savable === false}
                              onClick={() => addMonthlyRewardFromBagSlot("daily", slot)}
                            >
                              <Plus size={11} />每日
                            </button>
                            <button
                              type="button"
                              className="shop-lo-btn-sm"
                              disabled={bagBusy || slot.savable === false}
                              onClick={() => addMonthlyRewardFromBagSlot("instant", slot)}
                            >
                              <Plus size={11} />立得
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="shop-lo-btn-sm"
                            disabled={bagBusy || slot.savable === false}
                            onClick={() => addOfferFromBagSlot(slot)}
                          >
                            <Plus size={12} />上架
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: 12, color: "var(--muted, #71717a)" }}>
                  支持实时拉取在线管理员背包，或在游戏内执行 <code>/shop admin bag</code> 上报安全模板化快照（枪械自动剥离实例 ID）。
                </p>
              )}
            </div>
          )}

          {dockTab === "inspector" && (
            selectedOffer ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
                <div className="shop-lo-pill is-muted">商品 ID：{selectedOffer.id}</div>
                <Field label="商品名称">
                  <input value={selectedOffer.name} onChange={(e) => updateOffer(selectedOffer.id, { name: e.target.value })} />
                </Field>
                <Field label="分类副标题">
                  <input value={selectedOffer.typeLabel || ""} onChange={(e) => updateOffer(selectedOffer.id, { typeLabel: e.target.value })} />
                </Field>
                <Field label="图标路径">
                  <input className="shop-lo-mono" value={selectedOffer.icon || ""} onChange={(e) => updateOffer(selectedOffer.id, { icon: e.target.value })} />
                </Field>
                <Field label="交付类型">
                  <select
                    value={selectedOffer.kind}
                    onChange={(e) => {
                      const nextKind = e.target.value;
                      const defaults = applyRewardKindChange(
                        {
                          kind: selectedOffer.kind,
                          count: selectedOffer.quantity,
                          itemId: selectedOffer.itemId,
                          itemRef: selectedOffer.itemRef,
                          templateSnbt: selectedOffer.templateSnbt,
                          assetKey: selectedOffer.assetKey,
                          currency: selectedOffer.rewardCurrency,
                          amountCents: selectedOffer.amountCents,
                          playerXp: selectedOffer.playerXp,
                          permissionNode: selectedOffer.permissionNode,
                          permissionDurationSeconds: selectedOffer.permissionDurationSeconds,
                        },
                        nextKind,
                      );
                      updateOffer(selectedOffer.id, {
                        kind: nextKind,
                        itemId: defaults.itemId || "",
                        itemRef: defaults.itemRef || "",
                        templateSnbt: defaults.templateSnbt || "",
                        assetKey: defaults.assetKey || "",
                        rewardCurrency: defaults.currency || "",
                        amountCents: defaults.amountCents || 0,
                        playerXp: defaults.playerXp || 0,
                        permissionNode: defaults.permissionNode || "",
                        permissionDurationSeconds: defaults.permissionDurationSeconds || 0,
                        deliveryMode: defaults.deliveryMode || "INVENTORY",
                      });
                    }}
                  >
                    {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                  </select>
                </Field>
                {selectedOffer.kind === "ITEM_TEMPLATE" && (
                  <>
                    <Field label="物品 ID (itemId)">
                      <input className="shop-lo-mono" value={selectedOffer.itemId || ""} onChange={(e) => updateOffer(selectedOffer.id, { itemId: e.target.value, itemRef: "" })} />
                    </Field>
                    {isPackItem(selectedOffer) && <>
                      <Field label={selectedOffer.templateSnbt ? "枪包型号（以背包模板为准）" : "枪包型号"}>
                        <input list="shop-models" className="shop-lo-mono" placeholder="命名空间:型号" disabled={!!selectedOffer.templateSnbt}
                          value={selectedOffer.itemRef || ""} onChange={(e) => updateOffer(selectedOffer.id, { itemRef: e.target.value })} />
                      </Field>
                      <datalist id="shop-models">
                        {catalog.filter(t => t.itemId === selectedOffer.itemId && t.itemRef).map(t =>
                          <option key={t.catalogKey} value={t.itemRef}>{t.name}</option>)}
                      </datalist>
                    </>}
                    <Field label="模板 SNBT（可选，枪械/带组件物品）">
                      <textarea rows={3} className="shop-lo-mono" value={selectedOffer.templateSnbt || ""} onChange={(e) => updateOffer(selectedOffer.id, { templateSnbt: e.target.value })} />
                    </Field>
                  </>
                )}
                {selectedOffer.kind === "VIRTUAL_ASSET" && (
                  <Field label="虚拟资产键 (assetKey)">
                    <select value={selectedOffer.assetKey || "supply_ticket_limited"} onChange={(e) => updateOffer(selectedOffer.id, { assetKey: e.target.value })}>
                      <option value="supply_ticket_limited">限定武器补给券 (supply_ticket_limited)</option>
                      <option value="supply_ticket_standard">常驻武器补给券 (supply_ticket_standard)</option>
                      <option value="weapon_chip_credit">武库配额 (weapon_chip_credit)</option>
                    </select>
                  </Field>
                )}
                {selectedOffer.kind === "CURRENCY" && (
                  <Field label="发放信用点数量（每份）">
                    <input
                      type="number"
                      min={1}
                      value={toDisplayPrice(selectedOffer.amountCents || selectedOffer.quantity * 100, true)}
                      onChange={(e) => {
                        const cents = fromDisplayPrice(e.target.value, true);
                        updateOffer(selectedOffer.id, { rewardCurrency: "CREDIT", amountCents: cents, quantity: Math.max(1, Math.round(cents / 100)) });
                      }}
                    />
                  </Field>
                )}
                {selectedOffer.kind === "PERMISSION" && (
                  <>
                    <Field label="LuckPerms 权限节点">
                      <input className="shop-lo-mono" value={selectedOffer.permissionNode || ""} onChange={(e) => updateOffer(selectedOffer.id, { permissionNode: e.target.value })} />
                    </Field>
                    <Field label="有效期（秒，0 为永久）">
                      <input type="number" min={0} value={selectedOffer.permissionDurationSeconds || 0} onChange={(e) => updateOffer(selectedOffer.id, { permissionDurationSeconds: Math.max(0, Number(e.target.value) || 0) })} />
                    </Field>
                  </>
                )}
                <Field label="交付通道">
                  <select value={selectedOffer.deliveryMode || "INVENTORY"} onChange={(e) => updateOffer(selectedOffer.id, { deliveryMode: e.target.value })}>
                    <option value="INVENTORY">优先背包（满则合寄邮箱）</option>
                    <option value="MAIL">直发游戏邮箱</option>
                  </select>
                </Field>
                <Field label="商品详情说明">
                  <textarea rows={2} value={selectedOffer.description || ""} onChange={(e) => updateOffer(selectedOffer.id, { description: e.target.value })} />
                </Field>
                <Field label="背景风味文案">
                  <textarea rows={2} value={selectedOffer.flavor || ""} onChange={(e) => updateOffer(selectedOffer.id, { flavor: e.target.value })} />
                </Field>
              </div>
            ) : (
              <Empty title="未选中商品" subtitle="在中间货架任意一行点击「详情」按钮，即可在此编辑模板 SNBT、交付方式与说明文案。" />
            )
          )}
        </aside>
      </div>

      {pricing && (
        <Modal title="设置商品售价" close={() => setPricing(null)}>
          <form style={{ display: "grid", gap: 12 }} onSubmit={(event) => {
            event.preventDefault();
            const amount = fromDisplayPrice(pricing.value, pricing.meta.cents);
            if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 100000000) return;
            addOfferFromCatalog(pricing.tpl, amount);
            setPricing(null);
          }}>
            <div>{pricing.tpl.name}<div className="shop-lo-mono">{pricing.tpl.itemRef}</div></div>
            <Field label={`售价（${pricing.meta.currencyLabel}）`}>
              <input autoFocus required type="number" step={pricing.meta.cents ? 0.01 : 1}
                min={pricing.meta.cents ? 0.01 : 1} max={pricing.meta.cents ? 1000000 : 100000000}
                value={pricing.value} onChange={(e) => setPricing({ ...pricing, value: e.target.value })} />
            </Field>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Button type="button" secondary onClick={() => setPricing(null)}>取消</Button>
              <Button type="submit" disabled={!pricing.value || busy}>添加到草稿</Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Publish modal */}
      {publishOpen && (
        <Modal title="发布采购中心 LiveOps 配置" close={() => setPublishOpen(false)}>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <p style={{ margin: 0, fontSize: 13 }}>
              发布后将保存当前草稿、生成新的不可变版本快照并写入审计日志。所有在线游戏服将在 30 秒内自动热同步，无需重启。
            </p>
            {error && <div className="shop-lo-banner is-err"><span>{error}</span></div>}
            <Field label="本次变更说明">
              <input
                placeholder="例如：将月卡每日奖励调整为限定武器补给券 ×1"
                value={changelog}
                onChange={(e) => setChangelog(e.target.value)}
              />
            </Field>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Button secondary onClick={() => setPublishOpen(false)}>取消</Button>
              <Button disabled={busy} onClick={publishNow}><Rocket size={14} />确认发布</Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Revisions modal */}
      {revisionsOpen && (
        <Modal title="历史发布版本与一键回滚" close={() => setRevisionsOpen(false)}>
          <table className="shop-lo-table">
            <thead>
              <tr><th>版本</th><th>发布时间</th><th>发布人</th><th>说明</th><th>操作</th></tr>
            </thead>
            <tbody>
              {(state?.revisions || []).map((r) => (
                <tr key={r.revision}>
                  <td><strong>#{r.revision}</strong></td>
                  <td>{fmtTime(r.publishedAt)}</td>
                  <td className="shop-lo-mono">{r.publishedBy}</td>
                  <td>{r.changelog}</td>
                  <td>
                    <Button secondary disabled={busy} onClick={() => rollbackTo(r.revision)}>
                      <RotateCcw size={13} />回滚
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Modal>
      )}
    </div>
  );
}
