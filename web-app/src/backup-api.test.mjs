import test from "node:test";
import assert from "node:assert/strict";
import { computeRegionFiles, createBackupApi, createMockBackupBackend } from "./backup-api.js";

test("production backup API does not substitute demo records after an HTTP error", async () => {
  const error = Object.assign(new Error("endpoint not available"), { status: 404 });
  const api = createBackupApi({ request: async () => { throw error; } });
  await assert.rejects(() => api.overview(), (received) => received === error);
  assert.equal(api.isMockMode(), false);
});

test("computeRegionFiles converts block coordinates into exact Anvil .mca region triples", () => {
  const res = computeRegionFiles({ x1: -10, z1: -10, x2: 10, z2: 10 });
  assert.equal(res.rxMin, -1);
  assert.equal(res.rxMax, 0);
  assert.equal(res.rzMin, -1);
  assert.equal(res.rzMax, 0);
  assert.equal(res.regionCount, 4);
  assert.equal(res.files.length, 12);
  assert.equal(res.files.includes("region/r.-1.-1.mca"), true);
  assert.equal(res.files.includes("entities/r.0.0.mca"), true);
  assert.equal(res.files.includes("poi/r.0.-1.mca"), true);
});

test("V2.4 player inventory restore enforces lock/MEK 403, skips sophisticated backpacks, and queues offline players", async () => {
  const mock = createMockBackupBackend();

  await assert.rejects(
    () =>
      mock.restorePlayerSnapshot({
        operationId: "op-locked",
        incidentId: "INC-1",
        playerUuid: "61625975-8b40-4e4d-af83-13ec65835697",
        domain: "survival",
        sourceSnapshotId: "ps_20261130_1648_death",
        reason: "locked test",
      }),
    (err) => err.status === 403 && err.code === "ROLLBACK_GATE_LOCKED",
  );

  mock.setRehearsalRollbackUnlocked(true);

  await assert.rejects(
    () =>
      mock.restorePlayerSnapshot({
        operationId: "op-mek",
        incidentId: "INC-MEK",
        playerUuid: "61625975-8b40-4e4d-af83-13ec65835697",
        domain: "mek",
        sourceSnapshotId: "ps_20261130_1648_death",
        reason: "mek blocked",
      }),
    (err) => err.status === 403 && err.code === "DOMAIN_ROLLBACK_DISABLED",
  );

  // Online player restore commits immediately and skips sophisticatedbackpacks:* items
  const onlineRes = await mock.restorePlayerSnapshot({
    operationId: "op-online-1",
    incidentId: "INC-20261130-010",
    playerUuid: "61625975-8b40-4e4d-af83-13ec65835697",
    domain: "survival",
    sourceSnapshotId: "ps_20261130_1648_death",
    reason: "异常死亡背包回档",
  });
  assert.equal(onlineRes.stage, "SYNC_COMMITTED");
  assert.equal(onlineRes.skippedBackpackItems, 1);

  // Offline player restore queues cleanly for next login
  const offlineRes = await mock.restorePlayerSnapshot({
    operationId: "op-offline-1",
    incidentId: "INC-20261130-011",
    playerUuid: "69e80faa-1395-4429-a202-84ed2bf902c7",
    domain: "survival",
    sourceSnapshotId: "ps_20261130_1320_quit",
    reason: "离线玩家预约下次上线恢复",
  });
  assert.equal(offlineRes.stage, "QUEUED_FOR_NEXT_LOGIN");
  assert.equal(typeof mock.listWatchlist, "undefined");
});
