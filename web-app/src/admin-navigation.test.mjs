import test from "node:test";
import assert from "node:assert/strict";
import {
  OVERVIEW_NAV_ITEM,
  adminNavigation,
  adminNavigationGroups,
  findAdminNavItem,
  matchAdminSearch,
} from "./admin-navigation.js";

test("platform admin receives all 27 modules grouped into 5 operational domains plus overview", () => {
  const { groups, flatItems, hasOverview, supportOnly } = adminNavigationGroups(["platform.admin"]);
  assert.equal(supportOnly, false);
  assert.equal(hasOverview, true);
  assert.equal(groups.length, 5);
  assert.equal(flatItems.length, 27);
  assert.equal(adminNavigation(["platform.admin"]).length, 27);
  assert.equal(flatItems.find(i=>i.section==="world-travel")?.label, "世界传送");
  assert.equal(adminNavigationGroups(["support.manage"]).flatItems.some(i=>i.section==="world-travel"),false);
  // Every flat adminNavigation path appears in grouped navigation
  const groupedPaths = new Set(flatItems.map((i) => i.to));
  for (const [to] of adminNavigation(["platform.admin"])) {
    assert.equal(groupedPaths.has(to), true, `Missing ${to} in grouped navigation`);
  }
  assert.equal(flatItems.find(i=>i.section==="loading-scenes")?.label,"加载过场");
  const pass = flatItems.find((i) => i.section === "pass");
  const reservations = flatItems.find((i) => i.section === "reservation");
  assert.equal(reservations?.groupId, "commerce");
  assert.equal(matchAdminSearch(reservations, "yuyue"), true);
  assert.equal(adminNavigationGroups(["support.manage"]).flatItems.some(i => i.section === "reservation"), false);
  assert.equal(pass?.label, "协议通行证");
  assert.equal(pass?.groupId, "commerce");
  assert.equal(matchAdminSearch(pass, "txz"), true);
  assert.equal(matchAdminSearch(pass, "协议通行证"), true);
  assert.equal(matchAdminSearch(pass, "battlepass"), true);
  const shop = flatItems.find((i) => i.section === "shop");
  assert.equal(shop?.label, "采购中心");
  assert.equal(shop?.groupId, "commerce");
  assert.equal(matchAdminSearch(shop, "cgzx"), true);
  assert.equal(matchAdminSearch(shop, "采购中心"), true);
  assert.equal(matchAdminSearch(shop, "月卡"), true);
  assert.ok(flatItems.find(i => i.section === "vehicles" && i.label === "车辆管理"));
  assert.equal(adminNavigationGroups(["core.read"]).flatItems.some(i => i.section === "vehicles"), false);
  const dungeons = flatItems.find((i) => i.section === "dungeons");
  assert.equal(dungeons?.label, "副本编辑器");
  assert.equal(dungeons?.groupId, "commerce");
  assert.equal(matchAdminSearch(dungeons, "fb"), true);
  assert.equal(matchAdminSearch(dungeons, "副本编辑器"), true);
  assert.equal(matchAdminSearch(dungeons, "dungeon"), true);

  const backups = flatItems.find((i) => i.section === "backups");
  assert.equal(backups?.label, "灾备与回档");
  assert.equal(backups?.groupId, "system_audit");
  assert.equal(matchAdminSearch(backups, "hd"), true);
  assert.equal(matchAdminSearch(backups, "备份"), true);
  assert.equal(matchAdminSearch(backups, "backup"), true);
});

test("support-only agent sees only support ticket desk without overview clutter", () => {
  const { groups, flatItems, hasOverview, supportOnly } = adminNavigationGroups(["support.manage"]);
  assert.equal(supportOnly, true);
  assert.equal(hasOverview, false);
  assert.equal(groups.length, 1);
  assert.equal(flatItems.length, 1);
  assert.equal(flatItems[0].to, "/admin?section=support");
});

test("command palette search supports Chinese labels, English keys, and pinyin initials", () => {
  const { flatItems } = adminNavigationGroups(["platform.admin"]);
  assert.equal(flatItems.find(i=>i.section==="game-admission")?.label, "进服与排队");
  assert.equal(adminNavigationGroups(["support.manage"]).flatItems.some(i=>i.section==="game-admission"), false);
  const whitelist = flatItems.find((i) => i.section === "whitelist");
  const supply = flatItems.find((i) => i.section === "supply");
  const titles = flatItems.find((i) => i.section === "titles");

  assert.equal(matchAdminSearch(whitelist, "bmd"), true);
  assert.equal(matchAdminSearch(whitelist, "白名单"), true);
  assert.equal(matchAdminSearch(whitelist, "whitelist"), true);
  assert.equal(matchAdminSearch(supply, "卡池"), true);
  assert.equal(matchAdminSearch(supply, "gacha"), true);
  assert.equal(matchAdminSearch(titles, "tx"), true);
  assert.equal(matchAdminSearch(titles, "不存在的功能"), false);
});

test("findAdminNavItem resolves overview and grouped items accurately", () => {
  const overview = findAdminNavItem(OVERVIEW_NAV_ITEM.to, ["platform.admin"]);
  assert.equal(overview.item?.section, "overview");
  assert.equal(overview.group, null);

  const core = findAdminNavItem("/admin?section=core", ["platform.admin"]);
  assert.equal(core.item?.label, "Core 管理");
  assert.equal(core.group?.label, "系统与审计");
});
