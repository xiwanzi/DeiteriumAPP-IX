/**
 * Deuterium IX 灾备与回档前端 API 客户端 + V2.4 契约演练适配器
 *
 * V2.4 后端核心边界：
 * 1. L1 玩家快照仅覆盖「玩家自身背包（主背包/装备/副手/末影箱，可选 Curios）」，不解析 Mod NBT；
 *    仅在关键节点（死亡/切服/退服/1-2h 定时/回档前保底）落盘，每人阶梯封顶 ≤ 30 份。
 * 2. 不对精妙背包外部内容与安全性负责（单人背包回档时自动跳过 sophisticatedbackpacks:* 物品，
 *    彻底移除旧 UUID 核销告警体系）；保险库暂不纳入本次备份范围。
 * 3. 玩家恢复仅保留双动作：
 *    - 「游戏内查看」（Core WSS 推送 GM 原生只读视图或复制 /dcore snapshot inspect）；
 *    - 「整点恢复」（在线走 YouerModSync 屏障 / 离线写待生效队列）。
 */

const GiB = 1024 ** 3;
const MiB = 1024 ** 2;

export function computeRegionFiles(box = {}) {
  const x1 = Number(box.x1);
  const z1 = Number(box.z1);
  const x2 = Number(box.x2);
  const z2 = Number(box.z2);
  if (![x1, z1, x2, z2].every(Number.isFinite)) {
    return { rxMin: 0, rxMax: 0, rzMin: 0, rzMax: 0, regionCount: 0, files: [] };
  }
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minZ = Math.min(z1, z2);
  const maxZ = Math.max(z1, z2);
  const rxMin = Math.floor(minX / 512);
  const rxMax = Math.floor(maxX / 512);
  const rzMin = Math.floor(minZ / 512);
  const rzMax = Math.floor(maxZ / 512);
  const files = [];
  for (let rx = rxMin; rx <= rxMax; rx += 1) {
    for (let rz = rzMin; rz <= rzMax; rz += 1) {
      files.push(`region/r.${rx}.${rz}.mca`);
      files.push(`entities/r.${rx}.${rz}.mca`);
      files.push(`poi/r.${rx}.${rz}.mca`);
    }
  }
  return {
    rxMin,
    rxMax,
    rzMin,
    rzMax,
    regionCount: (rxMax - rxMin + 1) * (rzMax - rzMin + 1),
    files,
  };
}

export function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let idx = 0;
  let val = n;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(val >= 10 ? 1 : 2)} ${units[idx]}`;
}

export function formatTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const pad = (v) => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatShortClock(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const pad = (v) => String(v).padStart(2, "0");
  const now = new Date();
  const dayDiff = Math.floor(
    (new Date(now.getFullYear(), now.getMonth(), now.getDate()) -
      new Date(d.getFullYear(), d.getMonth(), d.getDate())) /
      86400000,
  );
  const dayTag =
    dayDiff === 0 ? "今日" : dayDiff === 1 ? "昨日" : dayDiff === 2 ? "前日" : `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return `${dayTag} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatRelative(iso) {
  if (!iso) return "尚未执行";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (diffSec < 60) return "刚刚";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} 分钟前`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} 小时前`;
  const days = Math.floor(hrs / 24);
  return `${days} 天前`;
}

export function makeOperationId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function createInitialMockStore() {
  const now = Date.now();
  const ago = (mins) => new Date(now - mins * 60 * 1000).toISOString();

  return {
    rehearsalRollbackUnlocked: false,
    agents: [
      {
        agentId: "win-game-01",
        hostKind: "windows",
        osVersion: "Windows 10 (NTFS)",
        status: "ONLINE",
        backupDrive: "E:\\",
        driveTotalBytes: 950 * GiB,
        driveFreeBytes: Math.round(477.5 * GiB),
        backupUsedBytes: Math.round(28.4 * GiB),
        targetLimitBytes: 100 * GiB,
        softLimitBytes: 140 * GiB,
        hardLimitBytes: 180 * GiB,
        s3LastSyncAt: ago(670),
        s3LastDayBytes: Math.round(318 * MiB),
        s3DayBudgetBytes: 900 * MiB,
        s3BucketUsedBytes: Math.round(1.32 * GiB),
        s3BucketBudgetBytes: 5 * GiB,
        s3ProviderLabel: "RainS3 测试桶 · backovo",
        s3IsTestBucket: true,
        lastHeartbeatAt: ago(0.2),
        discoveredManifest: {
          dbProduct: "MySQL 8.0.45",
          port: 3306,
          schemas: ["minecraft", "deuterium_core_v2_test", "deuterium_mail_v2_test"],
          excludedSchemas: ["coreprotect_amiya"],
          loginLevelName: "ix_login_meridian",
          mcsmAllowlist: ["Velocity", "Login", "Amiya", "Odyssey"],
          mcsmBlocked: ["MEK", "PVPTest"],
        },
      },
      {
        agentId: "linux-ctrl-01",
        hostKind: "linux",
        osVersion: "Linux 50 GB 小盘",
        status: "ONLINE",
        backupDrive: "/var/backups/deuterium",
        driveTotalBytes: 50 * GiB,
        driveFreeBytes: Math.round(24.6 * GiB),
        backupUsedBytes: Math.round(268 * MiB),
        targetLimitBytes: 1 * GiB,
        hardLimitBytes: 1 * GiB,
        rootMinFreeBytes: 5 * GiB,
        s3LastSyncAt: ago(685),
        s3LastDayBytes: Math.round(46 * MiB),
        s3DayBudgetBytes: 150 * MiB,
        lastHeartbeatAt: ago(0.1),
        discoveredManifest: {
          dbProduct: "MariaDB 11.4",
          schemas: ["deuterium_prod"],
          gfs: "24h + 7d + 2w",
        },
      },
    ],
    assets: [
      {
        assetKey: "db:win-mysql80",
        label: "游戏侧 MySQL 8.0.45 三库",
        subLabel: "minecraft · core_v2_test · mail_v2_test",
        layer: "L2_DB",
        frequency: "每小时",
        backupEnabled: true,
        onlineRollbackEnabled: false,
        lastBackupAt: ago(18),
        lastBackupStatus: "SUCCEEDED",
        lastVerifiedRestoreAt: ago(45),
        lastVerifiedNote: "隔离 MySQL 8.0.45 导回验证通过",
      },
      {
        assetKey: "db:linux-mariadb",
        label: "Linux 业务 MariaDB",
        subLabel: "账号 · 订单 · 商城 · 聊天 · 审计",
        layer: "L2_DB",
        frequency: "每小时",
        backupEnabled: true,
        onlineRollbackEnabled: false,
        lastBackupAt: ago(18),
        lastBackupStatus: "SUCCEEDED",
        lastVerifiedRestoreAt: ago(45),
        lastVerifiedNote: "同批次导出与校验通过",
      },
      {
        assetKey: "sqlite:login-pvp",
        label: "Login PVP 权威 SQLite",
        subLabel: "ix_login_meridian/deuteriumpvp (2 files)",
        layer: "L1_SQLITE",
        frequency: "每 30 分钟",
        backupEnabled: true,
        onlineRollbackEnabled: false,
        lastBackupAt: ago(12),
        lastBackupStatus: "SUCCEEDED",
        lastVerifiedRestoreAt: ago(40),
        lastVerifiedNote: "Kopia + age 解密与 integrity_check OK",
      },
      {
        assetKey: "world:amiya",
        label: "Amiya 16K×16K 主世界",
        subLabel: "-8192..+8192 · 9.12 GiB · VSS + Kopia",
        layer: "L3_WORLD",
        frequency: "每日 04:00",
        backupEnabled: true,
        onlineRollbackEnabled: false,
        lastBackupAt: ago(730),
        lastBackupStatus: "SUCCEEDED",
        lastVerifiedRestoreAt: null,
        lastVerifiedNote: "待隔离 Windows 真机 VSS 压测 (QA-3)",
      },
      {
        assetKey: "world:odyssey",
        label: "Odyssey 生存世界",
        subLabel: "3.42 GiB · VSS + Kopia",
        layer: "L3_WORLD",
        frequency: "每日 04:00",
        backupEnabled: true,
        onlineRollbackEnabled: false,
        lastBackupAt: ago(730),
        lastBackupStatus: "SUCCEEDED",
        lastVerifiedRestoreAt: null,
        lastVerifiedNote: "待隔离 Windows 真机 VSS 压测 (QA-3)",
      },
      {
        assetKey: "domain:survival",
        label: "玩家自身背包快照（survival 域）",
        subLabel: "Amiya + Odyssey · 主背包/装备/末影箱 · 不含精妙背包与保险库",
        layer: "L1_PLAYER",
        frequency: "事件 + 2h",
        backupEnabled: true,
        onlineRollbackEnabled: false,
        lastBackupAt: ago(9),
        lastBackupStatus: "SUCCEEDED",
        lastVerifiedRestoreAt: ago(120),
        lastVerifiedNote: "YouerModSync 9 项真实库故障测试通过",
      },
      {
        assetKey: "domain:mek",
        label: "MEK 独立域（受限只读）",
        subLabel: "playerdata=false · sb=false · 停止禁领",
        layer: "L3_WORLD",
        frequency: "仅文件保护",
        backupEnabled: true,
        onlineRollbackEnabled: false,
        lockedDisabled: true,
        lastBackupAt: ago(730),
        lastBackupStatus: "SUCCEEDED",
        lastVerifiedRestoreAt: null,
        lastVerifiedNote: "严禁自启与在线回档（待模组验收）",
      },
    ],
    runs: [
      {
        runId: "run_20261130_1600_win_db",
        batchId: "b_20261130_160000",
        agentId: "win-game-01",
        assetKey: "db:win-mysql80",
        layer: "L2_DB",
        triggerSource: "schedule",
        triggeredBy: "scheduler",
        status: "SUCCEEDED",
        kopiaSnapshotId: "k2f9c8a41e7701b",
        pinned: false,
        pinNote: "",
        freezeMs: 0,
        msptP95Ms: null,
        msptP99Ms: null,
        vssPeakBytes: 0,
        durationMs: 1840,
        logicalBytes: Math.round(14.6 * MiB),
        deltaBytes: Math.round(1.9 * MiB),
        dbLogPosition: "snapshot@16:00:02",
        sha256: "6b81f3ed3f3ab2a49c2b8bb60e72d1a5f57e6c7d487f6d7b29ed17ddeb12e610",
        verifiedAt: ago(16),
        startedAt: ago(26),
        finishedAt: ago(25.9),
      },
      {
        runId: "run_20261130_1600_linux_db",
        batchId: "b_20261130_160000",
        agentId: "linux-ctrl-01",
        assetKey: "db:linux-mariadb",
        layer: "L2_DB",
        triggerSource: "schedule",
        triggeredBy: "scheduler",
        status: "SUCCEEDED",
        kopiaSnapshotId: "k883b1e02ac994d",
        pinned: false,
        pinNote: "",
        freezeMs: 0,
        msptP95Ms: null,
        msptP99Ms: null,
        vssPeakBytes: 0,
        durationMs: 920,
        logicalBytes: Math.round(46.2 * MiB),
        deltaBytes: Math.round(3.1 * MiB),
        dbLogPosition: "snapshot@16:00:01",
        sha256: "3d91bd06dd55cbb9566e3b875d44251a17cc42a0eb918584f72edf5b615b28da",
        verifiedAt: ago(16),
        startedAt: ago(26),
        finishedAt: ago(25.95),
      },
      {
        runId: "run_20261130_1600_login_sql",
        batchId: "b_20261130_160000",
        agentId: "win-game-01",
        assetKey: "sqlite:login-pvp",
        layer: "L1_SQLITE",
        triggerSource: "schedule",
        triggeredBy: "scheduler",
        status: "SUCCEEDED",
        kopiaSnapshotId: "k4a0e92cc31f0a2",
        pinned: false,
        pinNote: "",
        freezeMs: 0,
        msptP95Ms: null,
        msptP99Ms: null,
        vssPeakBytes: 0,
        durationMs: 410,
        logicalBytes: Math.round(8.4 * MiB),
        deltaBytes: Math.round(0.4 * MiB),
        dbLogPosition: "integrity_check=ok (2 SQLite)",
        sha256: "f8b40f47208b4a566506baa1a2ed38c5b81a632b7e59ef14b3abe14f18166b90",
        verifiedAt: ago(12),
        startedAt: ago(12.2),
        finishedAt: ago(12.1),
      },
      {
        runId: "run_20261130_0515_s3_cold",
        batchId: "b_20261130_050000",
        agentId: "win-game-01",
        assetKey: "s3:rains3-cold",
        layer: "S3_COLD",
        triggerSource: "schedule",
        triggeredBy: "scheduler",
        status: "SUCCEEDED",
        kopiaSnapshotId: "cold/win/20261130-051500.tar.zst.age",
        pinned: false,
        pinNote: "",
        freezeMs: 0,
        msptP95Ms: null,
        msptP99Ms: null,
        vssPeakBytes: 0,
        durationMs: 112400,
        logicalBytes: Math.round(318 * MiB),
        deltaBytes: Math.round(318 * MiB),
        dbLogPosition: "RainS3 条件 PUT (≤3 MB/s)",
        sha256: "ac17bb9ce7a75bcc1ab879f0b249dffa68e013050e9563a363c43d7ada2b7cf5",
        verifiedAt: ago(668),
        startedAt: ago(672),
        finishedAt: ago(670),
      },
      {
        runId: "run_20261130_0400_amiya_world",
        batchId: "b_20261130_040000",
        agentId: "win-game-01",
        assetKey: "world:amiya",
        layer: "L3_WORLD",
        triggerSource: "schedule",
        triggeredBy: "scheduler",
        status: "SUCCEEDED",
        kopiaSnapshotId: "k91d208ff0a441e",
        pinned: true,
        pinNote: "11-30 凌晨例行基线",
        freezeMs: 2680,
        msptP95Ms: 22.4,
        msptP99Ms: 31.8,
        vssPeakBytes: Math.round(1.4 * GiB),
        durationMs: 148200,
        logicalBytes: Math.round(9.12 * GiB),
        deltaBytes: Math.round(412 * MiB),
        dbLogPosition: "1024 region files · VSS",
        sha256: "7e3af552f154baf732c82386e1b7e5f99537acb8272feeb3c62c0b626af5aef6",
        verifiedAt: null,
        startedAt: ago(785),
        finishedAt: ago(782),
      },
      {
        runId: "run_20261129_1400_amiya_world",
        batchId: "b_20261129_140000",
        agentId: "win-game-01",
        assetKey: "world:amiya",
        layer: "L3_WORLD",
        triggerSource: "schedule",
        triggeredBy: "scheduler",
        status: "SUCCEEDED",
        kopiaSnapshotId: "k8c31b20e91a04d",
        pinned: false,
        pinNote: "",
        freezeMs: 2440,
        msptP95Ms: 21.8,
        msptP99Ms: 30.2,
        vssPeakBytes: Math.round(1.3 * GiB),
        durationMs: 139000,
        logicalBytes: Math.round(9.08 * GiB),
        deltaBytes: Math.round(295 * MiB),
        dbLogPosition: "1024 region files · VSS",
        sha256: "b8f20e12d44a9c3301f7e812a94c51e083d19a47c2b06f1190e84d3a771c2290",
        verifiedAt: ago(1400),
        startedAt: ago(1625),
        finishedAt: ago(1622),
      },
      {
        runId: "run_20261129_0400_amiya_world",
        batchId: "b_20261129_040000",
        agentId: "win-game-01",
        assetKey: "world:amiya",
        layer: "L3_WORLD",
        triggerSource: "pre_release",
        triggeredBy: "xiwanzi",
        status: "SUCCEEDED",
        kopiaSnapshotId: "k770a1c4bb0129c",
        pinned: true,
        pinNote: "聊天 0.2.2 发版前锁定基线",
        freezeMs: 2910,
        msptP95Ms: 24.1,
        msptP99Ms: 34.5,
        vssPeakBytes: Math.round(1.6 * GiB),
        durationMs: 162500,
        logicalBytes: Math.round(9.05 * GiB),
        deltaBytes: Math.round(388 * MiB),
        dbLogPosition: "1024 region files · VSS",
        sha256: "247934e6db198d42c7b9e99b031d93f7e752b558f2677150ad34df73742486a5",
        verifiedAt: ago(1900),
        startedAt: ago(2225),
        finishedAt: ago(2222),
      },
      {
        runId: "run_20261130_0400_odyssey_world",
        batchId: "b_20261130_040000",
        agentId: "win-game-01",
        assetKey: "world:odyssey",
        layer: "L3_WORLD",
        triggerSource: "schedule",
        triggeredBy: "scheduler",
        status: "SUCCEEDED",
        kopiaSnapshotId: "k51e08a3cc9411f",
        pinned: false,
        pinNote: "",
        freezeMs: 1890,
        msptP95Ms: 16.8,
        msptP99Ms: 24.2,
        vssPeakBytes: Math.round(0.6 * GiB),
        durationMs: 64300,
        logicalBytes: Math.round(3.42 * GiB),
        deltaBytes: Math.round(128 * MiB),
        dbLogPosition: "level-name=world · VSS",
        sha256: "e4e4c4b7791c6e1c9888bccbf52dcaeadc76110673f56b601f463f6ea32a7a63",
        verifiedAt: null,
        startedAt: ago(784),
        finishedAt: ago(783),
      },
      {
        runId: "run_20261130_0500_win_db",
        batchId: "b_20261130_050000",
        agentId: "win-game-01",
        assetKey: "db:win-mysql80",
        layer: "L2_DB",
        triggerSource: "schedule",
        triggeredBy: "scheduler",
        status: "SUCCEEDED",
        kopiaSnapshotId: "k119e3c0aa8810b",
        pinned: false,
        pinNote: "",
        freezeMs: 0,
        msptP95Ms: null,
        msptP99Ms: null,
        vssPeakBytes: 0,
        durationMs: 1710,
        logicalBytes: Math.round(14.2 * MiB),
        deltaBytes: Math.round(1.4 * MiB),
        dbLogPosition: "snapshot@05:00:02",
        sha256: "1ef530a30e7522431bdc27dc8eaa5cecae4a9988f99e05ae336b45020afc23db",
        verifiedAt: ago(660),
        startedAt: ago(725),
        finishedAt: ago(724.9),
      },
      {
        runId: "run_20261130_0500_linux_db",
        batchId: "b_20261130_050000",
        agentId: "linux-ctrl-01",
        assetKey: "db:linux-mariadb",
        layer: "L2_DB",
        triggerSource: "schedule",
        triggeredBy: "scheduler",
        status: "SUCCEEDED",
        kopiaSnapshotId: "k620d9a8fe1144c",
        pinned: false,
        pinNote: "",
        freezeMs: 0,
        msptP95Ms: null,
        msptP99Ms: null,
        vssPeakBytes: 0,
        durationMs: 890,
        logicalBytes: Math.round(45.8 * MiB),
        deltaBytes: Math.round(2.7 * MiB),
        dbLogPosition: "snapshot@05:00:01",
        sha256: "aa89ebf7275550c1f185b9b20c9f9d6fc127c345fc49d4aee30072903c17e222",
        verifiedAt: ago(660),
        startedAt: ago(725),
        finishedAt: ago(724.95),
      },
    ],
    // 玩家自身背包时间轴（主背包/装备/副手/末影箱；不含精妙背包外部存储与保险库）
    players: [
      {
        playerUuid: "61625975-8b40-4e4d-af83-13ec65835697",
        playerName: "xiwanzi",
        online: true,
        currentServer: "amiya",
        pendingRestore: null,
        snapshots: [
          {
            snapshotId: "ps_20261130_1648_death",
            playerUuid: "61625975-8b40-4e4d-af83-13ec65835697",
            playerName: "xiwanzi",
            inventoryDomain: "survival",
            sourceServer: "amiya",
            triggerReason: "death",
            syncHistoryRef: "youermodsync-v1:9c189dbc:41a0",
            blobSizeBytes: 32480,
            skippedBackpackHint: 1,
            expLevel: 68,
            locationSummary: "world (-412, 64, 188)",
            createdAt: ago(14),
          },
          {
            snapshotId: "ps_20261130_1610_switch",
            playerUuid: "61625975-8b40-4e4d-af83-13ec65835697",
            playerName: "xiwanzi",
            inventoryDomain: "survival",
            sourceServer: "odyssey",
            triggerReason: "switch",
            syncHistoryRef: "youermodsync-v1:8b021a10:419f",
            blobSizeBytes: 31120,
            skippedBackpackHint: 1,
            expLevel: 67,
            locationSummary: "odyssey -> amiya",
            createdAt: ago(52),
          },
          {
            snapshotId: "ps_20261130_1400_periodic",
            playerUuid: "61625975-8b40-4e4d-af83-13ec65835697",
            playerName: "xiwanzi",
            inventoryDomain: "survival",
            sourceServer: "amiya",
            triggerReason: "periodic",
            syncHistoryRef: "youermodsync-v1:7a114f02:419e",
            blobSizeBytes: 30640,
            skippedBackpackHint: 0,
            expLevel: 66,
            locationSummary: "world (12, 71, -88)",
            createdAt: ago(182),
          },
          {
            snapshotId: "ps_20261129_2318_quit",
            playerUuid: "61625975-8b40-4e4d-af83-13ec65835697",
            playerName: "xiwanzi",
            inventoryDomain: "survival",
            sourceServer: "amiya",
            triggerReason: "quit",
            syncHistoryRef: "youermodsync-v1:5d902b11:4192",
            blobSizeBytes: 28940,
            skippedBackpackHint: 0,
            expLevel: 62,
            locationSummary: "安全退服落盘",
            createdAt: ago(1065),
          },
        ],
      },
      {
        playerUuid: "69e80faa-1395-4429-a202-84ed2bf902c7",
        playerName: "ElmastorVox",
        online: false,
        currentServer: "",
        pendingRestore: null,
        snapshots: [
          {
            snapshotId: "ps_20261130_1320_quit",
            playerUuid: "69e80faa-1395-4429-a202-84ed2bf902c7",
            playerName: "ElmastorVox",
            inventoryDomain: "survival",
            sourceServer: "amiya",
            triggerReason: "quit",
            syncHistoryRef: "youermodsync-v1:4e921c03:201a",
            blobSizeBytes: 21400,
            skippedBackpackHint: 0,
            expLevel: 34,
            locationSummary: "安全退服落盘",
            createdAt: ago(225),
          },
          {
            snapshotId: "ps_20261129_2100_periodic",
            playerUuid: "69e80faa-1395-4429-a202-84ed2bf902c7",
            playerName: "ElmastorVox",
            inventoryDomain: "survival",
            sourceServer: "odyssey",
            triggerReason: "periodic",
            syncHistoryRef: "youermodsync-v1:3a810d44:2014",
            blobSizeBytes: 19880,
            skippedBackpackHint: 0,
            expLevel: 31,
            locationSummary: "odyssey (90, 68, 320)",
            createdAt: ago(1200),
          },
        ],
      },
    ],
    playerAudits: [
      {
        operationId: "81b9c230-4f7e-4a12-901a-77c2d0f11e02",
        incidentId: "INC-20261129-014",
        operatorName: "xiwanzi",
        playerName: "ElmastorVox",
        inventoryDomain: "survival",
        targetServer: "amiya",
        mode: "GM_IN_GAME_INSPECT",
        sourceSnapshotId: "ps_20261129_2100_periodic",
        preSnapshotId: null,
        stage: "PUSHED_TO_GM",
        receiptRef: "/dcore snapshot inspect ps_20261129_2100_periodic",
        reason: "游戏内只读核查玩家背包快照",
        createdAt: ago(1120),
      },
    ],
    restoreJobs: [],
    qaGates: [
      { id: "QA-1", title: "MySQL 8.0.45 三库同进程导出与隔离导回", status: "LOCAL_PASS", note: "本机 2 个隔离实例通过；待补游戏宿主 4 节点锚点对照" },
      { id: "QA-2", title: "Login PVP 两份 WAL SQLite 恢复校验", status: "LOCAL_PASS", note: "Kopia + age 加解密与 PRAGMA integrity_check 通过；待隔离 Login 起服" },
      { id: "QA-3", title: "Windows 10 真 VSS 压测与隔离起服", status: "PENDING_HOST", note: "租约与看门狗单测通过；待隔离 Windows 实测 freeze/MSPT/VSS" },
      { id: "QA-4", title: "E 盘前置准入与 Linux 5G 小盘熔断", status: "LOCAL_PASS", note: "阈值单测通过；待实盘空间注入" },
      { id: "QA-5", title: "RainS3 条件写 412 / 3–5 天称量 / 异机还原", status: "PARTIAL", note: "412 防覆盖通过；待配置桶 Lifecycle/Object Lock 并连续称量" },
      { id: "QA-6", title: "空白机 RTO 与双机跨库对账演练", status: "WAITING_P2", note: "待建立当前制品可取回清单后执行 Phase 2 演练" },
      { id: "QA-7", title: "玩家自身背包快照、在线/离线恢复与 GM 只读查看", status: "WAITING_P3", note: "V2.4 仅保玩家背包，回档自动跳过精妙背包物品；不含保险库与核销告警" },
      { id: "QA-8", title: "物理机免桌面重启有序自启（禁启 MEK）", status: "PARTIAL", note: "白名单脚本拒绝 MEK 自启已测；待真实重启演练" },
      { id: "QA-9", title: "S3 断网 / 满容 / 强杀 Agent 游戏零阻塞", status: "PARTIAL", note: "中断导出无脏快照已测；待游戏服在线故障注入" },
      { id: "QA-10", title: "后台地图局部/整图与全服一键回档编排", status: "WAITING_P3", note: "前端向导与 SSE 协议已就绪；待 Phase 3 后端编排联调" },
    ],
  };
}

class MockBackupBackend {
  constructor() {
    this.store = createInitialMockStore();
    this.listeners = new Map();
  }

  setRehearsalRollbackUnlocked(unlocked) {
    this.store.rehearsalRollbackUnlocked = Boolean(unlocked);
    this.store.assets.forEach((a) => {
      if (!a.lockedDisabled) a.onlineRollbackEnabled = Boolean(unlocked);
    });
  }

  async overview() {
    const pendingPlayerRestores = this.store.players.filter((p) => Boolean(p.pendingRestore)).length;
    const activeRestoreJobs = this.store.restoreJobs.filter(
      (j) => j.status === "RUNNING" || j.status === "AWAITING_APPROVAL",
    ).length;
    return {
      mode: "mock",
      rehearsalRollbackUnlocked: this.store.rehearsalRollbackUnlocked,
      pendingPlayerRestores,
      activeRestoreJobs,
      agents: this.store.agents,
      assets: this.store.assets,
      qaGates: this.store.qaGates,
    };
  }

  async runs({ layer = "ALL", assetKey = "ALL", batchId = "" } = {}) {
    let items = [...this.store.runs];
    if (layer && layer !== "ALL") items = items.filter((r) => r.layer === layer);
    if (assetKey && assetKey !== "ALL") items = items.filter((r) => r.assetKey === assetKey);
    if (batchId) items = items.filter((r) => r.batchId === batchId);

    const batchesMap = new Map();
    for (const r of this.store.runs) {
      if (!r.batchId) continue;
      if (!batchesMap.has(r.batchId)) {
        batchesMap.set(r.batchId, {
          batchId: r.batchId,
          createdAt: r.startedAt,
          assets: [],
          hasLinuxDb: false,
          hasWinDb: false,
          hasLoginSqlite: false,
          hasWorld: false,
          verified: true,
        });
      }
      const b = batchesMap.get(r.batchId);
      b.assets.push(r.assetKey);
      if (r.assetKey === "db:linux-mariadb") b.hasLinuxDb = true;
      if (r.assetKey === "db:win-mysql80") b.hasWinDb = true;
      if (r.assetKey === "sqlite:login-pvp") b.hasLoginSqlite = true;
      if (r.layer === "L3_WORLD") b.hasWorld = true;
      if (!r.verifiedAt) b.verified = false;
    }

    return { items, batches: [...batchesMap.values()] };
  }

  async triggerRun({ assetKey, pin = false, pinNote = "" }) {
    const asset = this.store.assets.find((a) => a.assetKey === assetKey);
    const nowIso = new Date().toISOString();
    const runId = `run_manual_${Date.now()}`;
    const batchId = `b_manual_${Date.now().toString().slice(-6)}`;
    const newRun = {
      runId,
      batchId,
      agentId: assetKey === "db:linux-mariadb" ? "linux-ctrl-01" : "win-game-01",
      assetKey: assetKey || "db:win-mysql80",
      layer: asset?.layer || "L2_DB",
      triggerSource: pin ? "pre_release" : "manual",
      triggeredBy: "xiwanzi",
      status: "SUCCEEDED",
      kopiaSnapshotId: `k${Math.random().toString(16).slice(2, 16)}`,
      pinned: Boolean(pin),
      pinNote: pinNote || (pin ? "手动发版前锁定" : ""),
      freezeMs: asset?.layer === "L3_WORLD" ? 2420 : 0,
      msptP95Ms: asset?.layer === "L3_WORLD" ? 21.6 : null,
      msptP99Ms: asset?.layer === "L3_WORLD" ? 29.4 : null,
      vssPeakBytes: asset?.layer === "L3_WORLD" ? Math.round(1.2 * GiB) : 0,
      durationMs: asset?.layer === "L3_WORLD" ? 89200 : 1320,
      logicalBytes: asset?.layer === "L3_WORLD" ? Math.round(9.14 * GiB) : Math.round(14.8 * MiB),
      deltaBytes: asset?.layer === "L3_WORLD" ? Math.round(196 * MiB) : Math.round(1.6 * MiB),
      dbLogPosition: `manual@${formatShortClock(nowIso)}`,
      sha256: `${Math.random().toString(16).slice(2)}${Math.random().toString(16).slice(2)}`.padEnd(64, "a").slice(0, 64),
      verifiedAt: nowIso,
      startedAt: nowIso,
      finishedAt: nowIso,
    };
    this.store.runs.unshift(newRun);
    if (asset) {
      asset.lastBackupAt = nowIso;
      asset.lastBackupStatus = "SUCCEEDED";
    }
    return newRun;
  }

  async pinRun(runId, { pinned, pinNote = "" }) {
    const run = this.store.runs.find((r) => r.runId === runId);
    if (!run) throw Object.assign(new Error("未找到对应快照"), { status: 404, code: "NOT_FOUND" });
    run.pinned = Boolean(pinned);
    run.pinNote = pinned ? pinNote || "管理员锁定" : "";
    return run;
  }

  async playerSnapshots(q = "", domain = "survival") {
    const term = String(q || "").trim().toLowerCase();
    const matched = this.store.players.filter(
      (p) => !term || p.playerName.toLowerCase().includes(term) || p.playerUuid.toLowerCase().includes(term),
    );
    return {
      domain,
      rollbackAllowed: domain === "survival" && this.store.rehearsalRollbackUnlocked,
      domainNotice:
        domain === "mek"
          ? "MEK 域当前配置 playerdata=false / sophisticatedbackpacks=false，仅保护世界与本地文件，严禁开放 Sync 在线恢复。"
          : "",
      players: matched.map((p) => ({
        playerUuid: p.playerUuid,
        playerName: p.playerName,
        online: p.online,
        currentServer: p.currentServer,
        pendingRestore: p.pendingRestore,
        snapshots: domain === "mek" ? [] : p.snapshots,
      })),
    };
  }

  async inspectInGame({ snapshotId, gmGameId = "xiwanzi" }) {
    const command = `/dcore snapshot inspect ${snapshotId}`;
    const nowIso = new Date().toISOString();
    this.store.playerAudits.unshift({
      operationId: makeOperationId(),
      incidentId: "GM-INSPECT",
      operatorName: gmGameId,
      playerName: snapshotId,
      inventoryDomain: "survival",
      targetServer: "amiya",
      mode: "GM_IN_GAME_INSPECT",
      sourceSnapshotId: snapshotId,
      preSnapshotId: null,
      stage: "PUSHED_TO_GM",
      receiptRef: command,
      reason: "向在线 GM 推送游戏内原生只读快照界面",
      createdAt: nowIso,
    });
    return {
      snapshotId,
      gmGameId,
      command,
      pushed: true,
      note: "已向在线 GM 客户端下发只读打开指令；若 GM 暂未在线，可复制命令进服后直接执行。",
    };
  }

  async restorePlayerSnapshot(body) {
    const {
      operationId = makeOperationId(),
      incidentId = "",
      playerUuid,
      domain = "survival",
      sourceSnapshotId,
      reason = "",
    } = body || {};

    if (domain === "mek") {
      throw Object.assign(new Error("MEK 域严禁执行 Sync 在线整点恢复（403 DOMAIN_ROLLBACK_DISABLED）。"), {
        status: 403,
        code: "DOMAIN_ROLLBACK_DISABLED",
      });
    }
    if (!this.store.rehearsalRollbackUnlocked) {
      throw Object.assign(
        new Error("生产回档开关当前已锁定（online_rollback_enabled = 0）。请先在右上角切换「演练模式解锁」体验流程。"),
        { status: 403, code: "ROLLBACK_GATE_LOCKED" },
      );
    }
    if (!incidentId.trim() || !reason.trim()) {
      throw Object.assign(new Error("必须填写工单编号与恢复原因。"), { status: 400, code: "VALIDATION_ERROR" });
    }

    const player = this.store.players.find((p) => p.playerUuid === playerUuid);
    if (!player) throw Object.assign(new Error("未找到玩家档案"), { status: 404, code: "NOT_FOUND" });
    const snap = player.snapshots.find((s) => s.snapshotId === sourceSnapshotId);
    if (!snap) throw Object.assign(new Error("未找到指定玩家背包快照"), { status: 404, code: "NOT_FOUND" });

    const nowIso = new Date().toISOString();
    const preSnapId = `ps_pre_${Date.now().toString().slice(-6)}`;
    const skippedBackpackItems = Number(snap.skippedBackpackHint || 0);

    // 离线写入待生效队列；在线走 YouerModSync 屏障立即生效（自动跳过 sophisticatedbackpacks:*）
    const isOnline = player.online;
    if (isOnline) {
      player.snapshots.unshift({
        ...snap,
        snapshotId: preSnapId,
        triggerReason: "pre_rollback",
        locationSummary: "背包回档前自动保底",
        createdAt: nowIso,
      });
    } else {
      player.pendingRestore = {
        operationId,
        incidentId: incidentId.trim(),
        sourceSnapshotId,
        createdAt: nowIso,
      };
    }

    const audit = {
      operationId,
      incidentId: incidentId.trim(),
      operatorName: "xiwanzi",
      playerName: player.playerName,
      inventoryDomain: domain,
      targetServer: player.currentServer || "offline-queue",
      mode: isOnline ? "INVENTORY_RESTORE_ONLINE" : "INVENTORY_RESTORE_QUEUED",
      sourceSnapshotId,
      preSnapshotId: isOnline ? preSnapId : "上线应用前自动拍摄",
      stage: isOnline ? "SYNC_COMMITTED" : "QUEUED_FOR_NEXT_LOGIN",
      receiptRef: isOnline
        ? `youermodsync-v1:${operationId.slice(0, 8)}`
        : `pending-restore:${operationId.slice(0, 8)}`,
      skippedBackpackItems: isOnline ? skippedBackpackItems : 0,
      reason: reason.trim(),
      createdAt: nowIso,
    };
    this.store.playerAudits.unshift(audit);
    return audit;
  }

  async preflightRestore(body) {
    const { jobType, targetNode = "amiya", sourceRunId, regionBox, sourceBatchId, includeWorlds = false } = body || {};
    const winAgent = this.store.agents[0];
    const eFree = winAgent.driveFreeBytes;

    if (jobType === "MAP_REGION") {
      const reg = computeRegionFiles(regionBox);
      if (reg.regionCount <= 0) {
        throw Object.assign(new Error("请输入有效的 X/Z 坐标范围"), { status: 400, code: "INVALID_BOX" });
      }
      if (reg.regionCount > 64) {
        throw Object.assign(new Error(`单次局部选区过大（${reg.regionCount} 个区域），请缩小坐标或改用整图回档。`), {
          status: 400,
          code: "REGION_TOO_LARGE",
        });
      }
      const run = this.store.runs.find((r) => r.runId === sourceRunId);
      return {
        jobType,
        targetNode,
        sourceRunId,
        sourceTimeLabel: run ? `${formatShortClock(run.startedAt)}（${formatTime(run.startedAt)}）` : sourceRunId,
        estimatedStopNodes: [targetNode],
        affectedRegionCount: reg.regionCount,
        totalAffectedFiles: reg.files.length,
        estimatedRestoreBytes: reg.regionCount * 12 * MiB,
        eDriveFreeBytes: eFree,
        eDriveAdmissionPassed: true,
        warnings: [
          `将广播并安全停止 ${targetNode}，自动为待覆盖的 ${reg.files.length} 个 .mca 拍摄保底快照，再原子替换并拉起。`,
          "不触碰 MEK（保持停止禁领）与 PVPTest。",
        ],
      };
    }

    if (jobType === "MAP_FULL") {
      const run = this.store.runs.find((r) => r.runId === sourceRunId);
      return {
        jobType,
        targetNode,
        sourceRunId,
        sourceTimeLabel: run ? `${formatShortClock(run.startedAt)}（${formatTime(run.startedAt)}）` : sourceRunId,
        estimatedStopNodes: [targetNode],
        affectedRegionCount: 1024,
        totalAffectedFiles: 3120,
        estimatedRestoreBytes: run?.logicalBytes || Math.round(9.12 * GiB),
        eDriveFreeBytes: eFree,
        eDriveAdmissionPassed: true,
        warnings: [
          `将安全停止 ${targetNode}，先拍整图保底快照，再由 Kopia 原子恢复并自动拉起节点。`,
          "仅回退地图地形，不修改跨服库存库；需同步回退经济/背包请选「全服同批次跨库回档」。",
        ],
      };
    }

    return {
      jobType: "CLUSTER_BATCH",
      sourceBatchId: sourceBatchId || "b_20261130_160000",
      includeWorlds,
      estimatedStopNodes: ["Amiya", "Odyssey", "Login"],
      skewSeconds: 1,
      pendingOrdersInWindow: 2,
      claimedMailsInWindow: 1,
      purgedAccountsToVerify: 65,
      eDriveFreeBytes: eFree,
      eDriveAdmissionPassed: true,
      warnings: [
        "自动开启维护模式冻结发货、退款、邮件、自动重试与图片 GC 队列。",
        "还原后停在「等待核验放行」，核对 0 重复交付、0 已清账号复活后再点开服。",
      ],
    };
  }

  async executeRestore(body) {
    if (!this.store.rehearsalRollbackUnlocked) {
      throw Object.assign(
        new Error("生产回档开关当前已锁定（online_rollback_enabled = 0）。可在右上角切换「演练模式解锁」体验编排流程。"),
        { status: 403, code: "ROLLBACK_GATE_LOCKED" },
      );
    }
    const {
      operationId = makeOperationId(),
      incidentId = "",
      reason = "",
      jobType,
      targetNode = "amiya",
      sourceRunId,
      sourceBatchId,
    } = body || {};
    if (!incidentId.trim() || !reason.trim()) {
      throw Object.assign(new Error("请填写工单号与回档原因。"), { status: 400, code: "VALIDATION_ERROR" });
    }
    const jobId = `job_${Date.now().toString().slice(-6)}`;
    const nowIso = new Date().toISOString();

    const stepDefs =
      jobType === "CLUSTER_BATCH"
        ? [
            { key: "FREEZE_QUEUES", label: "开启维护模式，冻结发货/退款/邮件/自动重试与 GC 队列" },
            { key: "STOP_NODES", label: "经 MCSM 安全停服（Amiya / Odyssey / Login；跳过 MEK）" },
            { key: "PRE_BACKUP", label: "强制生成回档前双机保底快照 (pre_rollback)" },
            { key: "RESTORE_DBS", label: "还原 Linux 业务库 + Windows MySQL 8.0.45 三库 + Login SQLite" },
            { key: "RECONCILE", label: "自动执行三方账本对账与已清理账号/准入重验" },
            { key: "AWAITING_APPROVAL", label: "等待管理员核对对账单并点击「确认放行开服」" },
            { key: "RESUME_CLUSTER", label: "解除维护模式并按白名单拉起常驻游戏节点" },
          ]
        : [
            { key: "PRECHECK", label: "校验目标快照、E 盘前置准入与节点状态" },
            { key: "NOTIFY_AND_STOP", label: `游戏内广播倒计时并经 MCSM 安全停止 ${targetNode}` },
            { key: "PRE_BACKUP", label: "强制先拍当前世界/选区保底快照 (pre_rollback)" },
            { key: "RESTORE_FILES", label: jobType === "MAP_REGION" ? "Kopia 精准抽取目标坐标 .mca 原子替换" : "Kopia 整图还原并校验摘要" },
            { key: "START_AND_VERIFY", label: `经 MCSM 拉起 ${targetNode} 并等待 Core WSS 上线 ACK` },
          ];

    const job = {
      jobId,
      operationId,
      incidentId: incidentId.trim(),
      operatorName: "xiwanzi",
      jobType,
      targetNode,
      sourceRunId: sourceRunId || null,
      sourceBatchId: sourceBatchId || null,
      preBackupRunId: `run_pre_${jobId}`,
      status: "RUNNING",
      currentStep: stepDefs[0].key,
      progressPercent: 12,
      steps: stepDefs.map((s, idx) => ({ ...s, status: idx === 0 ? "RUNNING" : "PENDING", at: idx === 0 ? nowIso : null })),
      logs: [`[${formatTime(nowIso)}] 启动编排任务 ${jobId}（${jobType} · 工单 ${incidentId.trim()}）`],
      reconcileReport: null,
      reason: reason.trim(),
      createdAt: nowIso,
      finishedAt: null,
    };
    this.store.restoreJobs.unshift(job);
    this._simulateJobProgress(job);
    return job;
  }

  _emit(jobId, evt) {
    this.listeners.get(jobId)?.forEach((fn) => fn(evt));
  }

  _simulateJobProgress(job) {
    const isCluster = job.jobType === "CLUSTER_BATCH";
    const stopIdx = isCluster ? 5 : job.steps.length;
    let idx = 0;

    const advance = () => {
      if (job.status !== "RUNNING") return;
      const nowIso = new Date().toISOString();
      if (idx < stopIdx) {
        job.steps[idx].status = "DONE";
        job.steps[idx].at = nowIso;
        job.logs.push(`[${formatTime(nowIso)}] ✓ ${job.steps[idx].label}`);
      }
      idx += 1;
      if (isCluster && idx === 5) {
        job.steps[5].status = "WAITING";
        job.steps[5].at = nowIso;
        job.currentStep = "AWAITING_APPROVAL";
        job.status = "AWAITING_APPROVAL";
        job.progressPercent = 82;
        job.reconcileReport = {
          duplicateDeliveryRiskCount: 0,
          reconciledOrderCount: 2,
          verifiedClaimedMailCount: 1,
          purgedAccountsVerifiedAbsent: 65,
          loginSqliteIntegrityOk: true,
          summary: "三方账本与已清账号重验通过：0 重复交付风险，0 已清账号复活，可安全放行开服。",
        };
        job.logs.push(`[${formatTime(nowIso)}] ⏸ 自动对账完成，停在 AWAITING_APPROVAL 等待放行。`);
        this._emit(job.jobId, { type: "awaiting_approval", job: JSON.parse(JSON.stringify(job)) });
        return;
      }
      if (idx >= job.steps.length) {
        job.status = "SUCCEEDED";
        job.currentStep = "DONE";
        job.progressPercent = 100;
        job.finishedAt = nowIso;
        job.logs.push(`[${formatTime(nowIso)}] ✅ 任务完成，保底快照：${job.preBackupRunId}`);
        this._emit(job.jobId, { type: "completed", job: JSON.parse(JSON.stringify(job)) });
        return;
      }
      job.steps[idx].status = "RUNNING";
      job.steps[idx].at = nowIso;
      job.currentStep = job.steps[idx].key;
      job.progressPercent = Math.min(92, Math.round((idx / job.steps.length) * 100));
      this._emit(job.jobId, { type: "step_update", job: JSON.parse(JSON.stringify(job)) });
      setTimeout(advance, 800);
    };
    setTimeout(advance, 700);
  }

  async resumeRestore(jobId) {
    const job = this.store.restoreJobs.find((j) => j.jobId === jobId);
    if (!job || job.status !== "AWAITING_APPROVAL") {
      throw Object.assign(new Error("任务当前不在等待放行状态"), { status: 409, code: "INVALID_STATE" });
    }
    const nowIso = new Date().toISOString();
    job.steps[5].status = "DONE";
    job.steps[5].at = nowIso;
    job.steps[6].status = "RUNNING";
    job.steps[6].at = nowIso;
    job.status = "RUNNING";
    job.currentStep = "RESUME_CLUSTER";
    job.progressPercent = 92;
    job.logs.push(`[${formatTime(nowIso)}] 已确认放行，正在拉起白名单常驻节点（Velocity / Login / Amiya / Odyssey）…`);
    this._emit(job.jobId, { type: "step_update", job: JSON.parse(JSON.stringify(job)) });

    setTimeout(() => {
      const doneIso = new Date().toISOString();
      job.steps[6].status = "DONE";
      job.steps[6].at = doneIso;
      job.status = "SUCCEEDED";
      job.currentStep = "DONE";
      job.progressPercent = 100;
      job.finishedAt = doneIso;
      job.logs.push(`[${formatTime(doneIso)}] ✅ 常驻服上线完成（MEK 保持停止禁领），维护模式已解除。`);
      this._emit(job.jobId, { type: "completed", job: JSON.parse(JSON.stringify(job)) });
    }, 850);
    return job;
  }

  async restoreJobs() {
    return { items: this.store.restoreJobs };
  }

  subscribeRestoreEvents(jobId, onEvent) {
    if (!this.listeners.has(jobId)) this.listeners.set(jobId, new Set());
    this.listeners.get(jobId).add(onEvent);
    return () => this.listeners.get(jobId)?.delete(onEvent);
  }

  async audits({ type = "all" } = {}) {
    return {
      playerAudits: type === "system" ? [] : this.store.playerAudits,
      systemJobs: type === "player" ? [] : this.store.restoreJobs,
    };
  }
}

export function createMockBackupBackend() {
  return new MockBackupBackend();
}

export function createBackupApi(client, { forceMock = false } = {}) {
  const mock = new MockBackupBackend();
  const allowPreview = import.meta.env?.DEV === true;
  let usingMock = Boolean(forceMock);

  const callOrFallback = async (realCall, mockCall) => {
    if (usingMock || (allowPreview && !client?.request)) {
      usingMock = true;
      return { data: await mockCall(), isMock: true };
    }
    try {
      const res = await realCall();
      return { data: res?.data ?? res, isMock: false };
    } catch (err) {
      if (allowPreview && (err?.status === 404 || err?.status === 501 || err?.code === "NOT_FOUND")) {
        usingMock = true;
        return { data: await mockCall(), isMock: true };
      }
      throw err;
    }
  };

  return {
    isMockMode: () => usingMock,
    setRehearsalRollbackUnlocked: (v) => mock.setRehearsalRollbackUnlocked(v),
    overview: () =>
      callOrFallback(
        () => client.request("/api/v1/admin/backups/overview"),
        () => mock.overview(),
      ),
    runs: (params = {}) => {
      const qs = new URLSearchParams();
      if (params.layer && params.layer !== "ALL") qs.set("layer", params.layer);
      if (params.assetKey && params.assetKey !== "ALL") qs.set("assetKey", params.assetKey);
      if (params.batchId) qs.set("batchId", params.batchId);
      const qStr = qs.toString() ? `?${qs.toString()}` : "";
      return callOrFallback(
        () => client.request(`/api/v1/admin/backups/runs${qStr}`),
        () => mock.runs(params),
      );
    },
    triggerRun: (body) =>
      callOrFallback(
        () => client.request("/api/v1/admin/backups/runs/trigger", { method: "POST", body }),
        () => mock.triggerRun(body),
      ),
    pinRun: (runId, body) =>
      callOrFallback(
        () => client.request(`/api/v1/admin/backups/runs/${encodeURIComponent(runId)}/pin`, { method: "POST", body }),
        () => mock.pinRun(runId, body),
      ),
    playerSnapshots: (q, domain) => {
      const qs = new URLSearchParams({ q: q || "", domain: domain || "survival" });
      return callOrFallback(
        () => client.request(`/api/v1/admin/backups/players/snapshots?${qs.toString()}`),
        () => mock.playerSnapshots(q, domain),
      );
    },
    inspectInGame: (body) =>
      callOrFallback(
        () => client.request("/api/v1/admin/backups/players/inspect-in-game", { method: "POST", body }),
        () => mock.inspectInGame(body),
      ),
    restorePlayerSnapshot: (body) =>
      callOrFallback(
        () =>
          client.request("/api/v1/admin/backups/players/restore", {
            method: "POST",
            body,
            idempotencyKey: body.operationId,
          }),
        () => mock.restorePlayerSnapshot(body),
      ),
    preflightRestore: (body) =>
      callOrFallback(
        () => client.request("/api/v1/admin/backups/restore/preflight", { method: "POST", body }),
        () => mock.preflightRestore(body),
      ),
    executeRestore: (body) =>
      callOrFallback(
        () =>
          client.request("/api/v1/admin/backups/restore/execute", {
            method: "POST",
            body,
            idempotencyKey: body.operationId,
          }),
        () => mock.executeRestore(body),
      ),
    resumeRestore: (jobId) =>
      callOrFallback(
        () => client.request(`/api/v1/admin/backups/restore/${encodeURIComponent(jobId)}/resume`, { method: "POST", body: {} }),
        () => mock.resumeRestore(jobId),
      ),
    restoreJobs: () =>
      callOrFallback(
        () => client.request("/api/v1/admin/backups/restore/jobs"),
        () => mock.restoreJobs(),
      ),
    subscribeRestoreEvents: (jobId, onEvent) => {
      if (usingMock || typeof EventSource === "undefined") {
        return mock.subscribeRestoreEvents(jobId, onEvent);
      }
      const es = new EventSource(`/api/v1/admin/backups/restore/${encodeURIComponent(jobId)}/events`, {
        withCredentials: true,
      });
      const forward = (type) => (e) => {
        try {
          onEvent({ type, ...JSON.parse(e.data) });
        } catch {}
      };
      es.addEventListener("step_update", forward("step_update"));
      es.addEventListener("awaiting_approval", forward("awaiting_approval"));
      es.addEventListener("completed", forward("completed"));
      es.addEventListener("failed", forward("failed"));
      return () => es.close();
    },
    audits: (params = {}) => {
      const qs = new URLSearchParams();
      if (params.type && params.type !== "all") qs.set("type", params.type);
      const qStr = qs.toString() ? `?${qs.toString()}` : "";
      return callOrFallback(
        () => client.request(`/api/v1/admin/backups/audits${qStr}`),
        () => mock.audits(params),
      );
    },
  };
}
