import type { EndlessCurve, EndlessDefinition, EndlessMetric, EndlessRule, Problem, TemplateContent } from './types';

export const ENDLESS_METRICS: Record<EndlessMetric, string> = {
  level: '实体等级', health: '生命倍率', shield: '护盾倍率', armor: '装甲倍率', defense: '防御力倍率', damage: '攻击倍率', count: '数量倍率'
};
export const ENDLESS_KINDS = { COMBAT: '常规', ELITE: '精英', BOSS: '首领' };
export const MAX_LAYER = 1_000_000_000;

export function endlessDefaults(content: TemplateContent): EndlessDefinition {
  const unit = (): EndlessCurve => ({ mode: 'LINEAR', base: 1, step: 0, every: 1, cap: 1 });
  const arena = Object.values(content.regions).find(region => region.type !== 'POINT' && region.id !== 'template_bounds')?.id || 'template_bounds';
  const point = Object.values(content.regions).find(region => region.type === 'POINT')?.id || '';
  return { schemaVersion: 1, startLayer: 1, prepareSeconds: 10, autoAdvance: true,
    rooms: [{ id: 'arena', name: '竞技场', from: 1, to: 0, arenaRef: arena, pointRef: point }],
    rules: [{ id: 'normal', name: '常规层', kind: 'COMBAT', from: 1, to: 0, every: 1, priority: 0,
      rounds: [{ id: 'round_1', delayTicks: 0, waves: [{ id: 'wave_1', delayTicks: 0, spawns: [] }] }] }],
    growth: { level: { mode: 'LINEAR', base: 1, step: 1, every: 1, cap: 1000 }, health: unit(), shield: unit(),
      armor: unit(), defense: unit(), damage: unit(), count: unit() }, milestones: [], healBetweenLayers: 0,
    exit: { allowRetreat: true, retreatEvery: 1, death: 'FAIL', disconnect: 'SAVE', keepRewardsOnFailure: false } };
}

export function curveAt(curve: EndlessCurve, layer: number, startLayer: number): number {
  const steps = Math.floor(Math.max(0, layer - startLayer) / Math.max(1, curve.every));
  return Math.min(curve.cap, curve.mode === 'COMPOUND' ? curve.base * Math.pow(1 + curve.step, steps) : curve.base + steps * curve.step);
}

export function endlessLayer(definition: EndlessDefinition, layer: number) {
  const matches = definition.rules.filter(rule => layer >= rule.from && (!rule.to || layer <= rule.to)
    && (layer - rule.from) % rule.every === 0).sort((a, b) => b.priority - a.priority);
  const rule = matches[0];
  const room = definition.rooms.find(room => layer >= room.from && (!room.to || layer <= room.to));
  const growth = Object.fromEntries(Object.entries(definition.growth).map(([key, curve]) => [key, curveAt(curve, layer, definition.startLayer)])) as Record<EndlessMetric, number>;
  growth.level = Math.floor(growth.level);
  const waves = rule?.rounds.flatMap(round => round.waves) || [];
  const count = waves.flatMap(wave => wave.spawns).reduce((sum, spawn) => sum + Math.min(64, Math.max(1, Math.ceil(spawn.count * growth.count))), 0);
  return { layer, rule, room, growth, count, waveCount: waves.length,
    conflict: matches.length > 1 && matches[0].priority === matches[1].priority,
    rewards: definition.milestones.filter(item => item.repeat ? layer % item.every === 0 : layer === item.every) };
}

export function clearEndlessReference(content: TemplateContent, kind: 'region' | 'entity', id: string): void {
  const definition = content.endless;
  if (!definition) return;
  if (kind === 'region') for (const room of definition.rooms) {
    if (room.arenaRef === id) room.arenaRef = '';
    if (room.pointRef === id) room.pointRef = '';
  }
  for (const rule of definition.rules) for (const round of rule.rounds) for (const wave of round.waves) {
    for (const spawn of wave.spawns) {
      if (kind === 'entity' && spawn.presetRef === id) spawn.presetRef = '';
      if (kind === 'region' && spawn.regionRef === id) spawn.regionRef = '';
    }
  }
}

export function validateEndless(content: TemplateContent): Problem[] {
  const result: Problem[] = [];
  const fail = (path: string, message: string) => result.push({ severity: 'ERROR', path: `Endless/${path}`, message });
  const d = content.endless;
  if (!d) return [{ severity: 'ERROR', path: 'Endless', message: '尚未配置无尽挑战' }];
  const integer = (value: number, min: number, max: number) => Number.isSafeInteger(value) && value >= min && value <= max;
  const number = (value: number, min: number, max: number) => Number.isFinite(value) && value >= min && value <= max;
  if (d.schemaVersion !== 1 || !integer(d.startLayer, 1, MAX_LAYER) || !integer(d.prepareSeconds, 0, 3600)) fail('general', '无尽版本、起始层或层间准备时间无效');
  if (!number(d.healBetweenLayers, 0, 1)) fail('general', '层间生命恢复比例须在0～100%内');
  if (!d.exit || !integer(d.exit.retreatEvery, 1, 10000) || !['FAIL', 'SETTLE'].includes(d.exit.death)
      || !['SAVE', 'END'].includes(d.exit.disconnect)) fail('exit', '结束与恢复规则无效');
  for (const key of Object.keys(ENDLESS_METRICS) as EndlessMetric[]) {
    const c = d.growth?.[key];
    if (!c || !['LINEAR', 'COMPOUND'].includes(c.mode) || !number(c.base, .01, 100_000_000)
        || !number(c.step, 0, 1_000_000) || !integer(c.every, 1, 10000) || !number(c.cap, c.base, 100_000_000)
        || key === 'level' && (c.base < 1 || c.cap > 1000) || key === 'count' && c.cap > 64) fail('growth', `${ENDLESS_METRICS[key]}成长参数无效`);
  }
  const duplicate = (values: { id: string }[], path: string) => {
    const seen = new Set<string>();
    for (const value of values) {
      if (!/^[a-z0-9][a-z0-9_]{0,63}$/.test(value.id) || seen.has(value.id)) fail(path, 'ID缺失、重复或无效');
      seen.add(value.id);
    }
  };
  const rooms = [...(d.rooms || [])].sort((a, b) => a.from - b.from);
  if (rooms.length > 128) fail('general', '房间层段最多128项');
  duplicate(rooms, 'general');
  let next = d.startLayer;
  for (const room of rooms) {
    if (!room.name.trim() || room.name.length > 80 || !integer(room.from, 1, MAX_LAYER) || !integer(room.to, 0, MAX_LAYER)
        || room.to !== 0 && room.to < room.from) fail('general', `房间层段「${room.name}」身份或范围无效`);
    if (room.from !== next) fail('general', '房间层段须从起始层连续覆盖，不能空缺或重叠');
    next = room.to === 0 ? MAX_LAYER + 1 : room.to + 1;
    const arena = content.regions[room.arenaRef], point = content.regions[room.pointRef];
    if (!arena || arena.unplaced || arena.type === 'POINT') fail('general', `「${room.name}」须选择已放置的竞技场区域`);
    if (!point || point.unplaced || point.type !== 'POINT') fail('general', `「${room.name}」须选择已放置的入口点`);
  }
  if (!rooms.length || rooms[rooms.length - 1].to !== 0) fail('general', '最后一个房间层段须持续生效（终止层填0）');
  const rules = d.rules || [];
  duplicate(rules, 'rule');
  if (rules.length > 128) fail('rule', '层规则最多128项');
  if (!rules.some(rule => rule.from <= d.startLayer && rule.to === 0 && rule.every === 1)) fail('rule', '需要一条从起始层持续生效的每层基础规则');
  for (const rule of rules) {
    const path = `rule/${rule.id}`;
    if (!rule.name.trim() || rule.name.length > 80 || !['COMBAT', 'ELITE', 'BOSS'].includes(rule.kind)
        || !integer(rule.from, 1, MAX_LAYER) || !integer(rule.to, 0, MAX_LAYER) || rule.to !== 0 && rule.to < rule.from
        || !integer(rule.every, 1, 10000) || !integer(rule.priority, -10000, 10000)) fail(path, `${rule.name}的生效范围或优先级无效`);
    if (!rule.rounds.length || rule.rounds.length > 32) fail(path, '每条层规则需要1～32轮战斗');
    duplicate(rule.rounds, path);
    let layerMaximum = 0;
    for (const round of rule.rounds) {
      if (!integer(round.delayTicks, 0, 72000) || !round.waves.length || round.waves.length > 32) fail(path, '轮次延迟无效或波次数不在1～32内');
      duplicate(round.waves, path);
      for (const wave of round.waves) {
        if (!integer(wave.delayTicks, 0, 72000) || !wave.spawns.length || wave.spawns.length > 64) fail(path, '波次延迟无效或刷怪条目数不在1～64内');
        let maximum = 0;
        for (const spawn of wave.spawns) {
          if (!content.entityPresets[spawn.presetRef]) fail(path, '刷怪实体预设缺失');
          if (spawn.regionRef && (!content.regions[spawn.regionRef] || content.regions[spawn.regionRef].unplaced)) fail(path, '刷怪区域不存在或未放置');
          if (!integer(spawn.count, 1, 64)) fail(path, '刷怪数量须为1～64');
          maximum += Math.min(64, Math.ceil(spawn.count * (d.growth?.count?.cap || 1)));
        }
        if (maximum > 256) fail(path, '数量成长到上限后每波不得超过256个实体');
        layerMaximum += maximum;
      }
    }
    if (layerMaximum > 4096) fail(path, '数量成长到上限后每层不得超过4096个实体');
  }
  for (let a = 0; a < rules.length; a++) for (let b = a + 1; b < rules.length; b++) {
    if (rules[a].priority === rules[b].priority && rulesIntersect(rules[a], rules[b], d.startLayer)) fail(`rule/${rules[b].id}`, `同优先级规则重叠：${rules[a].name} / ${rules[b].name}`);
  }
  duplicate(d.milestones || [], 'rewards');
  if (d.milestones.length > 128) fail('rewards', '阶段奖励最多128项');
  for (const item of d.milestones) {
    if (!item.name.trim() || item.name.length > 80 || !integer(item.every, 1, MAX_LAYER) || !integer(item.experience, 0, Number.MAX_SAFE_INTEGER)
        || item.rewards.length > 128) fail('rewards', '阶段奖励名称、周期、经验或物品数量无效');
  }
  return result;
}

function rulesIntersect(a: EndlessRule, b: EndlessRule, start: number): boolean {
  if (!Number.isInteger(a.every) || !Number.isInteger(b.every) || a.every < 1 || b.every < 1 || b.every > 10000) return false;
  const lower = Math.max(start, a.from, b.from), upper = Math.min(a.to || MAX_LAYER, b.to || MAX_LAYER);
  let first = a.from + Math.max(0, Math.ceil((lower - a.from) / a.every)) * a.every;
  for (let n = 0; n < b.every && first <= upper; n++, first += a.every) if ((first - b.from) % b.every === 0) return true;
  return false;
}
