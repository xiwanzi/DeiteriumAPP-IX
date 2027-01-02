import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPartsFromAnatomy,
  defaultPierceCostHint,
  enemyCombatErrors,
  newEnemyCombat
} from "./dungeon-editor/entityCombat.ts";

test("buildPartsFromAnatomy converts VFX anatomy parts into valid D9 enemy parts", () => {
  const parts = buildPartsFromAnatomy([
    {
      id: "head",
      name: "头部",
      surface: "weakspot",
      detachable: true,
      meltdownOnBreak: false,
      vital: true,
      defaultArmorLevel: 4,
      defaultTransferRate: 1.5,
      defaultPartHp: 160,
      defaultFatal: true,
      defaultWeakPoint: true
    },
    {
      id: "backpack",
      name: "散热背包",
      surface: "weakspot",
      detachable: false,
      meltdownOnBreak: true,
      vital: false,
      defaultArmorLevel: 2,
      defaultTransferRate: 1.5,
      defaultPartHp: 240,
      defaultFatal: true,
      defaultWeakPoint: true
    }
  ]);

  assert.equal(parts.head.surface.armorLevel, 4);
  assert.equal(parts.head.partHp, 160);
  assert.equal(parts.head.fatal, true);
  assert.equal(parts.backpack.surface.armorLevel, 2);
  assert.equal(defaultPierceCostHint(4), "默认 6.0");
  assert.equal(defaultPierceCostHint(7), "默认阻停");
});

test("enemyCombatErrors validates D9 parts, postBreakOverride, and baseDamageByType", () => {
  const preset = {
    id: "hulk",
    displayName: "浩克重甲",
    entityType: "deuterium_mmo_vfx:automaton_hulk"
  };
  const spec = newEnemyCombat(preset);
  spec.definition.parts = {
    head: { surface: { armorLevel: 4, transferRate: 1.5 }, partHp: 160, fatal: true, weakPoint: true },
    left_shoulder_armor: {
      surface: { armorLevel: 5, transferRate: 0.15, pierceCost: 12 },
      partHp: 260,
      maxTransferDamage: 80,
      postBreakOverride: { armorLevel: 2, transferRate: 1 }
    }
  };
  spec.definition.baseDamageByType = {
    "minecraft:mob_attack": 14,
    "minecraft:in_fire": 6
  };
  preset.mmoCombat = spec;
  assert.deepEqual(enemyCombatErrors(preset), []);

  // Invalid armor level & invalid part ID & negative baseDamageByType
  const bad = structuredClone(preset);
  bad.mmoCombat.definition.parts["Bad Part"] = {
    surface: { armorLevel: 12, transferRate: -1 },
    partHp: -5
  };
  bad.mmoCombat.definition.baseDamageByType["minecraft:mob_attack"] = -2;
  const errors = enemyCombatErrors(bad);
  assert.ok(errors.some(e => e.includes("格式无效")));
  assert.ok(errors.some(e => e.includes("护甲等级")));
  assert.ok(errors.some(e => e.includes("传导率")));
  assert.ok(errors.some(e => e.includes("耐久")));
  assert.ok(errors.some(e => e.includes("原生出伤")));
});
