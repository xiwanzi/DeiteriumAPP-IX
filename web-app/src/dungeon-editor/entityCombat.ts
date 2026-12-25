import type { EntityAnatomyPart } from './api';
import type { EntityPreset, GunDamageType, MmoEnemyHitPart, MmoEnemySpec, MmoEnemySurface } from './types';

export const ARMOR_LEVEL_OPTIONS: readonly [string, string][] = [
  ['-1', '-1 · 无效区域'],
  ['0', '0 · 无甲'],
  ['1', '1 · 无甲 I'],
  ['2', '2 · 轻甲'],
  ['3', '3 · 中甲'],
  ['4', '4 · 重甲'],
  ['5', '5 · 坦克 I'],
  ['6', '6 · 坦克 II'],
  ['7', '7 · 坦克 III'],
  ['8', '8 · 坦克 IV'],
  ['9', '9 · 坦克 V'],
  ['10', '10 · 坦克 VI'],
  ['11', '11 · 无敌 / 不可穿透']
];

export const RECOMMENDED_AP_OPTIONS: readonly [string, string][] = [
  ['0', '不限制 (AP 0)'],
  ['1', 'AP 1 · 无甲 I'],
  ['2', 'AP 2 · 轻甲'],
  ['3', 'AP 3 · 中甲'],
  ['4', 'AP 4 · 重甲'],
  ['5', 'AP 5 · 反坦克 I'],
  ['6', 'AP 6 · 反坦克 II'],
  ['7', 'AP 7 · 反坦克 III'],
  ['8', 'AP 8 · 反坦克 IV'],
  ['9', 'AP 9 · 反坦克 V'],
  ['10', 'AP 10 · 终极反装甲']
];

export const DAMAGE_TYPE_OPTIONS: readonly [GunDamageType, string][] = [
  ['BALLISTIC', '射弹'],
  ['EXPLOSIVE', '爆炸'],
  ['LASER', '激光'],
  ['STREAM', '喷射 / 火焰'],
  ['MELEE', '近战'],
  ['DOT', '持续异常']
];

export const PART_DISPLAY_NAMES: Record<string, string> = {
  head: '头部',
  chest: '躯干 / 胸甲',
  body: '躯干',
  abdomen: '腹部',
  left_arm: '左臂',
  right_arm: '右臂',
  left_leg: '左腿',
  right_leg: '右腿',
  backpack: '散热背包',
  left_shoulder_armor: '左肩甲',
  right_shoulder_armor: '右肩甲'
};

export const COMMON_NATIVE_DAMAGE_TYPES: readonly [string, string][] = [
  ['minecraft:mob_attack', '近战攻击'],
  ['minecraft:mob_projectile', '远程投射物'],
  ['tacz:bullet', '枪械子弹'],
  ['minecraft:in_fire', '火焰灼烧'],
  ['minecraft:explosion', '爆炸伤害']
];

export function defaultPierceCostHint(armorLevel: number): string {
  switch (armorLevel) {
    case 0: return '默认 1.0';
    case 1: return '默认 1.5';
    case 2: return '默认 2.5';
    case 3: return '默认 4.0';
    case 4: return '默认 6.0';
    case 5: return '默认 12.0';
    case 6: return '默认 15.0';
    default: return armorLevel >= 7 ? '默认阻停' : '默认 0';
  }
}

export function buildPartsFromAnatomy(anatomyParts: EntityAnatomyPart[]): Record<string, MmoEnemyHitPart> {
  const out: Record<string, MmoEnemyHitPart> = {};
  for (const part of anatomyParts) {
    out[part.id] = {
      surface: {
        armorLevel: part.defaultArmorLevel,
        transferRate: part.defaultTransferRate
      },
      partHp: part.defaultPartHp,
      fatal: part.defaultFatal,
      weakPoint: part.defaultWeakPoint
    };
  }
  return out;
}

export function newEnemyCombat(preset: EntityPreset): MmoEnemySpec {
  return { schemaVersion: 1, revision: 'd9-2', level: 1, defenseScale: 100,
    definition: { id: ('web_' + preset.id).slice(0, 48), name: (preset.playerDisplayName || preset.displayName).slice(0, 80),
      entityType: preset.entityType, role: 'MELEE', health: preset.health ?? 100, shield: 0, armor: 0, defense: 0,
      reduction: 0, attackMultiplier: 1, movementSpeed: preset.movementSpeed ?? 0, followRange: 0,
      weakPointMultiplier: 1, controlResistance: 0, attackIntervalTicks: 20, attackRange: 2,
      growth: { health: 0, shield: 0, armor: 0, defense: 0, attack: 0 },
      recovery: { delayTicks: 100, brokenDelayTicks: 160, intervalTicks: 20, shieldFraction: .05 } } };
}

function surfaceValid(surface: MmoEnemySurface | null | undefined, label: string, problems: string[]) {
  if (!surface) {
    problems.push(`${label} 缺少护甲表面配置`);
    return;
  }
  if (!Number.isInteger(surface.armorLevel) || surface.armorLevel < -1 || surface.armorLevel > 11) {
    problems.push(`${label} 护甲等级须在 -1 ～ 11 之间`);
  }
  if (!Number.isFinite(surface.transferRate) || surface.transferRate < 0) {
    problems.push(`${label} 传导率须为非负数`);
  }
  if (surface.pierceCost != null && (!Number.isFinite(surface.pierceCost) || surface.pierceCost < 0)) {
    problems.push(`${label} 穿透力消耗须为非负数`);
  }
}

export function enemyCombatErrors(preset: EntityPreset): string[] {
  const s = preset.mmoCombat;
  if (!s) return [];
  const d = s.definition, problems: string[] = [];
  const valid = (value: number, min: number, max: number) => Number.isFinite(value) && value >= min && value <= max;
  if (s.schemaVersion !== 1 || !s.revision?.trim() || s.revision.length > 64 || !Number.isInteger(s.level)
      || !valid(s.level, 1, 1000) || !valid(s.defenseScale, Number.MIN_VALUE, Number.MAX_SAFE_INTEGER)) problems.push('MMO版本、等级或防御尺度无效');
  if (!d || !/^[a-z][a-z0-9_]{0,47}$/.test(d.id) || !d.name?.trim() || d.name.length > 80
      || d.entityType !== preset.entityType || !['MELEE', 'RANGED', 'ELITE', 'BOSS'].includes(d.role)) return [...problems, 'MMO实体身份与原生类型不一致'];
  const limits: Record<string, [number, number]> = { health: [Number.MIN_VALUE, 100_000_000], shield: [0, 100_000_000], armor: [0, 100_000_000],
    defense: [0, 1_000_000], reduction: [0, 1], attackMultiplier: [0, 1000], movementSpeed: [0, 2], followRange: [0, 128],
    weakPointMultiplier: [Number.MIN_VALUE, 10], controlResistance: [0, 1], attackIntervalTicks: [1, 1200], attackRange: [Number.MIN_VALUE, 128] };
  for (const [key, [min, max]] of Object.entries(limits)) if (!valid((d as any)[key], min, max)) problems.push(`MMO属性 ${key} 超出范围`);
  if (!Number.isInteger(d.attackIntervalTicks)) problems.push('攻击间隔须为整数tick');
  for (const key of ['health', 'shield', 'armor', 'defense', 'attack'] as const) if (!valid(d.growth?.[key], 0, 1)) problems.push('每级成长率须在0～100%内');
  const r = d.recovery;
  if (!r || !Number.isInteger(r.delayTicks) || !valid(r.delayTicks, 0, 72000) || !Number.isInteger(r.brokenDelayTicks)
      || !valid(r.brokenDelayTicks, r.delayTicks, 72000) || !Number.isInteger(r.intervalTicks) || !valid(r.intervalTicks, 1, 72000)
      || !valid(r.shieldFraction, 0, 1)) problems.push('回盾时序或比例无效，破盾等待不得短于普通等待');
  if (d.parts) {
    const entries = Object.entries(d.parts);
    if (entries.length > 32) problems.push('单个敌人最多配置 32 个部位');
    for (const [partId, part] of entries) {
      if (!/^[a-z][a-z0-9_]{0,47}$/.test(partId)) problems.push(`部位 ID "${partId}" 格式无效`);
      surfaceValid(part?.surface, `部位 ${partId}`, problems);
      if (!Number.isFinite(part?.partHp) || part.partHp < 0) problems.push(`部位 ${partId} 耐久须为非负数`);
      if (part?.maxTransferDamage != null && (!Number.isFinite(part.maxTransferDamage) || part.maxTransferDamage < 0)) {
        problems.push(`部位 ${partId} 单次传导上限须为非负数`);
      }
      if (part?.postBreakOverride) {
        surfaceValid(part.postBreakOverride, `部位 ${partId} 破损覆写`, problems);
      }
    }
  }
  if (d.baseDamageByType) {
    const entries = Object.entries(d.baseDamageByType);
    if (entries.length > 64) problems.push('原生出伤覆写最多配置 64 项');
    for (const [key, value] of entries) {
      if (!key.trim()) problems.push('原生出伤类型键不能为空');
      if (!Number.isFinite(value) || value < 0) problems.push(`原生出伤 "${key}" 基础值须为非负数`);
    }
  }
  return problems;
}
