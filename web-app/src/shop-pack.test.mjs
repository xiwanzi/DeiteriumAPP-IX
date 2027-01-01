import { test } from "node:test";
import assert from "node:assert/strict";
import { matchesTemplate, filterCatalog } from "./shop-pack.js";

const gun = { itemId: "tacz:modern_kinetic_gun", itemRef: "emxarms:emx_enforcer", name: "见行者" };
const other = { ...gun, itemRef: "emx_re:pmg90", name: "HAER-90" };
const part = { itemId: "tacz:attachment", itemRef: "addon:optic" };
const moduleItem = { itemId: "deuterium_pve:weapon_module_pierce" };
const plain = { itemId: "minecraft:stone" };
const catalog = [gun, other, part, moduleItem, plain];

test("keep distinct model keys and preserve captured items", () => {
  assert.ok(matchesTemplate(gun, { ...gun }));
  assert.ok(!matchesTemplate(gun, other));
  assert.ok(!matchesTemplate(gun, { ...gun, templateSnbt: "{...}" }));
  assert.ok(matchesTemplate(plain, { ...plain, itemRef: "" }));
});

test("stock and external models are searchable without mixing ordinary and warzone items", () => {
  assert.deepEqual(filterCatalog(catalog, "warzone", "", ""), [gun, other, part, moduleItem]);
  assert.deepEqual(filterCatalog(catalog, "credit", "", ""), [gun, other, part, plain]);
  assert.deepEqual(filterCatalog(catalog, "featured", "emxarms", "见行者"), [gun]);
  assert.deepEqual(filterCatalog(catalog, "quota", "emx_re", "PMG90"), [other]);
  assert.deepEqual(filterCatalog(catalog, "warzone", "", "addon:"), [part]);
});
