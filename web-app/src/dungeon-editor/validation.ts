import type { Problem, Region, TemplateContent, Vec3 } from './types';
import { snbtProblem } from './snbt.ts';
import { taskProblems } from './taskGraph.ts';
import { validateRewards } from './rewards.ts';
import { zoneProblems } from './openZone.ts';
import { validateEndless } from './endless.ts';
import { enemyCombatErrors } from './entityCombat.ts';
import { validateSceneEntries } from './sceneOrganization.ts';

export function validateContent(content: TemplateContent): Problem[] {
  const problems: Problem[] = [];
  const error = (path: string, message: string) => problems.push({ severity: 'ERROR', path, message });

  if (content.orchestrationMode && !['STAGE_ROUTES', 'ENDLESS', 'OPEN_ZONE', 'WAVE_ARENA'].includes(content.orchestrationMode)) {
    return [{ severity: 'WARNING', path: 'Template', message: '当前模式保留只读，本轮暂缓专用编排迁移' }];
  }
  validateScene(content, error);
  try { validateSceneEntries(content.sceneOrganization?.entries || []); }
  catch (reason) { error('Template/sceneOrganization', reason instanceof Error ? reason.message : String(reason)); }
  validateRewards(content, error);
  if (content.orchestrationMode === 'ENDLESS') return [...problems, ...validateEndless(content)];
  validateCheckpoints(content,problems);
  if(!content.taskGraph) { error('Tasks','缺少任务图'); return problems; }
  const spawn = content.taskGraph.start?.spawnPointRef?.trim() ?? '';
  if (!spawn || !placedPoint(content.regions[spawn])) {
    problems.push({severity:'ERROR', code:'START_POINT_INVALID', path:'Tasks/$start/spawnPointRef',
      message:'进入副本节点必须绑定已放置的定位点'});
  }
  if (content.orchestrationMode === 'OPEN_ZONE') return [...problems, ...zoneProblems(content)];
  if (content.orchestrationMode === 'WAVE_ARENA') validateWaves(content, error);
  return [...problems,...taskProblems(content)];
}

function validateWaves(content: TemplateContent, error: (path: string, message: string) => void) {
  const graph = content.taskGraph!;
  if (content.openZone || content.runPolicy?.maxPlayers !== 1 || content.stages?.length || content.stageRoutes)
    error('Template', '波次挑战仅支持单人，不能混入战区或旧版阶段规则');
  const next = new Map<string,string>();
  const pending = new Set(graph.tasks.map(t => t.id));
  for (const edge of graph.edges) {
    if (edge.optional || edge.route || next.has(edge.from)) error('Tasks', '每波只允许一条必经连线');
    next.set(edge.from,edge.to);
  }
  let node = '$start';
  while (next.has(node)) {
    const to = next.get(node)!;
    next.delete(node);
    if (to !== '$end' && !pending.delete(to)) break;
    node = to;
  }
  if (!graph.tasks.length || pending.size || next.size || node !== '$end' || Object.keys(graph.rules ?? {}).length !== graph.tasks.length)
    error('Tasks', '起点、各波及终点必须依次连通');
  for (const task of graph.tasks) {
    const rule = graph.rules?.[task.id];
    if (task.kind !== 'KILL' || task.optional || task.expireOn || rule?.trigger?.type !== 'IMMEDIATE'
        || rule.completion?.type !== 'ALL_EVENT_SPAWNED_ENTITIES_DEAD' || rule.onComplete?.length
        || rule.carry || rule.release?.length || rule.visible === false || !rule.onStart?.length) {
      error('Tasks/'+task.id, '每波须立即出敌并在全部击败后结束');
      continue;
    }
    const positions = new Set<string>();
    for (const action of rule.onStart) {
      const region = content.regions[action.regionRef];
      const pos = region?.min;
      const key = [pos?.x,pos?.y,pos?.z].join(',');
      if (action.type !== 'SPAWN_ENTITY' || action.count !== 1 || !placedPoint(region) || !pos
          || !content.entityPresets[action.entityRef] || positions.has(key))
        error('Tasks/'+task.id, '每名敌人需要独立的有效出生点和岗位');
      positions.add(key);
    }
  }
}

function placedPoint(region: Region | undefined) {
  return region?.type === 'POINT' && !region.unplaced;
}

function validateCheckpoints(content: TemplateContent, problems: Problem[]) {
  const error = (path: string, message: string) => problems.push({ severity: 'ERROR', path, message });
  for (const checkpoint of Object.values(content.checkpoints)) {
    if (checkpoint.pointRef && !placedPoint(content.regions[checkpoint.pointRef])) {
      error(`Checkpoints/${checkpoint.id}`, '检查点必须绑定已放置的点区域');
    }
  }
}

const axes = ['x', 'y', 'z'] as const;

function validateScene(content: TemplateContent, error: (path: string, message: string) => void) {
  const bounds = content.regions.template_bounds;
  if (bounds?.type !== 'VOLUME' || bounds.unplaced) {
    error('Regions/template_bounds', '模板边界必须是已放置的体积区域');
  }
  const inside = (point: Vec3, continuous = false) => !bounds?.min || !bounds.max
    || axes.every(axis => point[axis] >= bounds.min[axis]
      && (continuous ? point[axis] < bounds.max[axis] + 1 : point[axis] <= bounds.max[axis]));
  for (const [id, region] of Object.entries(content.regions)) {
    const path = `Regions/${id}`;
    if (region.unplaced) error(path, '区域尚未放置');
    if (!region.min || !region.max || axes.some(axis => !Number.isInteger(region.min[axis])
      || !Number.isInteger(region.max[axis]) || region.min[axis] > region.max[axis])) {
      error(path, '区域坐标须为整数，且最小坐标不得大于最大坐标');
      continue;
    }
    const flat = axes.filter(axis => region.min[axis] === region.max[axis]).length;
    if (region.type === 'POINT' && flat !== 3) error(path, '点的最小和最大坐标必须相同');
    if (region.type === 'PLANE' && flat !== 1) error(path, '平面必须且只能有一个零厚度轴');
    if (!inside(region.min) || !inside(region.max)) error(path, '区域超出模板边界');
  }
  for (const [id, display] of Object.entries(content.sceneDisplays || {})) {
    const path = `SceneDisplays/${id}`;
    if (!display.visualRef || !content.visualAssets?.[display.visualRef]) error(path, '请选择存在的视觉资源');
    if (!display.placed) error(path, '展示对象尚未放置');
    if (![display.x, display.y, display.z, display.yaw, display.pitch].every(Number.isFinite)
      || !inside(display, true)) error(path, '展示对象的坐标或角度无效，或中心超出边界');
    if (![display.width, display.height].every(value => Number.isFinite(value) && value >= 0.05 && value <= 64)) {
      error(path, '展示对象宽高须在 0.05 至 64 格之间');
    }
  }
  for (const [id, preset] of Object.entries(content.entityPresets)) {
    const nbt = snbtProblem(preset.nbtPatch || '');
    if (nbt) error(`EntityPresets/${id}/nbtPatch`, nbt);
    const path = `EntityPresets/${id}`;
    enemyCombatErrors(preset).forEach(message => error(path, message));
    if (!preset.entityType?.trim()) error(path, '实体类型不能为空');
    if ([preset.health, preset.movementSpeed].some(value => value != null && (!Number.isFinite(value) || value <= 0))) {
      error(path, '自定义生命和移动速度必须为正数');
    }
    if ([preset.armor, preset.attackDamageMultiplier].some(value => value != null && (!Number.isFinite(value) || value < 0))) {
      error(path, '护甲与攻击倍率不得为负数');
    }
    if ([preset.playerExperience, preset.weaponExperience].some(value => value != null && (!Number.isSafeInteger(value) || value < 0))) {
      error(path, '经验必须为非负整数');
    }
  }
  if (content.presentation?.coverVisualRef && !content.visualAssets?.[content.presentation.coverVisualRef]) {
    error('Template', '封面视觉资源不存在');
  }
  const ap = content.presentation?.recommendedArmorPenetration;
  if (ap != null && (!Number.isInteger(ap) || ap < 0 || ap > 10)) {
    error('Template', '推荐穿甲等级必须是 0 到 10 的整数');
  }
  const damageTypes = content.presentation?.recommendedDamageTypes;
  if (Array.isArray(damageTypes)) {
    const allowed = new Set(['BALLISTIC', 'EXPLOSIVE', 'LASER', 'STREAM', 'MELEE', 'DOT']);
    for (const dt of damageTypes) {
      if (typeof dt !== 'string' || !allowed.has(dt.toUpperCase())) {
        error('Template', `未知的推荐伤害类型：${String(dt)}`);
      }
    }
  }
  for (const time of [content.timeLimitSeconds, content.cleanupSeconds]) {
    if (time != null && time !== 0 && (!Number.isInteger(time) || time < 1 || time > 86400)) {
      error('Template', '挑战与清理时限必须在 1 到 86400 秒之间');
    }
  }
  if (content.runPolicy && (content.runPolicy.maxPlayers !== 1 || !Number.isInteger(content.runPolicy.reviveLimit)
    || content.runPolicy.reviveLimit < 0 || content.runPolicy.reviveLimit > 99)) {
    error('Template', '当前仅支持单人，复活次数必须在 0 到 99 之间');
  }
}
