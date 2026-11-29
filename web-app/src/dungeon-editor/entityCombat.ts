import type { EntityPreset, MmoEnemySpec } from './types';

export function newEnemyCombat(preset: EntityPreset): MmoEnemySpec {
  return { schemaVersion: 1, revision: 'web-1', level: 1, defenseScale: 100,
    definition: { id: ('web_' + preset.id).slice(0, 48), name: (preset.playerDisplayName || preset.displayName).slice(0, 80),
      entityType: preset.entityType, role: 'MELEE', health: preset.health ?? 100, shield: 0, armor: 0, defense: 0,
      reduction: 0, attackMultiplier: 1, movementSpeed: preset.movementSpeed ?? 0, followRange: 0,
      weakPointMultiplier: 1, controlResistance: 0, attackIntervalTicks: 20, attackRange: 2,
      growth: { health: 0, shield: 0, armor: 0, defense: 0, attack: 0 },
      recovery: { delayTicks: 100, brokenDelayTicks: 160, intervalTicks: 20, shieldFraction: .05 } } };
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
  return problems;
}
