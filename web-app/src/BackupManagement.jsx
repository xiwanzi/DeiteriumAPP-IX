import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArchiveRestore,
  CheckCircle2,
  Clock3,
  Cloud,
  Eye,
  FileCheck2,
  Globe2,
  HardDrive,
  LoaderCircle,
  Lock,
  LockOpen,
  MapPin,
  Pin,
  PinOff,
  Play,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  UserCheck,
  UserX,
} from "lucide-react";
import { Badge, Button, Empty, Field, Modal, PageHead } from "./components.jsx";
import { CopyButton } from "./AdminPrimitives.jsx";
import {
  computeRegionFiles,
  createBackupApi,
  formatBytes,
  formatRelative,
  formatShortClock,
  formatTime,
  makeOperationId,
} from "./backup-api.js";

const TRIGGER_META = {
  death: { label: "死亡瞬间", tone: "red" },
  switch: { label: "切服屏障", tone: "blue" },
  quit: { label: "安全退服", tone: "neutral" },
  periodic: { label: "定时快照", tone: "sage" },
  pre_rollback: { label: "回档保底", tone: "amber" },
};

const LAYER_META = {
  L1_PLAYER: "L1 玩家背包",
  L1_SQLITE: "L1.5 SQLite",
  L2_DB: "L2 数据库",
  L3_WORLD: "L3 世界地图",
  L4_CONFIG: "L4 配置",
  S3_COLD: "S3 冷备",
};

const QA_STATUS_META = {
  LOCAL_PASS: { label: "本机通过", tone: "sage" },
  PARTIAL: { label: "部分验证", tone: "blue" },
  PENDING_HOST: { label: "待真机", tone: "amber" },
  WAITING_P2: { label: "待 P2", tone: "neutral" },
  WAITING_P3: { label: "待 P3", tone: "neutral" },
};

export default function BackupManagement({ client, user }) {
  const permissions = user?.permissions || [];
  const hasManage = permissions.includes("platform.admin") || permissions.includes("backup.manage");
  const hasRollback = permissions.includes("platform.admin") || permissions.includes("backup.rollback");

  const api = useMemo(() => {
    const forceMock = import.meta.env.DEV && new URLSearchParams(location.search).get("backupMock") === "1";
    return createBackupApi(client, { forceMock });
  }, [client]);

  const [activeTab, setActiveTab] = useState("overview");
  const [isMock, setIsMock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [error, setError] = useState("");

  // Overview & Runs
  const [overview, setOverview] = useState(null);
  const canManage = hasManage && (isMock || overview?.agents?.some((agent) => agent.status === "ONLINE"));
  const canRollback = hasRollback && (isMock || overview?.assets?.some((asset) => asset.onlineRollbackEnabled));
  const [runsData, setRunsData] = useState({ items: [], batches: [] });
  const [runLayerFilter, setRunLayerFilter] = useState("ALL");
  const [triggerModalOpen, setTriggerModalOpen] = useState(false);
  const [triggerAssetKey, setTriggerAssetKey] = useState("world:amiya");
  const [triggerPin, setTriggerPin] = useState(true);
  const [triggerPinNote, setTriggerPinNote] = useState("");

  // Player Inventory Snapshots
  const [playerQuery, setPlayerQuery] = useState("");
  const [playerDomain, setPlayerDomain] = useState("survival");
  const [playerList, setPlayerList] = useState([]);
  const [playerDomainNotice, setPlayerDomainNotice] = useState("");
  const [selectedPlayerUuid, setSelectedPlayerUuid] = useState("");
  const [inspectFeedback, setInspectFeedback] = useState(null);
  const [restorePlayerModal, setRestorePlayerModal] = useState(null);
  const [playerIncidentId, setPlayerIncidentId] = useState("");
  const [playerReason, setPlayerReason] = useState("");
  const [playerConfirmName, setPlayerConfirmName] = useState("");
  const [playerRestoreResult, setPlayerRestoreResult] = useState(null);

  // Map & Cluster One-Click Restore
  const [restoreType, setRestoreType] = useState("MAP_REGION");
  const [restoreNode, setRestoreNode] = useState("amiya");
  const [restoreSourceRunId, setRestoreSourceRunId] = useState("");
  const [restoreBatchId, setRestoreBatchId] = useState("");
  const [restoreIncludeWorlds, setRestoreIncludeWorlds] = useState(false);
  const [regionBox, setRegionBox] = useState({ x1: -640, z1: -200, x2: 420, z2: 380 });
  const [preflightResult, setPreflightResult] = useState(null);
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false);
  const [restoreIncidentId, setRestoreIncidentId] = useState("");
  const [restoreReason, setRestoreReason] = useState("");
  const [restoreConfirmPhrase, setRestoreConfirmPhrase] = useState("");
  const [restoreJobs, setRestoreJobs] = useState([]);
  const [activeJobId, setActiveJobId] = useState("");
  const sseCleanupRef = useRef(null);

  // Audits
  const [auditType, setAuditType] = useState("all");
  const [auditsData, setAuditsData] = useState({ playerAudits: [], systemJobs: [] });

  const showToast = useCallback((text, tone = "sage") => {
    setToast({ text, tone, at: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const loadCoreData = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const [ov, rn, jb] = await Promise.all([
        api.overview(),
        api.runs({ layer: runLayerFilter }),
        api.restoreJobs(),
      ]);
      setIsMock(ov.isMock);
      setOverview(ov.data);
      setRunsData(rn.data);
      setRestoreJobs(jb.data.items || []);

      const firstWorld = (rn.data.items || []).find((r) => r.layer === "L3_WORLD");
      if (firstWorld && !restoreSourceRunId) setRestoreSourceRunId(firstWorld.runId);
      const firstBatch = (rn.data.batches || []).find((b) => b.hasLinuxDb && b.hasWinDb);
      if (firstBatch && !restoreBatchId) setRestoreBatchId(firstBatch.batchId);
    } catch (e) {
      setError(e.message || "读取灾备数据失败");
    } finally {
      setBusy(false);
    }
  }, [api, runLayerFilter, restoreSourceRunId, restoreBatchId]);

  const loadPlayers = useCallback(
    async (q = playerQuery, dom = playerDomain) => {
      try {
        const res = await api.playerSnapshots(q, dom);
        setIsMock(res.isMock);
        setPlayerDomainNotice(res.data.domainNotice || "");
        const list = res.data.players || [];
        setPlayerList(list);
        const current = list.find((p) => p.playerUuid === selectedPlayerUuid) || list[0];
        setSelectedPlayerUuid(current ? current.playerUuid : "");
      } catch (e) {
        showToast(e.message || "读取玩家快照失败", "red");
      }
    },
    [api, playerQuery, playerDomain, selectedPlayerUuid, showToast],
  );

  const loadAudits = useCallback(async () => {
    try {
      const au = await api.audits({ type: auditType });
      setAuditsData(au.data);
    } catch (e) {
      showToast(e.message || "读取审计失败", "red");
    }
  }, [api, auditType, showToast]);

  useEffect(() => {
    loadCoreData();
  }, [loadCoreData]);

  useEffect(() => {
    if (activeTab === "players") loadPlayers(playerQuery, playerDomain);
    if (activeTab === "audits") loadAudits();
  }, [activeTab]);

  useEffect(() => () => sseCleanupRef.current?.(), []);

  const toggleRehearsalUnlock = async () => {
    const next = !overview?.rehearsalRollbackUnlocked;
    api.setRehearsalRollbackUnlocked(next);
    await loadCoreData();
    if (activeTab === "players") await loadPlayers(playerQuery, playerDomain);
    showToast(
      next
        ? "已切换为演练解锁态（MEK 仍保持 403 锁定），可测试玩家整点恢复与一键回档。"
        : "已恢复生产默认只读锁（online_rollback_enabled = 0）。",
      next ? "amber" : "sage",
    );
  };

  const handleManualTrigger = async () => {
    try {
      const res = await api.triggerRun({
        assetKey: triggerAssetKey,
        pin: triggerPin,
        pinNote: triggerPinNote.trim(),
      });
      setTriggerModalOpen(false);
      setTriggerPinNote("");
      await loadCoreData();
      showToast(`已生成快照 ${res.data.runId}${res.data.pinned ? "（已永久锁定）" : ""}`, "sage");
    } catch (e) {
      showToast(e.message, "red");
    }
  };

  const handleTogglePin = async (run) => {
    try {
      await api.pinRun(run.runId, {
        pinned: !run.pinned,
        pinNote: !run.pinned ? "管理员手动锁定" : "",
      });
      await loadCoreData();
      showToast(!run.pinned ? `已永久锁定 ${run.runId}` : `已解除锁定 ${run.runId}`, "sage");
    } catch (e) {
      showToast(e.message, "red");
    }
  };

  const handleInspectInGame = async (snap) => {
    try {
      const res = await api.inspectInGame({
        snapshotId: snap.snapshotId,
        gmGameId: user?.gameId || user?.displayName || "xiwanzi",
      });
      setInspectFeedback(res.data);
      showToast(`已向在线 GM 下发只读查看指令（${snap.snapshotId}）`, "sage");
    } catch (e) {
      showToast(e.message, "red");
    }
  };

  const openPlayerRestoreModal = (player, snap) => {
    setPlayerRestoreResult(null);
    setPlayerIncidentId(`INC-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-`);
    setPlayerReason("");
    setPlayerConfirmName("");
    setRestorePlayerModal({ player, snap });
  };

  const submitPlayerRestore = async () => {
    if (!restorePlayerModal) return;
    const { player, snap } = restorePlayerModal;
    if (playerConfirmName.trim() !== player.playerName) {
      showToast(`请输入完整玩家名 "${player.playerName}" 确认恢复`, "red");
      return;
    }
    try {
      const res = await api.restorePlayerSnapshot({
        operationId: makeOperationId(),
        incidentId: playerIncidentId.trim(),
        playerUuid: player.playerUuid,
        domain: playerDomain,
        sourceSnapshotId: snap.snapshotId,
        reason: playerReason.trim(),
      });
      setPlayerRestoreResult(res.data);
      await loadPlayers(playerQuery, playerDomain);
      await loadCoreData();
      showToast(
        res.data.stage === "QUEUED_FOR_NEXT_LOGIN"
          ? `已写入离线待生效队列，${player.playerName} 下次上线将自动原子恢复。`
          : `背包整点恢复已通过 Sync 屏障提交，保底快照：${res.data.preSnapshotId}`,
        "sage",
      );
    } catch (e) {
      showToast(e.message, "red");
    }
  };

  const regionPreview = useMemo(() => computeRegionFiles(regionBox), [regionBox]);

  const worldSnapshotsForNode = useMemo(() => {
    const key = `world:${restoreNode}`;
    return (runsData.items || []).filter((r) => r.assetKey === key && r.status === "SUCCEEDED");
  }, [runsData.items, restoreNode]);

  useEffect(() => {
    if (worldSnapshotsForNode.length && !worldSnapshotsForNode.some((r) => r.runId === restoreSourceRunId)) {
      setRestoreSourceRunId(worldSnapshotsForNode[0].runId);
    }
  }, [worldSnapshotsForNode, restoreSourceRunId]);

  const selectedWorldRun = useMemo(
    () => worldSnapshotsForNode.find((r) => r.runId === restoreSourceRunId) || worldSnapshotsForNode[0] || null,
    [worldSnapshotsForNode, restoreSourceRunId],
  );

  const validBatches = useMemo(
    () => (runsData.batches || []).filter((b) => b.hasLinuxDb && b.hasWinDb),
    [runsData.batches],
  );

  const selectedBatchObj = useMemo(
    () => validBatches.find((b) => b.batchId === restoreBatchId) || validBatches[0] || null,
    [validBatches, restoreBatchId],
  );

  const runRestorePreflight = async () => {
    try {
      const res = await api.preflightRestore({
        jobType: restoreType,
        targetNode: restoreNode,
        sourceRunId: restoreSourceRunId,
        regionBox,
        sourceBatchId: restoreBatchId,
        includeWorlds: restoreIncludeWorlds,
      });
      setPreflightResult(res.data);
      showToast("只读预检通过，请核对目标时间点与影响范围后启动回档。", "sage");
    } catch (e) {
      showToast(e.message, "red");
    }
  };

  const submitSystemRestore = async () => {
    if (restoreConfirmPhrase.trim().toUpperCase() !== "CONFIRM") {
      showToast("请输入确认口令 CONFIRM", "red");
      return;
    }
    try {
      const res = await api.executeRestore({
        operationId: makeOperationId(),
        incidentId: restoreIncidentId.trim(),
        reason: restoreReason.trim(),
        confirmPhrase: restoreConfirmPhrase.trim(),
        jobType: restoreType,
        targetNode: restoreNode,
        sourceRunId: restoreSourceRunId,
        regionBox,
        sourceBatchId: restoreBatchId,
        includeWorlds: restoreIncludeWorlds,
      });
      const created = res.data;
      setRestoreConfirmOpen(false);
      setRestoreConfirmPhrase("");
      setActiveJobId(created.jobId);
      setRestoreJobs((prev) => [created, ...prev.filter((j) => j.jobId !== created.jobId)]);

      sseCleanupRef.current?.();
      sseCleanupRef.current = api.subscribeRestoreEvents(created.jobId, (evt) => {
        if (!evt?.job) return;
        setRestoreJobs((prev) => [evt.job, ...prev.filter((j) => j.jobId !== evt.job.jobId)]);
        if (evt.type === "awaiting_approval") {
          showToast("自动对账通过，请核对右侧确认单后一键放行开服。", "amber");
        } else if (evt.type === "completed") {
          showToast(`编排任务 ${evt.job.jobId} 执行完成。`, "sage");
        }
      });
      showToast(`编排任务 ${created.jobId} 已启动，实时进度流已连接。`, "sage");
    } catch (e) {
      showToast(e.message, "red");
    }
  };

  const handleResumeCluster = async (jobId) => {
    try {
      await api.resumeRestore(jobId);
      showToast("已确认放行，正在拉起白名单常驻游戏服（MEK 保持停止）…", "sage");
    } catch (e) {
      showToast(e.message, "red");
    }
  };

  const activePlayer = playerList.find((p) => p.playerUuid === selectedPlayerUuid) || null;
  const activeJob = restoreJobs.find((j) => j.jobId === activeJobId) || restoreJobs[0] || null;
  const winAgent = overview?.agents?.find((a) => a.hostKind === "windows");
  const linuxAgent = overview?.agents?.find((a) => a.hostKind === "linux");
  const qaPassedCount = (overview?.qaGates || []).filter((g) => g.status === "LOCAL_PASS" || g.status === "PASSED").length;
  const pendingQueueCount = Number(overview?.pendingPlayerRestores || 0);

  return (
    <div className="bkp-ops">
      {/* Compact Operations Header */}
      <PageHead
        eyebrow="OPERATIONS · DISASTER RECOVERY"
        title="灾备与回档"
        subtitle="双机备份水位、玩家自身背包时间点回档、地图/全服一键编排回档与发布门禁审计。"
      >
        {isMock && (
          <button
            type="button"
            className={`bkp-lock-switch ${overview?.rehearsalRollbackUnlocked ? "is-open" : "is-locked"}`}
            onClick={toggleRehearsalUnlock}
            title="本地演练开关：切换模拟解锁或生产默认只读锁定态"
          >
            {overview?.rehearsalRollbackUnlocked ? <LockOpen size={13} /> : <Lock size={13} />}
            <span>{overview?.rehearsalRollbackUnlocked ? "演练已解锁" : "回档安全锁 (0)"}</span>
          </button>
        )}
        {canManage && (
          <Button onClick={() => setTriggerModalOpen(true)}>
            <Play size={14} /> 立即备份
          </Button>
        )}
        <Button secondary onClick={loadCoreData} disabled={busy}>
          <RefreshCw size={14} /> 刷新
        </Button>
      </PageHead>

      {/* Single-Row Telemetry Strip (Commercial Game Ops Console Density) */}
      {overview && winAgent && linuxAgent && (
        <div className="bkp-telemetry-bar">
          <TelemetryMetric
            icon={HardDrive}
            label="Win E 盘备份区"
            primary={formatBytes(winAgent.backupUsedBytes)}
            secondary={`/ 100 GiB 目标 · 卷剩 ${formatBytes(winAgent.driveFreeBytes)}`}
            pct={(winAgent.backupUsedBytes / winAgent.hardLimitBytes) * 100}
            tone="blue"
          />
          <TelemetryMetric
            icon={Server}
            label="Linux 50G 小盘"
            primary={formatBytes(linuxAgent.backupUsedBytes)}
            secondary={`/ 1 GiB · 根盘剩 ${formatBytes(linuxAgent.driveFreeBytes)}`}
            pct={(linuxAgent.backupUsedBytes / linuxAgent.hardLimitBytes) * 100}
            tone="sage"
          />
          <TelemetryMetric
            icon={Cloud}
            label="S3 冷备 (RainS3 测试)"
            primary={formatBytes(winAgent.s3BucketUsedBytes)}
            secondary={`/ 5 GiB · 今日 ${formatBytes(winAgent.s3LastDayBytes + linuxAgent.s3LastDayBytes)}`}
            pct={(winAgent.s3BucketUsedBytes / winAgent.s3BucketBudgetBytes) * 100}
            tone="amber"
          />
          <button
            type="button"
            className="bkp-telemetry-alert-cell"
            onClick={() => setActiveTab("audits")}
          >
            <div className="bkp-tm-cell-top">
              <FileCheck2 size={14} />
              <span>上线门禁与队列</span>
            </div>
            <div className="bkp-tm-cell-val bkp-num">
              <strong>
                {qaPassedCount}/{(overview.qaGates || []).length}
              </strong>
              <span>
                项 QA 已过本机{pendingQueueCount > 0 ? ` · ${pendingQueueCount} 待上线回档` : " · 查看门禁与审计"}
              </span>
            </div>
          </button>
        </div>
      )}

      {toast && (
        <div className={`bkp-toast is-${toast.tone}`} role="status">
          {toast.tone === "red" ? <ShieldAlert size={15} /> : <CheckCircle2 size={15} />}
          <span>{toast.text}</span>
        </div>
      )}

      {error && <Empty title="暂时无法加载灾备数据" text={error} />}

      {/* Clean Underline Navigation Bar */}
      <div className="bkp-tabbar" role="tablist" aria-label="灾备工作区">
        {[
          { id: "overview", label: "总览与快照", icon: HardDrive },
          { id: "players", label: "玩家背包回档", icon: ArchiveRestore, count: pendingQueueCount },
          { id: "restore", label: "地图与全服回档", icon: Globe2, count: restoreJobs.filter((j) => j.status === "RUNNING" || j.status === "AWAITING_APPROVAL").length },
          { id: "audits", label: "审计与门禁", icon: FileCheck2 },
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`bkp-tab ${active ? "is-active" : ""}`}
              onClick={() => setActiveTab(t.id)}
            >
              <Icon size={15} />
              <span>{t.label}</span>
              {t.count > 0 && <span className="bkp-tab-count">{t.count}</span>}
            </button>
          );
        })}
        {isMock && <span className="bkp-tabbar-env">契约预览模式 · V2.4</span>}
        {!isMock && overview && !canManage && !canRollback && <span className="bkp-tabbar-env">现网 · 只读</span>}
      </div>

      {/* ==================== TAB 1: OVERVIEW & SNAPSHOTS ==================== */}
      {activeTab === "overview" && overview && (
        <div className="bkp-stack">

          {/* Dense Asset Health Table (1 screen, zero wasted vertical space) */}
          <div className="bkp-card">
            <div className="bkp-card-head">
              <div>
                <h3>资产备份状态与最后恢复验证</h3>
                <p>实时核验 MySQL 8.0.45 三库、Linux MariaDB、Login PVP 两份 SQLite 与 16K 主世界状态；备份故障 0 阻塞游戏。</p>
              </div>
              <span className="bkp-inline-meta">
                开机自启白名单：<code>Velocity · Login · Amiya · Odyssey</code>（禁启 <code>MEK / PVPTest</code>）
              </span>
            </div>
            <div className="table-wrap">
              <table className="bkp-dense-table">
                <thead>
                  <tr>
                    <th>资产对象</th>
                    <th>层级 / 频率</th>
                    <th>最近备份时间</th>
                    <th>最后验证恢复</th>
                    <th>状态</th>
                    <th className="bkp-col-right">快捷操作</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.assets.map((asset) => (
                    <tr key={asset.assetKey} className={asset.lockedDisabled ? "is-dim-row" : ""}>
                      <td>
                        <div className="bkp-cell">
                          <strong>{asset.label}</strong>
                          <span className="bkp-mono-dim">{asset.subLabel}</span>
                        </div>
                      </td>
                      <td>
                        <div className="bkp-cell">
                          <span className="bkp-tag">{LAYER_META[asset.layer] || asset.layer}</span>
                          <span className="bkp-dim">{asset.frequency}</span>
                        </div>
                      </td>
                      <td>
                        <div className="bkp-cell">
                          <strong>
                            {formatShortClock(asset.lastBackupAt)}{" "}
                            <span className="bkp-rel">({formatRelative(asset.lastBackupAt)})</span>
                          </strong>
                          <span className="bkp-mono-dim">{formatTime(asset.lastBackupAt)}</span>
                        </div>
                      </td>
                      <td>
                        <div className="bkp-cell">
                          {asset.lastVerifiedRestoreAt ? (
                            <>
                              <strong className="is-ok">{formatShortClock(asset.lastVerifiedRestoreAt)}</strong>
                              <span className="bkp-dim">{asset.lastVerifiedNote}</span>
                            </>
                          ) : (
                            <>
                              <strong className="is-warn">待真机恢复验证</strong>
                              <span className="bkp-dim">{asset.lastVerifiedNote}</span>
                            </>
                          )}
                        </div>
                      </td>
                      <td>
                        {asset.lockedDisabled ? (
                          <span className="bkp-status is-red">受限只读</span>
                        ) : (
                          <span className="bkp-status is-ok">正常</span>
                        )}
                      </td>
                      <td className="bkp-col-right">
                        <div className="bkp-row-btns">
                          {canManage && (
                            <button
                              type="button"
                              className="bkp-btn-xs"
                              onClick={() => {
                                setTriggerAssetKey(asset.assetKey);
                                setTriggerPin(false);
                                setTriggerModalOpen(true);
                              }}
                            >
                              备份
                            </button>
                          )}
                          {asset.layer === "L1_PLAYER" && (
                            <button type="button" className="bkp-btn-xs is-accent" onClick={() => setActiveTab("players")}>
                              查快照
                            </button>
                          )}
                          {(asset.layer === "L3_WORLD" || asset.layer === "L2_DB") && !asset.lockedDisabled && (
                            <button
                              type="button"
                              className="bkp-btn-xs is-accent"
                              onClick={() => {
                                setRestoreType(asset.layer === "L3_WORLD" ? "MAP_REGION" : "CLUSTER_BATCH");
                                if (asset.assetKey.startsWith("world:")) setRestoreNode(asset.assetKey.replace("world:", ""));
                                setActiveTab("restore");
                              }}
                            >
                              回档
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Snapshot Runs Table */}
          <div className="bkp-card">
            <div className="bkp-card-head">
              <div>
                <h3>近期快照与统一批次（batch_id）</h3>
                <p>每一份快照均标明精确生成时间、距今时长与停写性能指标；大更新前可一键永久锁定防 GFS 清理。</p>
              </div>
              <div className="bkp-seg-group">
                {[
                  ["ALL", "全部"],
                  ["L3_WORLD", "L3 地图"],
                  ["L2_DB", "L2 数据库"],
                  ["L1_SQLITE", "SQLite"],
                  ["S3_COLD", "S3 冷备"],
                ].map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    className={runLayerFilter === val ? "is-active" : ""}
                    onClick={() => setRunLayerFilter(val)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="table-wrap">
              <table className="bkp-dense-table">
                <thead>
                  <tr>
                    <th>快照时间点</th>
                    <th>资产 / 批次</th>
                    <th>增量 / 总量</th>
                    <th>冻结与性能</th>
                    <th>备注 / 锁定</th>
                    <th className="bkp-col-right">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {(runsData.items || []).map((run) => (
                    <tr key={run.runId}>
                      <td>
                        <div className="bkp-cell">
                          <strong>
                            {formatShortClock(run.startedAt)}{" "}
                            <span className="bkp-rel">({formatRelative(run.startedAt)})</span>
                          </strong>
                          <span className="bkp-mono-dim">{formatTime(run.startedAt)}</span>
                        </div>
                      </td>
                      <td>
                        <div className="bkp-cell">
                          <strong>{run.assetKey}</strong>
                          <span className="bkp-mono-dim">
                            {run.batchId}
                            <CopyButton value={run.batchId} compact label="批次号" />
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="bkp-cell bkp-num">
                          <strong>+{formatBytes(run.deltaBytes)}</strong>
                          <span className="bkp-dim">全量 {formatBytes(run.logicalBytes)}</span>
                        </div>
                      </td>
                      <td>
                        {run.layer === "L3_WORLD" ? (
                          <div className="bkp-cell bkp-num">
                            <span>冻结 {(run.freezeMs / 1000).toFixed(2)}s · VSS {formatBytes(run.vssPeakBytes)}</span>
                            <span className="bkp-dim">MSPT P95 {run.msptP95Ms} / P99 {run.msptP99Ms} ms</span>
                          </div>
                        ) : (
                          <div className="bkp-cell bkp-num">
                            <span>耗时 {(run.durationMs / 1000).toFixed(2)}s</span>
                            <span className="bkp-dim">{run.dbLogPosition}</span>
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="bkp-inline-tags">
                          {run.pinned ? (
                            <span className="bkp-status is-amber">
                              <Pin size={11} /> {run.pinNote || "永久锁定"}
                            </span>
                          ) : (
                            <span className="bkp-dim">常规 GFS 滚动</span>
                          )}
                        </div>
                      </td>
                      <td className="bkp-col-right">
                        <div className="bkp-row-btns">
                          {canManage && (
                            <button type="button" className="bkp-btn-xs" onClick={() => handleTogglePin(run)}>
                              {run.pinned ? <PinOff size={12} /> : <Pin size={12} />}
                              {run.pinned ? "解锁" : "锁定"}
                            </button>
                          )}
                          {run.layer === "L3_WORLD" && (
                            <button
                              type="button"
                              className="bkp-btn-xs is-accent"
                              onClick={() => {
                                setRestoreType("MAP_REGION");
                                setRestoreNode(run.assetKey.replace("world:", ""));
                                setRestoreSourceRunId(run.runId);
                                setActiveTab("restore");
                              }}
                            >
                              用此点回档
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: BLACK-BOX PLAYER SNAPSHOTS ==================== */}
      {activeTab === "players" && (
        <div className="bkp-player-grid">
          {/* Left Player Directory */}
          <aside className="bkp-card bkp-player-rail">
            <div className="bkp-search-input">
              <Search size={15} />
              <input
                value={playerQuery}
                onChange={(e) => setPlayerQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && loadPlayers(playerQuery, playerDomain)}
                placeholder="搜玩家名或正版 UUID…"
              />
              <button type="button" className="bkp-btn-xs is-accent" onClick={() => loadPlayers(playerQuery, playerDomain)}>
                查
              </button>
            </div>

            <div className="bkp-seg-group is-full">
              <button
                type="button"
                className={playerDomain === "survival" ? "is-active" : ""}
                onClick={() => {
                  setPlayerDomain("survival");
                  loadPlayers(playerQuery, "survival");
                }}
              >
                survival 域
              </button>
              <button
                type="button"
                className={playerDomain === "mek" ? "is-active" : ""}
                onClick={() => {
                  setPlayerDomain("mek");
                  loadPlayers(playerQuery, "mek");
                }}
              >
                mek（受限）
              </button>
            </div>

            <div className="bkp-player-rows">
              {playerList.map((p) => (
                <button
                  key={p.playerUuid}
                  type="button"
                  className={`bkp-player-item ${p.playerUuid === selectedPlayerUuid ? "is-active" : ""}`}
                  onClick={() => {
                    setSelectedPlayerUuid(p.playerUuid);
                    setInspectFeedback(null);
                  }}
                >
                  <div className="bkp-player-item-top">
                    <span className={`bkp-dot ${p.online ? "is-ok" : "is-off"}`} />
                    <strong>{p.playerName}</strong>
                    <span className="bkp-dim">{p.online ? p.currentServer : "离线"}</span>
                  </div>
                  <div className="bkp-player-item-sub">
                    <span className="bkp-mono-dim">{p.playerUuid.slice(0, 18)}…</span>
                    <span>{p.snapshots.length} 份</span>
                  </div>
                </button>
              ))}
            </div>
          </aside>

          {/* Right Player Inventory Snapshot Timeline */}
          <section className="bkp-card bkp-player-detail">
            {!activePlayer ? (
              <Empty
                title="在左侧选择玩家查看背包快照时间轴"
                text="仅保护玩家自身背包（主背包/装备/副手/末影箱）；不对精妙背包负责，保险库暂不纳入备份。"
              />
            ) : (
              <>
                <div className="bkp-card-head">
                  <div>
                    <div className="bkp-title-inline">
                      <h3>{activePlayer.playerName} · 玩家背包时间轴</h3>
                      <span className={`bkp-status ${activePlayer.online ? "is-ok" : "is-dim"}`}>
                        {activePlayer.online ? (
                          <>
                            <UserCheck size={12} /> 在线 · {activePlayer.currentServer}
                          </>
                        ) : (
                          <>
                            <UserX size={12} /> 当前离线（恢复将入待生效队列）
                          </>
                        )}
                      </span>
                      {activePlayer.pendingRestore && (
                        <span className="bkp-status is-amber">
                          已预约下次上线恢复（{activePlayer.pendingRestore.incidentId}）
                        </span>
                      )}
                    </div>
                    <p className="bkp-mono-dim">
                      UUID: {activePlayer.playerUuid} · 范围：主背包 / 装备 / 副手 / 末影箱（回档自动跳过精妙背包物品；保险库暂不备份）
                    </p>
                  </div>
                </div>

                {playerDomainNotice && (
                  <div className="bkp-inline-warn is-red">
                    <Lock size={14} />
                    <span>{playerDomainNotice}</span>
                  </div>
                )}

                {inspectFeedback && (
                  <div className="bkp-inspect-bar">
                    <Eye size={15} />
                    <div className="bkp-inspect-body">
                      <strong>已向在线 GM 推送游戏内原生只读视图</strong>
                      <span>
                        命令：<code className="bkp-mono-inline">{inspectFeedback.command}</code>
                      </span>
                    </div>
                    <CopyButton value={inspectFeedback.command} label="复制命令" />
                  </div>
                )}

                {activePlayer.snapshots.length === 0 ? (
                  <Empty title="当前域暂无可操作快照" text={playerDomainNotice || "等待玩家在 survival 域产生关键事件快照。"} />
                ) : (
                  <div className="table-wrap">
                    <table className="bkp-dense-table">
                      <thead>
                        <tr>
                          <th>快照时间点</th>
                          <th>事件 / 节点</th>
                          <th>状态摘要（玩家背包）</th>
                          <th className="bkp-col-right">运维操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activePlayer.snapshots.map((snap) => {
                          const trig = TRIGGER_META[snap.triggerReason] || { label: snap.triggerReason, tone: "neutral" };
                          return (
                            <tr key={snap.snapshotId}>
                              <td>
                                <div className="bkp-cell">
                                  <strong>
                                    {formatShortClock(snap.createdAt)}{" "}
                                    <span className="bkp-rel">({formatRelative(snap.createdAt)})</span>
                                  </strong>
                                  <span className="bkp-mono-dim">{formatTime(snap.createdAt)}</span>
                                </div>
                              </td>
                              <td>
                                <div className="bkp-cell">
                                  <div className="bkp-title-inline">
                                    <Badge tone={trig.tone}>{trig.label}</Badge>
                                    <strong>{snap.sourceServer}</strong>
                                  </div>
                                  <span className="bkp-dim">{snap.locationSummary}</span>
                                </div>
                              </td>
                              <td>
                                <div className="bkp-cell bkp-num">
                                  <span>
                                    Lv.{snap.expLevel} · 原始快照 {formatBytes(snap.blobSizeBytes)}
                                  </span>
                                  <span className="bkp-mono-dim">{snap.syncHistoryRef}</span>
                                </div>
                              </td>
                              <td className="bkp-col-right">
                                <div className="bkp-row-btns">
                                  <button
                                    type="button"
                                    className="bkp-btn-xs"
                                    onClick={() => handleInspectInGame(snap)}
                                    title="在 Minecraft 客户端中只读打开此玩家背包快照"
                                  >
                                    <Eye size={13} /> 游戏内查看
                                  </button>
                                  <button
                                    type="button"
                                    className="bkp-btn-xs is-danger"
                                    disabled={!canRollback || playerDomain === "mek"}
                                    onClick={() => openPlayerRestoreModal(activePlayer, snap)}
                                  >
                                    <ArchiveRestore size={13} /> 整点恢复
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {/* ==================== TAB 3: VISUAL MAP & CLUSTER RESTORE ==================== */}
      {activeTab === "restore" && (
        <div className="bkp-restore-grid">
          {/* Left: Mode Switch + Visual Timestamped Snapshot Selector */}
          <div className="bkp-card">
            <div className="bkp-card-head">
              <div>
                <h3>回档范围与精确时间点选择</h3>
                <p>每份快照直观标注日期、精确时间、距今时长与发版标签；点选后右侧自动汇总影响范围。</p>
              </div>
              <div className="bkp-seg-group">
                {[
                  ["MAP_REGION", "局部坐标 .mca"],
                  ["MAP_FULL", "单服整图"],
                  ["CLUSTER_BATCH", "全服跨库批次"],
                ].map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={restoreType === id ? "is-active" : ""}
                    onClick={() => {
                      setRestoreType(id);
                      setPreflightResult(null);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {(restoreType === "MAP_REGION" || restoreType === "MAP_FULL") && (
              <>
                <div className="bkp-node-picker">
                  <span className="bkp-label-sm">目标世界节点：</span>
                  {[
                    ["amiya", "Amiya · 16K×16K 主世界"],
                    ["odyssey", "Odyssey · 生存世界"],
                  ].map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`bkp-node-btn ${restoreNode === id ? "is-active" : ""}`}
                      onClick={() => {
                        setRestoreNode(id);
                        setPreflightResult(null);
                      }}
                    >
                      <Globe2 size={14} /> {label}
                    </button>
                  ))}
                </div>

                {/* Visual Timestamped World Snapshot Timeline */}
                <div className="bkp-snap-picker">
                  <div className="bkp-label-sm">选择要回退到的地图时间点（{worldSnapshotsForNode.length} 个可用快照）</div>
                  <div className="bkp-snap-cards">
                    {worldSnapshotsForNode.map((run) => {
                      const selected = run.runId === restoreSourceRunId;
                      return (
                        <button
                          key={run.runId}
                          type="button"
                          className={`bkp-time-card ${selected ? "is-selected" : ""}`}
                          onClick={() => {
                            setRestoreSourceRunId(run.runId);
                            setPreflightResult(null);
                          }}
                        >
                          <div className="bkp-time-anchor">
                            <strong>{formatShortClock(run.startedAt)}</strong>
                            <span>{formatRelative(run.startedAt)}</span>
                          </div>
                          <div className="bkp-time-body">
                            <div className="bkp-time-title">
                              <strong>{run.pinNote || "例行增量快照"}</strong>
                              <span className="bkp-mono-dim">{formatTime(run.startedAt)}</span>
                            </div>
                            <div className="bkp-time-meta bkp-num">
                              <span>全量 {formatBytes(run.logicalBytes)}（+{formatBytes(run.deltaBytes)}）</span>
                              <span>冻结 {(run.freezeMs / 1000).toFixed(2)}s</span>
                              <span>MSPT P99 {run.msptP99Ms}ms</span>
                            </div>
                          </div>
                          <div className="bkp-time-badges">
                            {run.pinned && (
                              <span className="bkp-status is-amber">
                                <Pin size={11} /> 已锁定
                              </span>
                            )}
                            <span className={`bkp-status ${run.verifiedAt ? "is-ok" : "is-dim"}`}>
                              {run.verifiedAt ? "已验证" : "待实机验"}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {restoreType === "MAP_REGION" && (
                  <div className="bkp-coord-box">
                    <div className="bkp-label-sm">
                      <MapPin size={13} /> 局部方块坐标选区（自动换算 Anvil 512×512 `.mca` 区域）
                    </div>
                    <div className="bkp-coord-grid">
                      {[
                        ["x1", "起点 X1"],
                        ["z1", "起点 Z1"],
                        ["x2", "终点 X2"],
                        ["z2", "终点 Z2"],
                      ].map(([k, label]) => (
                        <label key={k} className="bkp-coord-field">
                          <span>{label}</span>
                          <input
                            type="number"
                            value={regionBox[k]}
                            onChange={(e) => {
                              setRegionBox((b) => ({ ...b, [k]: e.target.value }));
                              setPreflightResult(null);
                            }}
                          />
                        </label>
                      ))}
                    </div>
                    <div className="bkp-coord-summary">
                      <span>
                        涉及 <strong>{regionPreview.regionCount} 个区域</strong>（共{" "}
                        <strong>{regionPreview.files.length} 个 .mca</strong>：region + entities + poi）：
                      </span>
                      <div className="bkp-chip-line">
                        {regionPreview.files.slice(0, 6).map((f) => (
                          <code key={f}>{f}</code>
                        ))}
                        {regionPreview.files.length > 6 && <code>+{regionPreview.files.length - 6} 更多</code>}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            {restoreType === "CLUSTER_BATCH" && (
              <div className="bkp-snap-picker">
                <div className="bkp-label-sm">选择跨机统一恢复批次（Linux 业务库 + Win MySQL 三库 + Login PVP SQLite）</div>
                <div className="bkp-snap-cards">
                  {validBatches.map((b) => {
                    const selected = b.batchId === restoreBatchId;
                    return (
                      <button
                        key={b.batchId}
                        type="button"
                        className={`bkp-time-card ${selected ? "is-selected" : ""}`}
                        onClick={() => {
                          setRestoreBatchId(b.batchId);
                          setPreflightResult(null);
                        }}
                      >
                        <div className="bkp-time-anchor">
                          <strong>{formatShortClock(b.createdAt)}</strong>
                          <span>{formatRelative(b.createdAt)}</span>
                        </div>
                        <div className="bkp-time-body">
                          <div className="bkp-time-title">
                            <strong className="bkp-mono-inline">{b.batchId}</strong>
                            <span className="bkp-mono-dim">{formatTime(b.createdAt)}</span>
                          </div>
                          <div className="bkp-time-meta">
                            <span>Linux MariaDB + Win MySQL 8.0.45 三库{b.hasLoginSqlite ? " + Login SQLite" : ""}</span>
                          </div>
                        </div>
                        <div className="bkp-time-badges">
                          <span className={`bkp-status ${b.verified ? "is-ok" : "is-amber"}`}>
                            {b.verified ? "一致已验" : "部分待验"}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <label className="bkp-check-inline">
                  <input
                    type="checkbox"
                    checked={restoreIncludeWorlds}
                    onChange={(e) => setRestoreIncludeWorlds(e.target.checked)}
                  />
                  <span>同步联动恢复同时间点对应的 Amiya / Odyssey 世界地图</span>
                </label>
              </div>
            )}
          </div>

          {/* Right Sticky Console: Target Summary + Preflight + Live SSE Execution */}
          <aside className="bkp-card bkp-exec-console">
            <div className="bkp-exec-target">
              <span className="bkp-label-sm">当前已选回档目标</span>
              {restoreType === "CLUSTER_BATCH" ? (
                selectedBatchObj ? (
                  <div className="bkp-exec-target-main">
                    <strong>
                      全服跨库 · {formatShortClock(selectedBatchObj.createdAt)}（{formatRelative(selectedBatchObj.createdAt)}）
                    </strong>
                    <span className="bkp-mono-dim">{selectedBatchObj.batchId} · {formatTime(selectedBatchObj.createdAt)}</span>
                  </div>
                ) : null
              ) : selectedWorldRun ? (
                <div className="bkp-exec-target-main">
                  <strong>
                    {restoreNode.toUpperCase()} {restoreType === "MAP_REGION" ? `局部 ${regionPreview.regionCount} 区块` : "整图"} ·{" "}
                    {formatShortClock(selectedWorldRun.startedAt)}（{formatRelative(selectedWorldRun.startedAt)}）
                  </strong>
                  <span className="bkp-mono-dim">
                    {formatTime(selectedWorldRun.startedAt)} · {selectedWorldRun.pinNote || selectedWorldRun.kopiaSnapshotId}
                  </span>
                </div>
              ) : null}
            </div>

            <div className="bkp-exec-btns">
              <Button secondary onClick={runRestorePreflight}>
                <ShieldCheck size={14} /> ① 只读预检
              </Button>
              <Button
                danger
                disabled={!canRollback || !preflightResult}
                onClick={() => {
                  setRestoreIncidentId(`INC-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-`);
                  setRestoreReason("");
                  setRestoreConfirmPhrase("");
                  setRestoreConfirmOpen(true);
                }}
              >
                <Play size={14} /> ② 一键启动安全回档
              </Button>
            </div>

            {preflightResult && (
              <div className="bkp-preflight-box">
                <div className="bkp-preflight-title">
                  <CheckCircle2 size={14} /> 预检通过 · 强制先拍保底快照
                </div>
                <div className="bkp-kv-grid">
                  <div>
                    <span>安全停服</span>
                    <strong>{(preflightResult.estimatedStopNodes || []).join(" / ")}</strong>
                  </div>
                  {preflightResult.totalAffectedFiles != null && (
                    <div>
                      <span>替换规模</span>
                      <strong>
                        {preflightResult.totalAffectedFiles} 文件（{formatBytes(preflightResult.estimatedRestoreBytes)}）
                      </strong>
                    </div>
                  )}
                  {preflightResult.skewSeconds != null && (
                    <div>
                      <span>双机时间差</span>
                      <strong>{preflightResult.skewSeconds} 秒</strong>
                    </div>
                  )}
                  {preflightResult.purgedAccountsToVerify != null && (
                    <div>
                      <span>自动重验</span>
                      <strong>
                        {preflightResult.pendingOrdersInWindow} 订单 · {preflightResult.purgedAccountsToVerify} 已清账号
                      </strong>
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="bkp-divider" />

            <div className="bkp-card-head compact">
              <h4>实时编排控制台（SSE）</h4>
              {activeJob && (
                <span
                  className={`bkp-status ${
                    activeJob.status === "SUCCEEDED"
                      ? "is-ok"
                      : activeJob.status === "AWAITING_APPROVAL"
                        ? "is-amber"
                        : "is-blue"
                  }`}
                >
                  {activeJob.status === "RUNNING" && <LoaderCircle size={11} className="bkp-spin" />}
                  {activeJob.status}
                </span>
              )}
            </div>

            {!activeJob ? (
              <div className="bkp-console-empty">
                <Terminal size={20} />
                <span>预检并启动后，此处实时呈现停服、保底快照、还原与对账放行步骤。</span>
              </div>
            ) : (
              <div className="bkp-job-box">
                <div className="bkp-job-top bkp-mono-dim">
                  <span>{activeJob.jobId}</span>
                  <span>工单 {activeJob.incidentId}</span>
                  <span>保底 {activeJob.preBackupRunId}</span>
                </div>
                <div className="bkp-bar-thin">
                  <div style={{ width: `${activeJob.progressPercent}%` }} />
                </div>
                <ol className="bkp-steps">
                  {activeJob.steps.map((st) => (
                    <li key={st.key} className={`is-${st.status.toLowerCase()}`}>
                      <span className="bkp-step-ic">
                        {st.status === "DONE" ? (
                          <CheckCircle2 size={14} />
                        ) : st.status === "RUNNING" ? (
                          <LoaderCircle size={14} className="bkp-spin" />
                        ) : st.status === "WAITING" ? (
                          <Clock3 size={14} />
                        ) : (
                          <span className="bkp-step-o" />
                        )}
                      </span>
                      <span>{st.label}</span>
                    </li>
                  ))}
                </ol>

                {activeJob.reconcileReport && (
                  <div className="bkp-reconcile-box">
                    <strong>三方对账与已清账号重验通过</strong>
                    <p>{activeJob.reconcileReport.summary}</p>
                    <div className="bkp-reconcile-nums">
                      <span>重复交付风险 {activeJob.reconcileReport.duplicateDeliveryRiskCount}</span>
                      <span>核销订单 {activeJob.reconcileReport.reconciledOrderCount}</span>
                      <span>已清账号 {activeJob.reconcileReport.purgedAccountsVerifiedAbsent}</span>
                    </div>
                    {activeJob.status === "AWAITING_APPROVAL" && (
                      <Button onClick={() => handleResumeCluster(activeJob.jobId)}>
                        <CheckCircle2 size={14} /> 核验无误 · 一键放行并拉起游戏服
                      </Button>
                    )}
                  </div>
                )}

                <div className="bkp-term">
                  <pre>{(activeJob.logs || []).join("\n")}</pre>
                </div>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* ==================== TAB 4: OPERATION AUDITS & QA GATES ==================== */}
      {activeTab === "audits" && (
        <div className="bkp-stack">
          {/* Operation Audits */}
          <div className="bkp-card">
            <div className="bkp-card-head">
              <div>
                <h3>恢复操作审计</h3>
                <p>全部玩家背包整点恢复、GM 游戏内只读核查、地图与全服编排记录。</p>
              </div>
              <div className="bkp-seg-group">
                {[
                  ["all", "全部"],
                  ["player", "玩家恢复"],
                  ["system", "地图/全服"],
                ].map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    className={auditType === v ? "is-active" : ""}
                    onClick={() => {
                      setAuditType(v);
                      api.audits({ type: v }).then((r) => setAuditsData(r.data));
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="table-wrap">
              <table className="bkp-dense-table">
                <thead>
                  <tr>
                    <th>时间 / 工单</th>
                    <th>类型 / 对象</th>
                    <th>状态 / 回执</th>
                    <th>保底快照</th>
                    <th>操作人及原因</th>
                  </tr>
                </thead>
                <tbody>
                  {auditsData.playerAudits.map((a) => (
                    <tr key={a.operationId}>
                      <td>
                        <div className="bkp-cell">
                          <strong>{formatShortClock(a.createdAt)}</strong>
                          <span className="bkp-mono-dim">{a.incidentId}</span>
                        </div>
                      </td>
                      <td>
                        <div className="bkp-cell">
                          <strong>{a.playerName}</strong>
                          <span className="bkp-dim">{a.mode}</span>
                        </div>
                      </td>
                      <td>
                        <div className="bkp-cell">
                          <span className="bkp-status is-ok">{a.stage}</span>
                          <span className="bkp-mono-dim">{a.receiptRef}</span>
                        </div>
                      </td>
                      <td>
                        <span className="bkp-mono-dim">{a.preSnapshotId || "—"}</span>
                      </td>
                      <td>
                        <div className="bkp-cell">
                          <strong>{a.operatorName}</strong>
                          <span className="bkp-dim">{a.reason}</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {auditsData.systemJobs.map((j) => (
                    <tr key={j.jobId}>
                      <td>
                        <div className="bkp-cell">
                          <strong>{formatShortClock(j.createdAt)}</strong>
                          <span className="bkp-mono-dim">{j.incidentId}</span>
                        </div>
                      </td>
                      <td>
                        <div className="bkp-cell">
                          <strong>{j.jobType}</strong>
                          <span className="bkp-dim">{j.sourceBatchId || j.targetNode}</span>
                        </div>
                      </td>
                      <td>
                        <span className={`bkp-status ${j.status === "SUCCEEDED" ? "is-ok" : "is-amber"}`}>{j.status}</span>
                      </td>
                      <td>
                        <span className="bkp-mono-dim">{j.preBackupRunId}</span>
                      </td>
                      <td>
                        <div className="bkp-cell">
                          <strong>{j.operatorName}</strong>
                          <span className="bkp-dim">{j.reason}</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Compact QA-1 ~ QA-10 Gate Table */}
          {overview?.qaGates && (
            <div className="bkp-card">
              <div className="bkp-card-head">
                <div>
                  <h3>上线准入门禁（QA-1 ~ QA-10）</h3>
                  <p>同步自 Phase 1 验收进展；全量实机通过并更换正式 S3 桶后开放生产回档。</p>
                </div>
              </div>
              <div className="bkp-qa-compact">
                {overview.qaGates.map((g) => {
                  const meta = QA_STATUS_META[g.status] || { label: g.status, tone: "neutral" };
                  return (
                    <div key={g.id} className="bkp-qa-row">
                      <code className="bkp-qa-id">{g.id}</code>
                      <strong>{g.title}</strong>
                      <span className="bkp-dim">{g.note}</span>
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== MODALS ==================== */}
      {triggerModalOpen && (
        <Modal title="手动触发备份 / 发版前锁定" close={() => setTriggerModalOpen(false)}>
          <div className="bkp-modal-body">
            <Field label="选择目标资产">
              <select value={triggerAssetKey} onChange={(e) => setTriggerAssetKey(e.target.value)}>
                {(overview?.assets || []).map((a) => (
                  <option key={a.assetKey} value={a.assetKey}>
                    {a.label}（{a.assetKey}）
                  </option>
                ))}
              </select>
            </Field>
            <label className="bkp-check-inline">
              <input type="checkbox" checked={triggerPin} onChange={(e) => setTriggerPin(e.target.checked)} />
              <span>永久锁定本次快照（发版前基线，防 GFS 自动清理）</span>
            </label>
            {triggerPin && (
              <Field label="锁定备注">
                <input
                  value={triggerPinNote}
                  onChange={(e) => setTriggerPinNote(e.target.value)}
                  placeholder="例如：v2.1 发版前基线"
                />
              </Field>
            )}
            <div className="bkp-modal-foot">
              <Button secondary onClick={() => setTriggerModalOpen(false)}>取消</Button>
              <Button onClick={handleManualTrigger}>立即执行</Button>
            </div>
          </div>
        </Modal>
      )}

      {restorePlayerModal && (
        <Modal title="整点恢复玩家自身背包" close={() => setRestorePlayerModal(null)}>
          <div className="bkp-modal-body">
            {playerRestoreResult ? (
              <div className="bkp-ok-panel">
                <CheckCircle2 size={20} />
                <div>
                  <strong>{playerRestoreResult.stage === "QUEUED_FOR_NEXT_LOGIN" ? "已加入离线待生效队列" : "已通过 Sync 屏障提交"}</strong>
                  <p>
                    工单 {playerRestoreResult.incidentId} · 保底快照：{playerRestoreResult.preSnapshotId}
                    {playerRestoreResult.skippedBackpackItems > 0
                      ? ` · 已按策略跳过 ${playerRestoreResult.skippedBackpackItems} 个精妙背包物品`
                      : ""}
                  </p>
                </div>
              </div>
            ) : (
              <>
                <div className="bkp-summary-strip">
                  <div>
                    <span>目标玩家</span>
                    <strong>
                      {restorePlayerModal.player.playerName}（{restorePlayerModal.player.online ? "在线立即生效" : "离线预约上线生效"}）
                    </strong>
                  </div>
                  <div>
                    <span>恢复时间点</span>
                    <strong>
                      {formatShortClock(restorePlayerModal.snap.createdAt)} · {formatTime(restorePlayerModal.snap.createdAt)}
                    </strong>
                  </div>
                </div>
                <div className="bkp-inline-meta">
                  回档前将自动拍 <code>pre_rollback</code> 保底快照；仅恢复玩家自身背包（自动跳过 <code>sophisticatedbackpacks:*</code> 物品，保险库不受影响）。
                </div>
                <Field label="工单 / 事故编号（必填）">
                  <input value={playerIncidentId} onChange={(e) => setPlayerIncidentId(e.target.value)} placeholder="INC-20261130-002" />
                </Field>
                <Field label="恢复依据说明（必填）">
                  <input value={playerReason} onChange={(e) => setPlayerReason(e.target.value)} placeholder="例如：确认 Sync 异常导致死亡清包" />
                </Field>
                <Field label={`二次确认：输入玩家名「${restorePlayerModal.player.playerName}」`}>
                  <input
                    value={playerConfirmName}
                    onChange={(e) => setPlayerConfirmName(e.target.value)}
                    placeholder={restorePlayerModal.player.playerName}
                  />
                </Field>
              </>
            )}
            <div className="bkp-modal-foot">
              <Button secondary onClick={() => setRestorePlayerModal(null)}>
                {playerRestoreResult ? "关闭" : "取消"}
              </Button>
              {!playerRestoreResult && (
                <Button danger onClick={submitPlayerRestore}>
                  确认执行整点恢复
                </Button>
              )}
            </div>
          </div>
        </Modal>
      )}

      {restoreConfirmOpen && (
        <Modal title="高危二次确认：启动一键编排回档" close={() => setRestoreConfirmOpen(false)}>
          <div className="bkp-modal-body">
            <div className="bkp-inline-warn is-red">
              <ShieldAlert size={15} />
              <span>即将启动 {restoreType}，系统将自动停服/冻结队列并先拍 pre_rollback 保底快照。</span>
            </div>
            <Field label="工单 / 事故编号（必填）">
              <input value={restoreIncidentId} onChange={(e) => setRestoreIncidentId(e.target.value)} placeholder="INC-20261130-MAP01" />
            </Field>
            <Field label="回档原因（必填）">
              <input value={restoreReason} onChange={(e) => setRestoreReason(e.target.value)} placeholder="说明回档依据与受影响范围" />
            </Field>
            <Field label="确认口令：请输入 CONFIRM">
              <input value={restoreConfirmPhrase} onChange={(e) => setRestoreConfirmPhrase(e.target.value)} placeholder="CONFIRM" />
            </Field>
            <div className="bkp-modal-foot">
              <Button secondary onClick={() => setRestoreConfirmOpen(false)}>取消</Button>
              <Button danger onClick={submitSystemRestore}>确认启动编排</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function TelemetryMetric({ icon: Icon, label, primary, secondary, pct, tone }) {
  const clamped = Math.min(100, Math.max(2, Math.round(pct || 0)));
  return (
    <div className={`bkp-telemetry-cell is-${tone}`}>
      <div className="bkp-tm-cell-top">
        <Icon size={14} />
        <span>{label}</span>
      </div>
      <div className="bkp-tm-cell-val bkp-num">
        <strong>{primary}</strong>
        <span>{secondary}</span>
      </div>
      <div className="bkp-bar-thin">
        <div style={{ width: `${clamped}%` }} />
      </div>
    </div>
  );
}
