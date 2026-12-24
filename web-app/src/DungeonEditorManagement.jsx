import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  RefreshCw,
  Upload,
  Search,
  X,
  Pencil,
  Layers,
  Server,
  Box,
  CheckCircle2,
  Clock3,
  AlertCircle,
  LoaderCircle,
} from "lucide-react";
import { Badge, Button, Empty, Field, Modal, PageHead } from "./components.jsx";
import { api } from "./dungeon-editor/api.ts";
import { bindDungeonEditorClient } from "./dungeon-editor/editorSession.ts";
import "./dungeon-admin.css";

const DungeonEditorApp = lazy(() => import("./dungeon-editor/App.tsx"));

function formatTime(ms) {
  if (!ms) return "—";
  try {
    return new Date(ms).toLocaleString("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
}

function formatSize(bytes) {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function modeLabel(mode) {
  if (mode === "ENDLESS") return "无尽模式";
  if (mode === "STAGE_ROUTES") return "阶段副本";
  if (mode === "OPEN_ZONE") return "单人开放战区";
  if (mode === "WAVE_ARENA") return "波次挑战";
  return mode || "阶段副本";
}

export default function DungeonEditorManagement({ client, navigate, search = "" }) {
  bindDungeonEditorClient(client);

  const activeDungeonId = useMemo(() => {
    const id = new URLSearchParams(search).get("dungeon");
    return id ? id.trim() : "";
  }, [search]);

  if (activeDungeonId) {
    return (
      <div className="dungeon-editor-host">
        <Suspense
          fallback={
            <div className="dungeon-editor-loading" role="status">
              <LoaderCircle className="spin" size={26} />
              <span>正在载入副本编辑器工作区…</span>
            </div>
          }
        >
          <DungeonEditorApp
            client={client}
            initialDungeonId={activeDungeonId}
            onSelectDungeon={(nextId) => {
              if (nextId && nextId !== activeDungeonId) {
                navigate(`/admin?section=dungeons&dungeon=${encodeURIComponent(nextId)}`);
              }
            }}
            onBackToList={() => navigate("/admin?section=dungeons")}
          />
        </Suspense>
      </div>
    );
  }

  return <DungeonListPage client={client} navigate={navigate} />;
}

function DungeonListPage({ client, navigate }) {
  bindDungeonEditorClient(client);
  const [dungeons, setDungeons] = useState([]);
  const [connection, setConnection] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("ALL");
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importError, setImportError] = useState("");
  const fileInputRef = useRef(null);
  const aliveRef = useRef(true);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setBusy(true);
    setError("");
    const controller = new AbortController();
    try {
      const [listResult, connResult] = await Promise.allSettled([
        api.listDungeons(controller.signal),
        api.connectionStatus(null, controller.signal),
      ]);
      if (!aliveRef.current) return;
      if (listResult.status === "fulfilled") {
        setDungeons(Array.isArray(listResult.value) ? listResult.value : []);
      } else {
        throw listResult.reason;
      }
      if (connResult.status === "fulfilled") {
        setConnection(connResult.value);
      }
    } catch (err) {
      if (aliveRef.current) {
        setError(err?.message || "读取副本列表失败");
      }
    } finally {
      if (aliveRef.current) {
        setLoading(false);
        setBusy(false);
      }
    }
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) void load(true);
    }, 15000);
    return () => {
      aliveRef.current = false;
      window.clearInterval(timer);
    };
  }, [load]);

  const nodes = connection?.nodes || [];
  const onlineNodes = nodes.filter((n) => n.state === "ONLINE");
  const authorityLabel = !nodes.length
    ? "未配置权威节点"
    : onlineNodes.length === nodes.length
      ? `${onlineNodes.map((n) => n.nodeId).join(", ")} · 在线`
      : onlineNodes.length > 0
        ? `部分在线 (${onlineNodes.length}/${nodes.length})`
        : `${nodes.map((n) => n.nodeId).join(", ")} · 离线`;
  const authorityTone = !nodes.length
    ? "neutral"
    : onlineNodes.length === nodes.length
      ? "sage"
      : onlineNodes.length > 0
        ? "amber"
        : "red";

  const stats = useMemo(() => {
    const published = dungeons.filter((d) => d.publishedRevision > 0).length;
    const pending = dungeons.filter((d) => d.draftRevision > d.publishedRevision).length;
    const withScene = dungeons.filter((d) => Boolean(d.sceneSha256)).length;
    return { total: dungeons.length, published, pending, withScene };
  }, [dungeons]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return dungeons.filter((d) => {
      if (filter === "PUBLISHED" && !(d.publishedRevision > 0)) return false;
      if (filter === "DRAFT" && d.publishedRevision > 0) return false;
      if (filter === "MODIFIED" && !(d.publishedRevision > 0 && d.draftRevision > d.publishedRevision)) return false;
      if (filter === "STAGE_ROUTES" && d.orchestrationMode !== "STAGE_ROUTES") return false;
      if (filter === "OPEN_ZONE" && d.orchestrationMode !== "OPEN_ZONE") return false;
      if (filter === "WAVE_ARENA" && d.orchestrationMode !== "WAVE_ARENA") return false;
      if (filter === "ENDLESS" && d.orchestrationMode !== "ENDLESS") return false;
      if (!q) return true;
      return `${d.displayName || ""} ${d.id || ""} ${d.sourceNode || ""} ${d.provider || ""} ${modeLabel(d.orchestrationMode)}`
        .toLowerCase()
        .includes(q);
    });
  }, [dungeons, filter, query]);

  const handleImportSubmit = async (e) => {
    e.preventDefault();
    setImportError("");
    let parsed;
    try {
      parsed = JSON.parse(importText);
    } catch {
      setImportError("JSON 格式无效，请检查内容。");
      return;
    }
    if (!parsed || typeof parsed !== "object" || !parsed.id || !parsed.content) {
      setImportError("导入对象须包含 id、displayName 与 content 字段。");
      return;
    }
    setBusy(true);
    try {
      const created = await api.importDungeon({
        id: String(parsed.id),
        displayName: String(parsed.displayName || parsed.id),
        provider: parsed.provider ? String(parsed.provider) : undefined,
        orchestrationMode: parsed.orchestrationMode ? String(parsed.orchestrationMode) : undefined,
        content: parsed.content,
        scene: parsed.scene,
      });
      setImportOpen(false);
      setImportText("");
      setNotice(`已导入副本「${created.displayName}」(${created.id})。`);
      await load();
    } catch (err) {
      setImportError(err?.message || "导入失败");
    } finally {
      setBusy(false);
    }
  };

  const handleImportFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      setImportText(text);
      setImportError("");
    } catch {
      setImportError("无法读取所选文件。");
    }
  };

  return (
    <section className="dungeon-admin">
      <PageHead
        eyebrow="PVE DUNGEON AUTHORING"
        title="副本编辑器"
        subtitle="集中管理所有 PVE 副本草稿、3D 场景快照、任务编排与权威节点发布。"
      >
        <Badge tone={authorityTone}>
          <Server size={13} />
          {authorityLabel}
        </Badge>
        <Button secondary disabled={busy || loading} onClick={() => void load()}>
          <RefreshCw size={15} />
          刷新
        </Button>
        <Button secondary disabled={busy} onClick={() => { setImportError(""); setImportOpen(true); }}>
          <Upload size={15} />
          导入副本
        </Button>
      </PageHead>

      <div className="dungeon-summary">
        <div className="dungeon-stat-card">
          <span className="dungeon-stat-label">全部副本</span>
          <strong>{stats.total}</strong>
          <small>含 3D 场景 {stats.withScene} 个</small>
        </div>
        <div className="dungeon-stat-card">
          <span className="dungeon-stat-label">已发布副本</span>
          <strong>{stats.published}</strong>
          <small>可追溯历史版本与回执</small>
        </div>
        <div className="dungeon-stat-card">
          <span className="dungeon-stat-label">待发布改动</span>
          <strong>{stats.pending}</strong>
          <small>草稿版本高于已发布版本</small>
        </div>
        <div className="dungeon-stat-card">
          <span className="dungeon-stat-label">权威节点</span>
          <strong>{onlineNodes.length}/{nodes.length}</strong>
          <small>{nodes.length ? nodes.map((n) => n.nodeId).join(" · ") : "未连接游戏节点"}</small>
        </div>
      </div>

      <div className="adm-toolbar">
        <div className="adm-toolbar-left">
          <div className="adm-pill-group" role="group" aria-label="按副本状态筛选">
            {[
              ["ALL", `全部 (${dungeons.length})`],
              ["PUBLISHED", `已发布 (${stats.published})`],
              ["DRAFT", `未发布 (${dungeons.length - stats.published})`],
              ["MODIFIED", "有未发布修改"],
              ["STAGE_ROUTES", "阶段副本"],
              ["OPEN_ZONE", "单人开放战区"],
              ["WAVE_ARENA", "波次挑战"],
              ["ENDLESS", "无尽模式"],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={filter === key ? "is-active" : ""}
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <label className="adm-search-box">
            <Search size={15} />
            <input
              aria-label="搜索副本"
              placeholder="搜索副本名称、ID 或来源节点…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className="adm-search-clear"
                aria-label="清空搜索"
                onClick={() => setQuery("")}
              >
                <X size={14} />
              </button>
            )}
          </label>
        </div>
      </div>

      {error && (
        <p className="notice-box" role="alert">
          <AlertCircle size={16} /> {error}
        </p>
      )}
      {notice && (
        <p className="dungeon-notice" role="status">
          <CheckCircle2 size={16} /> {notice}
        </p>
      )}

      {loading ? (
        <div className="dungeon-list-loading" role="status">
          <LoaderCircle className="spin" size={20} />
          <span>正在读取副本列表…</span>
        </div>
      ) : filtered.length === 0 ? (
        <Empty
          title={dungeons.length ? "没有匹配的副本" : "还没有副本"}
          text={
            dungeons.length
              ? "切换筛选状态或清空关键词后重试。"
              : "连接 PVE 权威节点后会自动同步已有模板，也可以点击右上角「导入副本」上传 JSON。"
          }
        />
      ) : (
        <div className="panel table-wrap dungeon-table-wrap">
          <table>
            <thead>
              <tr>
                <th>副本</th>
                <th>模式 / 场景</th>
                <th>版本状态</th>
                <th>来源与更新</th>
                <th style={{ width: 130 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => {
                const hasUnpublished = item.publishedRevision > 0 && item.draftRevision > item.publishedRevision;
                const isPublished = item.publishedRevision > 0;
                return (
                  <tr key={item.id}>
                    <td>
                      <div className="dungeon-name-cell">
                        <span className="dungeon-icon-badge" aria-hidden="true">
                          <Box size={18} />
                        </span>
                        <div className="dungeon-name-copy">
                          <strong>{item.displayName}</strong>
                          <small className="dungeon-mono">{item.id}</small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="dungeon-badges">
                        <Badge tone={item.orchestrationMode === "ENDLESS" ? "amber" : "neutral"}>
                          <Layers size={12} />
                          {modeLabel(item.orchestrationMode)}
                        </Badge>
                        <Badge tone={item.sceneSha256 ? "sage" : "neutral"}>
                          {item.sceneSha256 ? "场景已同步" : "待同步场景"}
                        </Badge>
                      </div>
                      <small className="dungeon-sub">{item.provider || "deuterium:default"}</small>
                    </td>
                    <td>
                      <div className="dungeon-badges">
                        {!isPublished ? (
                          <Badge tone="amber">仅草稿</Badge>
                        ) : hasUnpublished ? (
                          <Badge tone="amber">有未发布修改</Badge>
                        ) : (
                          <Badge tone="sage">已同步发布</Badge>
                        )}
                      </div>
                      <small className="dungeon-sub">
                        草稿 v{item.draftRevision} · {isPublished ? `发布 v${item.publishedRevision}` : "尚未发布"}
                      </small>
                    </td>
                    <td>
                      <div className="dungeon-meta-cell">
                        <span>{item.sourceNode || "—"}</span>
                        <small>
                          <Clock3 size={12} /> {formatTime(item.updatedAtEpochMillis)} · {formatSize(item.sizeBytes)}
                        </small>
                      </div>
                    </td>
                    <td>
                      <Button
                        onClick={() =>
                          navigate(`/admin?section=dungeons&dungeon=${encodeURIComponent(item.id)}`)
                        }
                      >
                        <Pencil size={14} />
                        编辑
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {importOpen && (
        <Modal
          title="导入副本 JSON"
          close={() => { if (!busy) setImportOpen(false); }}
          wide
          dismissOnBackdrop={false}
        >
          <form className="dungeon-import-form" onSubmit={handleImportSubmit}>
            <p className="muted" style={{ marginTop: 0 }}>
              支持导入包含 <code>id</code>、<code>displayName</code>、<code>content</code>（及可选 <code>scene</code>）的完整副本定义 JSON。已存在同 ID 副本时不会覆盖现有草稿。
            </p>
            <div className="button-row" style={{ marginBottom: 12 }}>
              <Button secondary type="button" onClick={() => fileInputRef.current?.click()}>
                <Upload size={14} />
                从本地文件载入
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                hidden
                onChange={handleImportFile}
              />
            </div>
            <Field label="副本定义 JSON">
              <textarea
                rows={12}
                required
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder='{"id":"demo_dungeon","displayName":"示例副本","orchestrationMode":"STAGE_ROUTES","content":{...}}'
                style={{ fontFamily: "ui-monospace, monospace", fontSize: 12 }}
              />
            </Field>
            {importError && (
              <p className="auth-error" role="alert">
                {importError}
              </p>
            )}
            <div className="button-row">
              <Button secondary type="button" disabled={busy} onClick={() => setImportOpen(false)}>
                取消
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "正在导入…" : "确认导入"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
