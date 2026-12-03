import React, { useEffect, useMemo, useState } from "react";
import {
  Plus,
  RefreshCw,
  Copy,
  Eye,
  EyeOff,
  Rocket,
  RotateCcw,
  Backpack,
  Coins,
  Trash2,
  Save,
  Lock,
  Check,
  ClipboardPaste,
  X,
  Infinity as InfinityIcon,
} from "lucide-react";
import { Badge, Button, Empty, Field, Modal, PageHead } from "./components.jsx";
import { id as makeId } from "./format.js";
import "./pass-admin.css";

const RARITIES = [
  { value: 1, label: "1★ 灰白", color: "#9B9B9B" },
  { value: 2, label: "2★ 绿色", color: "#ABCE42" },
  { value: 3, label: "3★ 蓝色", color: "#26BBFD" },
  { value: 4, label: "4★ 紫色", color: "#9452FA" },
  { value: 5, label: "5★ 金色", color: "#FFBB03" },
  { value: 6, label: "6★ 橙红流光", color: "#FF7100" },
];

const RARITY_COLOR = Object.fromEntries(RARITIES.map((r) => [r.value, r.color]));

const TRACKS = [
  { key: "free", label: "一档 · 基础配给（免费）" },
  { key: "ration", label: "二档 · 源石配给" },
  { key: "custom", label: "三档 · 协议定制" },
];

const KIND_LABELS = {
  ITEM_TEMPLATE: "实体/枪械模板",
  CURRENCY: "信用点货币",
  VIRTUAL_ASSET: "虚拟资产",
  PLAYER_XP: "玩家经验",
  PERMISSION: "LP 权限/称号",
};

const TASK_GROUPS = [
  { key: "week", label: "周任务（每周重置）" },
  { key: "now", label: "当期任务（本季有效）" },
  { key: "act", label: "活动任务" },
  { key: "start", label: "启程任务（永久有效）" },
];

function toDatetimeLocal(ms) {
  if (!ms || ms <= 0) return "";
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDatetimeLocal(str) {
  if (!str) return 0;
  const ms = Date.parse(str);
  return Number.isFinite(ms) ? ms : 0;
}

function formatDate(ms) {
  if (!ms || ms <= 0) return "未排期";
  return new Date(ms).toLocaleString("zh-CN", { hour12: false });
}

function formatCredit(cents) {
  const num = (Number(cents || 0) / 100);
  return num.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
}

export default function PassManagement({ client, user }) {
  const [seasons, setSeasons] = useState([]);
  const [revisions, setRevisions] = useState([]);
  const [latestHead, setLatestHead] = useState({ revision: 0, checksum: "", previewChecksum: "" });
  const [virtualAssets, setVirtualAssets] = useState([]);
  const [metrics, setMetrics] = useState([]);
  const [selectedForPublish, setSelectedForPublish] = useState({});
  const [editing, setEditing] = useState(null);
  const [editorTab, setEditorTab] = useState("basic");
  const [levelRange, setLevelRange] = useState("1-10");
  const [slotEditor, setSlotEditor] = useState(null);
  const [showRevisions, setShowRevisions] = useState(false);
  const [changelog, setChangelog] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = async () => {
    const r = await client.request("/api/v1/admin/pass/seasons");
    const data = r.data || {};
    const list = data.seasons || [];
    setSeasons(list);
    setRevisions(data.revisions || []);
    setLatestHead(data.latestHead || { revision: 0, checksum: "", previewChecksum: "" });
    setVirtualAssets(data.virtualAssets || []);
    setMetrics(data.metrics || []);
    setSelectedForPublish((prev) => {
      const next = { ...prev };
      for (const s of list) {
        if (next[s.seasonId] === undefined) {
          next[s.seasonId] = s.status === "PUBLISHED" || (s.startsAt > 0 && s.endsAt > s.startsAt);
        }
      }
      return next;
    });
  };

  useEffect(() => {
    setLoading(true);
    load()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [client]);

  const createSeason = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const suffix = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const seasonId = `s_${suffix}_${Math.floor(Math.random() * 90 + 10)}`;
      const r = await client.request("/api/v1/admin/pass/seasons", {
        method: "POST",
        body: { seasonId, title: "新赛季通行证", useDefault: true },
      });
      await load();
      setEditing(structuredClone(r.data.draft));
      setEditorTab("basic");
      setNotice(`已创建 60 级 + 无限循环默认赛季草稿：${r.data.seasonId}`);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const cloneSeason = async (seasonId) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await client.request(`/api/v1/admin/pass/seasons/${encodeURIComponent(seasonId)}/clone`, {
        method: "POST",
        body: {},
      });
      await load();
      setEditing(structuredClone(r.data.draft));
      setEditorTab("basic");
      setNotice(`已一键克隆上一季 ${seasonId} → 新草稿 ${r.data.seasonId}（已清空排期时间防误发，请配置新时间）`);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const togglePreview = async (seasonId, enabled) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await client.request(`/api/v1/admin/pass/seasons/${encodeURIComponent(seasonId)}/preview`, {
        method: "PUT",
        body: { enabled },
      });
      await load();
      setNotice(
        enabled
          ? `已开启赛季 ${seasonId} 的管理员预览通道。管理员在游戏内输入 /pass preview on 即可提前查看（普通玩家不可见）。`
          : `已关闭赛季 ${seasonId} 的管理员预览通道。`,
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const saveDraft = async () => {
    if (!editing) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await client.request(`/api/v1/admin/pass/seasons/${encodeURIComponent(editing.seasonId)}`, {
        method: "PUT",
        body: editing,
      });
      setEditing(structuredClone(r.data.draft));
      await load();
      setNotice(`赛季 ${r.data.seasonId} 草稿已保存并校验通过。`);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const publishSelected = async () => {
    const ids = Object.entries(selectedForPublish)
      .filter(([, checked]) => checked)
      .map(([sid]) => sid);
    if (ids.length === 0) {
      setError("请至少勾选一个已配置排期时间的赛季再发布。");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await client.request("/api/v1/admin/pass/publish", {
        method: "POST",
        body: { seasonIds: ids, changelog: changelog.trim() || `发布 ${ids.join(", ")}` },
      });
      setChangelog("");
      await load();
      setNotice(`已发布不可变版本 Revision #${r.data.revision}（含 ${r.data.liveSeasons.length} 个无重叠排期赛季），游戏服将在轮询周期内热更新。`);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const rollbackRevision = async (rev) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await client.request(`/api/v1/admin/pass/rollback/${rev}`, { method: "POST" });
      await load();
      setShowRevisions(false);
      setNotice(`已一键回滚至历史版本 #${rev}，生成最新版本号 Revision #${r.data.revision}。`);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const previewSeason = seasons.find((s) => s.previewEnabled);

  return (
    <section className="pass-admin">
      <PageHead
        eyebrow="LIVEOPS · PROTOCOL PASS"
        title="协议通行证"
        subtitle="管理 60 级 + 满级无限循环赛季排期、管理员背包/虚拟奖励、1~6 星品质、LuckPerms 轨道权限与预览发布。"
      >
        <Button secondary disabled={busy || loading} onClick={() => { setError(""); load().catch((e) => setError(e.message)); }}>
          <RefreshCw size={16} />刷新
        </Button>
        {!editing && (
          <>
            <Button secondary disabled={busy} onClick={() => setShowRevisions(true)}>
              <RotateCcw size={16} />版本与回滚 ({revisions.length})
            </Button>
            <Button disabled={busy} onClick={createSeason}>
              <Plus size={16} />新建 60 级赛季
            </Button>
          </>
        )}
        {editing && (
          <>
            <Button secondary disabled={busy} onClick={() => setEditing(null)}>返回列表</Button>
            <Button disabled={busy} onClick={saveDraft}>
              <Save size={16} />保存草稿
            </Button>
          </>
        )}
      </PageHead>

      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="pass-notice" role="status">{notice}</p>}

      {!editing ? (
        <>
          <div className="pass-kpis">
            <div className="pass-kpi">
              <strong>#{latestHead.revision || 0}</strong>
              <span>当前线上不可变版本</span>
            </div>
            <div className="pass-kpi">
              <strong>{seasons.length}</strong>
              <span>赛季排期总数</span>
            </div>
            <div className="pass-kpi">
              <strong>{previewSeason ? previewSeason.title : "未开启"}</strong>
              <span>管理员预览通道（/pass preview on）</span>
            </div>
            <div className="pass-kpi">
              <strong>20,000 / 60,000</strong>
              <span>默认二档/三档独立定价（信用点）</span>
            </div>
          </div>

          <div className="pass-season-card">
            <div className="pass-season-meta">
              <strong>发布不可变线上排期（LiveOps Release）</strong>
              <span className="pass-season-sub">
                勾选下方要纳入线上排期的赛季；发布前后端自动校验时间区间无重叠与奖励 1~6 星品质合法（任务追踪暂缓接入，可留空发布）。
              </span>
            </div>
            <div className="pass-actions">
              <input
                value={changelog}
                onChange={(e) => setChangelog(e.target.value)}
                placeholder="本次发布说明（可选）"
                style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #d4d4d8", minWidth: 220 }}
              />
              <Button disabled={busy} onClick={publishSelected}>
                <Rocket size={16} />校验并发布线上版本
              </Button>
            </div>
          </div>

          {seasons.length === 0 ? (
            <Empty
              title="尚未创建通行证赛季"
              text="点击右上角「新建 60 级赛季」创建首期赛季，随后可通过一键克隆快速换季。"
            />
          ) : (
            <div className="pass-season-list">
              {seasons.map((s) => (
                <article key={s.seasonId} className={`pass-season-card${s.previewEnabled ? " is-preview" : ""}`}>
                  <div className="pass-season-meta">
                    <div className="pass-season-head">
                      <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={!!selectedForPublish[s.seasonId]}
                          onChange={(e) => setSelectedForPublish((old) => ({ ...old, [s.seasonId]: e.target.checked }))}
                        />
                        <h3>{s.title}</h3>
                      </label>
                      <Badge tone={s.status === "PUBLISHED" ? "sage" : "neutral"}>{s.status}</Badge>
                      <Badge tone="neutral">{s.seasonId}</Badge>
                      <Badge tone="neutral">{s.maxLevel} 级 + ∞ 循环</Badge>
                      {s.previewEnabled && <Badge tone="amber">管理员预览中</Badge>}
                    </div>
                    <div className="pass-season-sub">
                      <span>开启：{formatDate(s.startsAt)}</span>
                      <span>停售：{formatDate(s.salesCutoffAt)}</span>
                      <span>结束（转结算态）：{formatDate(s.endsAt)}</span>
                      <span>
                        定价：{formatCredit(s.draft?.offers?.ration?.priceCents)} / {formatCredit(s.draft?.offers?.custom?.priceCents)} 信用点
                      </span>
                      <span>奖励格：{s.draft?.rewards?.length || 0} · 任务：{s.draft?.tasks?.length || 0}</span>
                    </div>
                  </div>
                  <div className="pass-actions">
                    <Button
                      secondary
                      disabled={busy}
                      onClick={() => togglePreview(s.seasonId, !s.previewEnabled)}
                    >
                      {s.previewEnabled ? <><EyeOff size={15} />关闭预览</> : <><Eye size={15} />开启管理员预览</>}
                    </Button>
                    <Button secondary disabled={busy} onClick={() => cloneSeason(s.seasonId)}>
                      <Copy size={15} />一键克隆下一季
                    </Button>
                    <Button disabled={busy} onClick={() => { setEditing(structuredClone(s.draft)); setEditorTab("basic"); setError(""); setNotice(""); }}>
                      编辑配置
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      ) : (
        <PassSeasonEditor
          draft={editing}
          onChange={setEditing}
          editorTab={editorTab}
          setEditorTab={setEditorTab}
          levelRange={levelRange}
          setLevelRange={setLevelRange}
          metrics={metrics}
          virtualAssets={virtualAssets}
          modalOpen={!!slotEditor}
          onEditSlot={(slot) => setSlotEditor(slot)}
        />
      )}

      {slotEditor && editing && (
        <PassRewardSlotModal
          client={client}
          user={user}
          slot={slotEditor}
          virtualAssets={virtualAssets}
          onClose={() => setSlotEditor(null)}
          onSave={(rewardDef) => {
            setEditing((prev) => {
              const next = structuredClone(prev);
              if (slotEditor.isLoop) {
                next.loopRewards = { ...(next.loopRewards || {}), [slotEditor.track]: { ...rewardDef, level: 0, track: slotEditor.track } };
              } else {
                next.rewards = (next.rewards || []).filter((r) => !(r.level === slotEditor.level && r.track === slotEditor.track));
                next.rewards.push({ ...rewardDef, level: slotEditor.level, track: slotEditor.track });
              }
              return next;
            });
            setSlotEditor(null);
          }}
          onDelete={() => {
            setEditing((prev) => {
              const next = structuredClone(prev);
              if (slotEditor.isLoop) {
                const copy = { ...(next.loopRewards || {}) };
                delete copy[slotEditor.track];
                next.loopRewards = copy;
              } else {
                next.rewards = (next.rewards || []).filter((r) => !(r.level === slotEditor.level && r.track === slotEditor.track));
              }
              return next;
            });
            setSlotEditor(null);
          }}
        />
      )}

      {showRevisions && (
        <Modal title="协议通行证发布历史与一键回滚" close={() => setShowRevisions(false)} wide>
          {revisions.length === 0 ? (
            <Empty title="尚无发布记录" text="首次发布排期后会在此生成只读不可变版本号。" />
          ) : (
            <div className="pass-season-list">
              {revisions.map((rev) => (
                <div key={rev.revision} className="pass-season-card">
                  <div className="pass-season-meta">
                    <div className="pass-season-head">
                      <strong>Revision #{rev.revision}</strong>
                      <Badge tone="neutral">{rev.seasonCount} 个赛季</Badge>
                    </div>
                    <div className="pass-season-sub">
                      <span>发布人：{rev.publishedBy}</span>
                      <span>时间：{new Date(rev.publishedAt).toLocaleString("zh-CN", { hour12: false })}</span>
                      <span>说明：{rev.changelog || "—"}</span>
                    </div>
                  </div>
                  <Button secondary disabled={busy} onClick={() => rollbackRevision(rev.revision)}>
                    <RotateCcw size={15} />回滚到此版本
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}
    </section>
  );
}

function PassSeasonEditor({
  draft,
  onChange,
  editorTab,
  setEditorTab,
  levelRange,
  setLevelRange,
  metrics,
  virtualAssets,
  modalOpen,
  onEditSlot,
}) {
  const [copiedNode, setCopiedNode] = useState("");
  const [copiedReward, setCopiedReward] = useState(null);
  const maxLv = Math.max(10, Number(draft.maxLevel || 60));

  useEffect(() => {
    if (!copiedReward || modalOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setCopiedReward(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [copiedReward, modalOpen]);

  const copyReward = (reward) => {
    if (!reward) return;
    const clone = structuredClone(reward);
    delete clone.level;
    delete clone.track;
    setCopiedReward(clone);
  };

  const updateCopiedCount = (rawValue) => {
    const count = Math.max(1, Number(rawValue) || 1);
    setCopiedReward((old) => {
      if (!old) return old;
      const unitCents = old.count > 0 && old.amountCents > 0 ? Math.round(old.amountCents / old.count) : 100;
      return {
        ...old,
        count,
        amountCents: old.kind === "CURRENCY" ? count * unitCents : old.amountCents,
        playerXp: old.kind === "PLAYER_XP" ? count : old.playerXp,
      };
    });
  };

  const pasteRewardToSlot = ({ isLoop, level, track }) => {
    if (!copiedReward) return;
    const next = structuredClone(draft);
    const entry = { ...structuredClone(copiedReward), level: isLoop ? 0 : level, track };
    if (isLoop) {
      next.loopRewards = { ...(next.loopRewards || {}), [track]: entry };
    } else {
      next.rewards = (next.rewards || []).filter((r) => !(r.level === level && r.track === track));
      next.rewards.push(entry);
    }
    onChange(next);
  };

  const rangeOptions = useMemo(() => {
    const out = [];
    for (let start = 1; start <= maxLv; start += 10) {
      const end = Math.min(maxLv, start + 9);
      out.push(`${start}-${end}`);
    }
    out.push("loop");
    return out;
  }, [maxLv]);

  const rewardMap = useMemo(() => {
    const m = {};
    for (const r of draft.rewards || []) {
      m[`${r.level}:${r.track}`] = r;
    }
    return m;
  }, [draft.rewards]);

  const economy = useMemo(() => {
    const tracks = { free: { count: 0, s5: 0, s6: 0, credit: 0 }, ration: { count: 0, s5: 0, s6: 0, credit: 0 }, custom: { count: 0, s5: 0, s6: 0, credit: 0 } };
    for (const r of draft.rewards || []) {
      const t = tracks[r.track];
      if (!t) continue;
      t.count++;
      if (r.rarity === 5) t.s5++;
      if (r.rarity === 6) t.s6++;
      if (r.kind === "CURRENCY") t.credit += Number(r.amountCents || 0);
    }
    return tracks;
  }, [draft.rewards]);

  const copyLp = (node) => {
    navigator.clipboard?.writeText(node);
    setCopiedNode(node);
    setTimeout(() => setCopiedNode(""), 1500);
  };

  const visibleLevels = useMemo(() => {
    if (levelRange === "loop") return [];
    const [a, b] = levelRange.split("-").map(Number);
    const list = [];
    for (let lv = a; lv <= Math.min(maxLv, b); lv++) list.push(lv);
    return list;
  }, [levelRange, maxLv]);

  const updateOffer = (track, patch) => {
    onChange({
      ...draft,
      offers: {
        ...draft.offers,
        [track]: { ...(draft.offers?.[track] || {}), ...patch },
      },
    });
  };

  return (
    <>
      <nav className="pass-subtabs" aria-label="通行证编辑子页">
        <button type="button" className={editorTab === "basic" ? "active" : ""} onClick={() => setEditorTab("basic")}>
          1. 排期、定价与 LP 权限
        </button>
        <button type="button" className={editorTab === "rewards" ? "active" : ""} onClick={() => setEditorTab("rewards")}>
          2. 奖励矩阵（1–{maxLv} 级 + ∞ 循环）
        </button>
        <button type="button" className={editorTab === "tasks" ? "active" : ""} onClick={() => setEditorTab("tasks")}>
          3. 通行证任务（6周渐进 + 启程）
        </button>
      </nav>

      {editorTab === "basic" && (
        <>
          <div className="pass-form-grid">
            <Field label="赛季 ID（唯一不可复用）">
              <input value={draft.seasonId} disabled />
            </Field>
            <Field label="赛季主题名称">
              <input value={draft.title} onChange={(e) => onChange({ ...draft, title: e.target.value })} placeholder="例如：蘑境" />
            </Field>
            <Field label="赛季开启时间 (startsAt)">
              <input
                type="datetime-local"
                value={toDatetimeLocal(draft.startsAt)}
                onChange={(e) => onChange({ ...draft, startsAt: fromDatetimeLocal(e.target.value) })}
              />
            </Field>
            <Field label="高级配给停售时间 (salesCutoffAt)">
              <input
                type="datetime-local"
                value={toDatetimeLocal(draft.salesCutoffAt)}
                onChange={(e) => onChange({ ...draft, salesCutoffAt: fromDatetimeLocal(e.target.value) })}
              />
            </Field>
            <Field label="赛季结束 / 进入结算态时间 (endsAt)">
              <input
                type="datetime-local"
                value={toDatetimeLocal(draft.endsAt)}
                onChange={(e) => onChange({ ...draft, endsAt: fromDatetimeLocal(e.target.value) })}
              />
            </Field>
            <Field label="最大等级（默认 60）">
              <input
                type="number"
                min={10}
                max={200}
                value={draft.maxLevel}
                onChange={(e) => onChange({ ...draft, maxLevel: Number(e.target.value) || 60 })}
              />
            </Field>
            <Field label="每级所需经验">
              <input
                type="number"
                min={100}
                value={draft.xpPerLevel}
                onChange={(e) => onChange({ ...draft, xpPerLevel: Number(e.target.value) || 1000 })}
              />
            </Field>
            <Field label="满级循环经验步长（0 为关闭循环）">
              <input
                type="number"
                min={0}
                value={draft.loopXpStep}
                onChange={(e) => onChange({ ...draft, loopXpStep: Number(e.target.value) || 0 })}
              />
            </Field>
            <Field label="每日日常任务经验上限（默认 1000）">
              <input
                type="number"
                min={0}
                value={draft.dailyKillXpCap}
                onChange={(e) => onChange({ ...draft, dailyKillXpCap: Number(e.target.value) || 1000 })}
              />
            </Field>
          </div>

          <div className="pass-offers-grid">
            {[
              { key: "ration", heading: "二档 · 源石配给（独立购买）", defaultPrice: 20000 },
              { key: "custom", heading: "三档 · 协议定制（独立购买）", defaultPrice: 60000 },
            ].map(({ key, heading, defaultPrice }) => {
              const offer = draft.offers?.[key] || {};
              const lpNode = `deuterium.pass.season.${draft.seasonId}.${key}`;
              return (
                <div key={key} className="pass-offer-box">
                  <strong>{heading}</strong>
                  <Field label="信用点价格（整点，自动换算分）">
                    <input
                      type="number"
                      min={0}
                      value={Math.round((offer.priceCents ?? defaultPrice * 100) / 100)}
                      onChange={(e) => updateOffer(key, { priceCents: Math.max(0, Number(e.target.value) || 0) * 100 })}
                    />
                  </Field>
                  <Field label="开通一次性赠送经验（如协议定制 12500）">
                    <input
                      type="number"
                      min={0}
                      value={offer.bonusXp ?? 0}
                      onChange={(e) => updateOffer(key, { bonusXp: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </Field>
                  <Field label="持有轨道经验加成（%）">
                    <input
                      type="number"
                      min={0}
                      max={200}
                      value={offer.xpBonusPercent ?? 3}
                      onChange={(e) => updateOffer(key, { xpBonusPercent: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </Field>
                  <div>
                    <div style={{ fontSize: 12, color: "#71717a", marginBottom: 4 }}>
                      LuckPerms 所有权节点（第三方活动授此权限即自动解锁）
                    </div>
                    <div className="pass-lp-pill">
                      <span>{lpNode}</span>
                      <button type="button" onClick={() => copyLp(lpNode)} style={{ border: "none", background: "transparent", cursor: "pointer" }}>
                        {copiedNode === lpNode ? <Check size={14} /> : <Copy size={14} />}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {editorTab === "rewards" && (
        <>
          <div className="pass-kpis">
            {TRACKS.map((t) => (
              <div key={t.key} className="pass-kpi">
                <strong>{economy[t.key].count} / {maxLv} 格</strong>
                <span>
                  {t.label} · 5★ {economy[t.key].s5} · 6★ {economy[t.key].s6}
                  {economy[t.key].credit > 0 ? ` · 含信用点 ${formatCredit(economy[t.key].credit)}` : ""}
                </span>
              </div>
            ))}
          </div>

          <div className="pass-range-bar">
            {rangeOptions.map((opt) => (
              <button
                key={opt}
                type="button"
                className={levelRange === opt ? "active" : ""}
                onClick={() => setLevelRange(opt)}
              >
                {opt === "loop" ? "∞ 满级循环奖励" : `LV.${opt}`}
              </button>
            ))}
          </div>

          {copiedReward && (
            <div className="pass-clipboard-bar" role="status">
              <div className="pass-clipboard-info">
                <ClipboardPaste size={16} color="#b45309" />
                <span className="pass-rarity-tag" style={{ background: RARITY_COLOR[copiedReward.rarity] || "#9B9B9B" }}>
                  {copiedReward.rarity}★
                </span>
                <strong>{copiedReward.name}</strong>
                <label className="pass-clipboard-qty">
                  粘贴数量
                  <input
                    type="number"
                    min={1}
                    value={copiedReward.count}
                    onChange={(e) => updateCopiedCount(e.target.value)}
                  />
                </label>
                <span style={{ fontSize: 12, color: "#78716c" }}>
                  点击任意空位直接粘贴（跨分页有效），点击已有格右上角「覆盖」可替换，按 Esc 取消
                </span>
              </div>
              <Button secondary onClick={() => setCopiedReward(null)}>
                <X size={14} />清空剪贴板
              </Button>
            </div>
          )}

          <div className="pass-matrix">
            <div className="pass-matrix-head">等级</div>
            {TRACKS.map((t) => (
              <div key={t.key} className="pass-matrix-head">{t.label}</div>
            ))}

            {levelRange === "loop" ? (
              <>
                <div className="pass-matrix-lv is-milestone">
                  <InfinityIcon size={18} />&nbsp;循环
                </div>
                {TRACKS.map((t) => {
                  const reward = draft.loopRewards?.[t.key];
                  return (
                    <RewardCell
                      key={t.key}
                      reward={reward}
                      copiedReward={copiedReward}
                      onCopy={() => copyReward(reward)}
                      onPaste={() => pasteRewardToSlot({ isLoop: true, level: 0, track: t.key })}
                      onClick={() => onEditSlot({ isLoop: true, level: 0, track: t.key, current: reward })}
                    />
                  );
                })}
              </>
            ) : (
              visibleLevels.map((lv) => (
                <React.Fragment key={lv}>
                  <div className={`pass-matrix-lv${lv % 10 === 0 ? " is-milestone" : ""}`}>LV.{lv}</div>
                  {TRACKS.map((t) => {
                    const reward = rewardMap[`${lv}:${t.key}`];
                    return (
                      <RewardCell
                        key={`${lv}:${t.key}`}
                        reward={reward}
                        copiedReward={copiedReward}
                        onCopy={() => copyReward(reward)}
                        onPaste={() => pasteRewardToSlot({ isLoop: false, level: lv, track: t.key })}
                        onClick={() => onEditSlot({ isLoop: false, level: lv, track: t.key, current: reward })}
                      />
                    );
                  })}
                </React.Fragment>
              ))
            )}
          </div>
        </>
      )}

      {editorTab === "tasks" && (
        <div className="pass-task-table">
          <div className="pass-notice">
            周任务模板会按赛季开启时间自动分为 6 周（第一周～第六周）随时间逐步开放；当期任务与活动任务可留空。
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <Button
              secondary
              onClick={() =>
                onChange({
                  ...draft,
                  tasks: [
                    ...(draft.tasks || []),
                    {
                      id: `task_${makeId().slice(0, 8)}`,
                      group: "week",
                      title: "新任务",
                      metric: "days",
                      goal: 1,
                      xp: 1000,
                      route: "",
                      permanentWeekly: false,
                    },
                  ],
                })
              }
            >
              <Plus size={15} />新增任务
            </Button>
          </div>
          {(draft.tasks || []).map((task, idx) => {
            const patchTask = (patch) => {
              const next = [...draft.tasks];
              next[idx] = { ...next[idx], ...patch };
              onChange({ ...draft, tasks: next });
            };
            return (
              <div key={task.id || idx} className="pass-task-row">
                <select value={task.group} onChange={(e) => patchTask({ group: e.target.value })}>
                  {TASK_GROUPS.map((g) => <option key={g.key} value={g.key}>{g.label.split("（")[0]}</option>)}
                </select>
                <input value={task.title} onChange={(e) => patchTask({ title: e.target.value })} placeholder="任务描述文案" />
                <select value={task.metric} onChange={(e) => patchTask({ metric: e.target.value })}>
                  {(metrics.length > 0 ? metrics : [{ metric: task.metric, label: task.metric }]).map((m) => (
                    <option key={m.metric} value={m.metric}>{m.label} ({m.metric})</option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  value={task.goal}
                  onChange={(e) => patchTask({ goal: Math.max(1, Number(e.target.value) || 1) })}
                  title="目标数值"
                />
                <input
                  type="number"
                  min={0}
                  value={task.xp}
                  onChange={(e) => patchTask({ xp: Math.max(0, Number(e.target.value) || 0) })}
                  title="奖励经验"
                />
                <input
                  value={task.route || ""}
                  onChange={(e) => patchTask({ route: e.target.value })}
                  placeholder="跳转(如pve)"
                />
                <button
                  type="button"
                  aria-label="删除任务"
                  onClick={() => onChange({ ...draft, tasks: draft.tasks.filter((_, i) => i !== idx) })}
                  style={{ border: "none", background: "transparent", cursor: "pointer", color: "#ef4444" }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function RewardCell({ reward, copiedReward, onCopy, onPaste, onClick }) {
  if (!reward) {
    if (copiedReward) {
      const pasteColor = RARITY_COLOR[copiedReward.rarity] || "#d97706";
      return (
        <div className="pass-empty-split">
          <button
            type="button"
            className="pass-empty-paste"
            style={{ "--rarity-color": pasteColor }}
            onClick={onPaste}
            title={`一键粘贴：${copiedReward.name} ×${copiedReward.count}`}
          >
            <ClipboardPaste size={14} />
            <span>粘贴 {copiedReward.name} ×{copiedReward.count}</span>
          </button>
          <button type="button" className="pass-empty-edit" onClick={onClick} title="打开配置弹窗新建其他奖励">
            + 编辑
          </button>
        </div>
      );
    }
    return (
      <button type="button" className="pass-slot-btn is-empty" onClick={onClick}>
        + 配置奖励
      </button>
    );
  }
  const color = RARITY_COLOR[reward.rarity] || "#9B9B9B";
  return (
    <div
      role="button"
      tabIndex={0}
      className="pass-slot-btn"
      style={{ "--rarity-color": color }}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick();
        }
      }}
    >
      <div className="pass-slot-top">
        <span className="pass-rarity-tag" style={{ background: color }}>{reward.rarity}★</span>
        <span className="pass-slot-actions">
          <span style={{ color: "#71717a", marginRight: 2 }}>{KIND_LABELS[reward.kind] || reward.kind}</span>
          <button
            type="button"
            className="pass-slot-chip"
            title="复制此格奖励以便粘贴到其他空位"
            onClick={(e) => {
              e.stopPropagation();
              onCopy();
            }}
          >
            <Copy size={11} />复制
          </button>
          {copiedReward && (
            <button
              type="button"
              className="pass-slot-chip is-paste"
              title={`用「${copiedReward.name} ×${copiedReward.count}」覆盖此格`}
              onClick={(e) => {
                e.stopPropagation();
                onPaste();
              }}
            >
              覆盖
            </button>
          )}
        </span>
      </div>
      <div className="pass-slot-name">{reward.name}</div>
      <div className="pass-slot-qty">×{reward.count}{reward.kind === "CURRENCY" ? ` (${formatCredit(reward.amountCents)}信用点)` : ""}</div>
    </div>
  );
}

function PassRewardSlotModal({ client, user, slot, virtualAssets, onClose, onSave, onDelete }) {
  const initial = slot.current || {
    kind: "ITEM_TEMPLATE",
    icon: "wbox",
    itemId: "",
    itemRef: "",
    templateSnbt: "",
    currency: "CREDIT",
    amountCents: 10000,
    assetKey: "",
    permissionNode: "",
    permissionDurationSeconds: 0,
    playerXp: 1000,
    deliveryMode: "INVENTORY",
    name: "",
    count: 1,
    rarity: 4,
    tooltip: "",
  };
  const [sourceTab, setSourceTab] = useState(initial.kind === "ITEM_TEMPLATE" ? "bag" : "virtual");
  const [form, setForm] = useState(structuredClone(initial));
  const [playerQuery, setPlayerQuery] = useState(user?.gameId || "");
  const [bagState, setBagState] = useState({ channel: "", serverId: "", playerUuid: "", sessionEpoch: "", slots: [] });
  const [bagBusy, setBagBusy] = useState(false);
  const [bagError, setBagError] = useState("");
  const [bagHint, setBagHint] = useState("");

  const loadBag = async (channel = "auto") => {
    setBagBusy(true);
    setBagError("");
    setBagHint("");
    try {
      const qs = new URLSearchParams({ channel });
      if (playerQuery.trim()) qs.set("player", playerQuery.trim());
      const r = await client.request(`/api/v1/admin/pass/operator-bag?${qs.toString()}`);
      setBagState(r.data || { slots: [] });
      setBagHint(
        r.data?.channel === "snapshot"
          ? `已读取 /pass admin bag 兜底快照（节点 ${r.data.serverId}，枪械已剥离实例 ID）`
          : `已实时拉取在线背包（节点 ${r.data.serverId} · 玩家 ${r.data.gameId}），点选格子自动模板化入库`,
      );
    } catch (e) {
      setBagError(e.message);
    } finally {
      setBagBusy(false);
    }
  };

  const pickBagSlot = async (item) => {
    if (!item.savable) return;
    if (bagState.channel === "snapshot") {
      setForm((old) => ({
        ...old,
        kind: "ITEM_TEMPLATE",
        name: item.name || item.itemId,
        itemId: item.itemId,
        templateSnbt: item.templateSnbt || "",
        count: Math.max(1, item.amount || 1),
        rarity: item.defaultRarity || old.rarity || 4,
        tooltip: item.gunId ? `枪械模板 (${item.gunId})，领取时自动分配唯一实例 ID` : old.tooltip,
      }));
      setBagHint(`已选中模板物品：${item.name}（可直接下方调整数量与 1~6 星品质）`);
      return;
    }
    setBagBusy(true);
    setBagError("");
    try {
      const r = await client.request("/api/v1/admin/pass/operator-bag/capture", {
        method: "POST",
        body: {
          clientRequestId: `pass_${makeId()}`,
          serverId: bagState.serverId,
          playerUuid: bagState.playerUuid,
          sessionEpoch: bagState.sessionEpoch,
          slot: item.slot,
          fingerprint: item.fingerprint,
        },
      });
      const captured = r.data || {};
      setForm((old) => ({
        ...old,
        kind: "ITEM_TEMPLATE",
        name: captured.displayName || item.name || item.itemId,
        itemId: captured.itemId || item.itemId,
        itemRef: captured.itemRef || "",
        templateSnbt: captured.templateSnbt || "",
        count: Math.max(1, item.amount || 1),
        rarity: old.rarity || 4,
      }));
      setBagHint(`已安全捕获并模板化入库：${captured.displayName || item.name}（请在下方指定 1~6 星品质后保存）`);
    } catch (e) {
      setBagError(e.message);
    } finally {
      setBagBusy(false);
    }
  };

  const pickVirtualAsset = (asset) => {
    setForm((old) => ({
      ...old,
      kind: asset.kind,
      name: asset.displayName,
      icon: asset.defaultIcon || old.icon,
      itemId: asset.kind === "ITEM_TEMPLATE" ? (asset.itemId || "") : "",
      itemRef: "",
      templateSnbt: "",
      rarity: asset.defaultRarity || old.rarity,
      currency: asset.currency || "CREDIT",
      assetKey: asset.kind === "VIRTUAL_ASSET" ? asset.assetKey : "",
      permissionNode: asset.kind === "PERMISSION" ? (asset.permissionNode || "") : "",
      deliveryMode: "INVENTORY",
      tooltip: asset.tooltip || "",
      count: asset.kind === "CURRENCY" ? 500 : asset.kind === "PLAYER_XP" ? 1000 : 1,
      amountCents: asset.kind === "CURRENCY" ? 500 * (asset.unitCents || 100) : 0,
      playerXp: asset.kind === "PLAYER_XP" ? 1000 : 0,
    }));
  };

  const title = slot.isLoop
    ? `配置满级无限循环奖励 · ${TRACKS.find((t) => t.key === slot.track)?.label}`
    : `配置 LV.${slot.level} 奖励 · ${TRACKS.find((t) => t.key === slot.track)?.label}`;

  return (
    <Modal title={title} close={onClose} wide>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="pass-subtabs">
          <button type="button" className={sourceTab === "bag" ? "active" : ""} onClick={() => setSourceTab("bag")}>
            <Backpack size={14} style={{ verticalAlign: "-2px", marginRight: 4 }} />从我的游戏背包选（实体/枪械）
          </button>
          <button type="button" className={sourceTab === "virtual" ? "active" : ""} onClick={() => setSourceTab("virtual")}>
            <Coins size={14} style={{ verticalAlign: "-2px", marginRight: 4 }} />快捷奖励库（经验卡 / 补给券 / 信用点 / 材料 / 权限）
          </button>
        </div>

        {sourceTab === "bag" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <input
                value={playerQuery}
                onChange={(e) => setPlayerQuery(e.target.value)}
                placeholder="留空默认读当前管理员，或输入在线游戏 ID"
                style={{ flex: 1, minWidth: 200, padding: "7px 10px", borderRadius: 8, border: "1px solid #d4d4d8" }}
              />
              <Button secondary disabled={bagBusy} onClick={() => loadBag("auto")}>读取我的游戏背包</Button>
              <Button secondary disabled={bagBusy} onClick={() => loadBag("snapshot")}>读取 /pass admin bag 快照</Button>
            </div>
            {bagError && <p className="form-error" style={{ margin: 0 }}>{bagError}</p>}
            {bagHint && <p className="pass-notice" style={{ margin: 0 }}>{bagHint}</p>}
            {bagState.slots?.filter((s) => s.itemId).length > 0 && (
              <div className="pass-bag-grid">
                {bagState.slots.filter((s) => s.itemId).map((s) => (
                  <button
                    key={s.slot}
                    type="button"
                    className="pass-bag-item"
                    disabled={!s.savable || bagBusy}
                    onClick={() => pickBagSlot(s)}
                  >
                    <strong style={{ fontSize: 12 }}>{s.name || s.itemId}</strong>
                    {s.name && s.name !== s.itemId && (
                      <span style={{ fontSize: 10, color: "#a1a1aa", wordBreak: "break-all" }}>{s.itemId}</span>
                    )}
                    <span style={{ fontSize: 11, color: "#71717a" }}>{s.slot} · ×{s.amount}</span>
                    {s.mmoItem && <span style={{ fontSize: 10, color: "#2563eb" }}>MMO 物品（自动模板化防复制）</span>}
                    {!s.savable && <span style={{ fontSize: 10, color: "#dc2626" }}>{s.reason || "不可入库"}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="pass-bag-grid">
            {virtualAssets.map((a) => (
              <button key={a.assetKey} type="button" className="pass-bag-item" onClick={() => pickVirtualAsset(a)}>
                <strong style={{ fontSize: 13 }}>{a.displayName}</strong>
                <span style={{ fontSize: 11, color: "#71717a" }}>
                  {KIND_LABELS[a.kind] || a.kind}{a.itemId ? ` · ${a.itemId}` : ""}
                </span>
                <span style={{ fontSize: 11, color: "#52525b" }}>{a.tooltip}</span>
              </button>
            ))}
          </div>
        )}

        <div className="pass-form-grid" style={{ padding: 12 }}>
          <Field label="奖励展示名称">
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="例如：M4A1 定制版 / 信用点" />
          </Field>
          <Field label="数量 / 金额">
            <input
              type="number"
              min={1}
              value={form.count}
              onChange={(e) => {
                const count = Math.max(1, Number(e.target.value) || 1);
                setForm({
                  ...form,
                  count,
                  amountCents: form.kind === "CURRENCY" ? count * 100 : form.amountCents,
                  playerXp: form.kind === "PLAYER_XP" ? count : form.playerXp,
                });
              }}
            />
          </Field>
          {form.kind === "ITEM_TEMPLATE" && (
            <>
              <Field label="物品 ID">
                <input value={form.itemId} onChange={(e) => setForm({ ...form, itemId: e.target.value })} placeholder="minecraft:diamond" />
              </Field>
              <Field label="交付方式">
                <select value={form.deliveryMode || "INVENTORY"} onChange={(e) => setForm({ ...form, deliveryMode: e.target.value })}>
                  <option value="INVENTORY">优先背包（满则自动合寄邮箱）</option>
                  <option value="MAIL">直接发送邮箱</option>
                </select>
              </Field>
            </>
          )}
          {form.kind === "PERMISSION" && (
            <>
              <Field label="LuckPerms 权限节点">
                <input value={form.permissionNode} onChange={(e) => setForm({ ...form, permissionNode: e.target.value })} placeholder="deuterium.title.mogu" />
              </Field>
              <Field label="有效期秒数（0 为永久）">
                <input
                  type="number"
                  min={0}
                  value={form.permissionDurationSeconds || 0}
                  onChange={(e) => setForm({ ...form, permissionDurationSeconds: Math.max(0, Number(e.target.value) || 0) })}
                />
              </Field>
            </>
          )}
          <Field label="悬浮提示说明（可选，虚拟奖励建议填写）">
            <input value={form.tooltip || ""} onChange={(e) => setForm({ ...form, tooltip: e.target.value })} placeholder="鼠标悬停该格子时显示的说明" />
          </Field>
        </div>

        <div>
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>指定该奖励格子品质（1~6 星，1:1 映射游戏内 AtomItemCard 品质色与 6 星流光）</div>
          <div className="pass-rarity-picker">
            {RARITIES.map((r) => (
              <button
                key={r.value}
                type="button"
                className={`pass-rarity-opt${form.rarity === r.value ? " selected" : ""}`}
                onClick={() => setForm({ ...form, rarity: r.value })}
              >
                <span className="pass-rarity-swatch" style={{ background: r.color }} />
                {r.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 6 }}>
          {slot.current ? (
            <Button secondary onClick={onDelete}><Trash2 size={15} />清空该格</Button>
          ) : <span />}
          <div style={{ display: "flex", gap: 8 }}>
            <Button secondary onClick={onClose}>取消</Button>
            <Button
              disabled={!form.name.trim() || (form.kind === "ITEM_TEMPLATE" && !form.itemId.trim() && !form.templateSnbt.trim() && !(form.itemRef || "").trim())}
              onClick={() => onSave(form)}
            >
              确认填入此格
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
