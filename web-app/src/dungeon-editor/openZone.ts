import type { Problem, Region, RewardEntry, TemplateContent } from './types';

export interface SpawnGroup { entityRef: string; regionRef: string; count: number; routeRef?: string; sentry?: boolean }
export interface PatrolRoute {
  id: string; name: string; pointRefs: string[]; loop: boolean; waitSeconds: number;
}
export interface RoadPatrol { id: string; name: string; regionRef: string; members: SpawnGroup[] }
export function usesRoute(zone: OpenZone, id: string): number {
  return [...zone.outposts.flatMap(p => [...p.guards, ...p.reinforcements]),
    ...(zone.roadPatrols ?? []).flatMap(t => t.members)].filter(row => row.routeRef === id).length;
}

export function inPatrolArea(point?: Region, area?: Region) {
  return !!(point?.min && point.type === 'POINT' && !point.unplaced &&
    area?.min && area.max && area.type === 'VOLUME' && !area.unplaced)
    && (['x','y','z'] as const).every(k => point.min[k] >= area.min[k] && point.min[k] <= area.max[k]);
}

export function routesForArea(content: TemplateContent, areaId: string, current?: string) {
  const zone = content.openZone;
  const area = content.regions[areaId];
  return (zone?.patrolRoutes ?? []).filter(route => route.id === current || !area || area.unplaced ||
    route.pointRefs.every(id => inPatrolArea(content.regions[id], area)));
}

export function routePosition(content: TemplateContent, id: string) {
  const point = content.regions[id];
  if (!point || point.type !== 'POINT' || point.unplaced || !point.min) return '';
  return [point.min.x, point.min.y, point.min.z].join(', ');
}

export function reorderPoint(points: string[], index: number, step: number) {
  const copy = [...points], target = index + step;
  if (index < 0 || index >= points.length || target < 0 || target >= points.length) return copy;
  [copy[target], copy[index]] = [copy[index], copy[target]];
  return copy;
}
export interface Outpost {
  id: string; name: string; regionRef: string; objectiveRef: string;
  guards: SpawnGroup[]; reinforcements: SpawnGroup[];
  reinforcementChance: number; reinforcementDelaySeconds: number;
  securedRewards: RewardEntry[]; bonusRewards: RewardEntry[];
}
export type BoxKind = 'EXPLORE' | 'SUPPLY' | 'OUTPOST';
export interface BoxPool {
  id: string; kind: BoxKind; outpostId: string; pointRefs: string[]; drawCount: number; rewards: RewardEntry[];
}
export interface OpenZone {
  patrolRoutes?: PatrolRoute[]; roadPatrols?: RoadPatrol[]; denseSandstorm?: boolean;
  extractionRefs: string[]; extractionSeconds: number; outposts: Outpost[]; boxes: BoxPool[];
}

export const boxKinds: Record<BoxKind, string> = { OUTPOST: '据点箱', EXPLORE: '探索箱', SUPPLY: '补给箱' };

export function normalizeZone(content: TemplateContent) {
  const zone = content.openZone ??= { extractionRefs: [], extractionSeconds: 8, outposts: [], boxes: [] };
  zone.extractionRefs ??= [];
  zone.extractionSeconds ??= 8;
  zone.outposts ??= [];
  zone.boxes ??= [];
  for (const post of zone.outposts) {
    post.guards ??= [];
    post.reinforcements ??= [];
    post.bonusRewards ??= [];
    post.securedRewards ??= [];
    post.objectiveRef ??= '';
  }
  for (const route of zone.patrolRoutes ?? []) {
    route.pointRefs ??= [];
    route.loop ??= false;
    route.waitSeconds ??= 0;
  }
  for (const team of zone.roadPatrols ?? []) team.members ??= [];
  for (const box of zone.boxes) {
    box.pointRefs ??= [];
    box.rewards ??= [];
    box.outpostId ??= '';
  }
  content.runPolicy ??= { maxPlayers: 1, reviveLimit: 1 };
  content.timeLimitSeconds ??= 600;
  content.taskGraph ??= { tasks: [], edges: [], folders: [], positions: {} };
  content.taskGraph.start ??= { spawnPointRef: '' };
}

export function clearZoneReference(zone: OpenZone | undefined, kind: 'entity' | 'region', id: string) {
  if (!zone) return;
  for (const post of zone.outposts) {
    for (const group of [...post.guards, ...post.reinforcements]) {
      if (kind === 'region' && group.regionRef === id) group.regionRef = '';
      if (kind === 'entity' && group.entityRef === id) group.entityRef = '';
    }
    if (kind === 'region') {
      if (post.regionRef === id) post.regionRef = '';
      if (post.objectiveRef === id) post.objectiveRef = '';
    }
  }
  for (const team of zone.roadPatrols ?? []) {
    if (kind === 'region' && team.regionRef === id) team.regionRef = '';
    for (const group of team.members) {
      if (kind === 'region' && group.regionRef === id) group.regionRef = '';
      if (kind === 'entity' && group.entityRef === id) group.entityRef = '';
    }
  }
  if (kind === 'region') {
    for (const route of zone.patrolRoutes ?? []) route.pointRefs = route.pointRefs.filter(ref => ref !== id);
    zone.extractionRefs = zone.extractionRefs.filter(ref => ref !== id);
    for (const box of zone.boxes) box.pointRefs = box.pointRefs.filter(ref => ref !== id);
  }
}

const validID = /^[a-z0-9][a-z0-9_]{0,63}$/;
const within = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;

export function zoneProblems(content: TemplateContent): Problem[] {
  const problems: Problem[] = [];
  const fail = (path: string, message: string) =>
    problems.push({ severity: 'ERROR', code: 'OPEN_ZONE_INVALID', path: 'OpenZone' + path, message });
  const zone = content.openZone;
  if (!zone) { fail('', '缺少战区规则'); return problems; }
  const graph = content.taskGraph;
  if (graph?.tasks.length || graph?.edges.length || Object.keys(graph?.rules ?? {}).length ||
      content.stageRoutes || content.stages?.length) fail('', '战区不能混用任务或阶段流程');
  if (content.runPolicy?.maxPlayers !== 1 || !within(content.runPolicy?.reviveLimit, 0, 1))
    fail('', '战区只允许单人，最多自救一次');
  if (!within(zone.extractionSeconds, 1, 60) || zone.extractionSeconds >= content.timeLimitSeconds)
    fail('/extractionSeconds', '读条须为 1 到 60 秒且短于行动时限');
  if (!within(zone.extractionRefs.length, 1, 16)) fail('/extractionRefs', '请选择 1 到 16 个撤离区');
  if (!within(zone.outposts.length, 1, 32) || zone.boxes.length > 64)
    fail('', '战区需 1 到 32 个据点，箱池最多 64 个');
  const areas = new Set<string>(), positions = new Set<string>(), posts = new Set<string>();
  const assigned = new Set<string>(), boxes = new Set<string>();
  let enemies = 0, chests = 0;
  function region(id: string, type: Region['type'], path: string) {
    const r = content.regions[id];
    if (!r || r.unplaced || !r.min || !r.max || r.type !== type || id === 'template_bounds') {
      fail(path, type === 'POINT' ? '请选择已放置的定位点' : '请选择独立的体积区域');
      return;
    }
    if (type === 'VOLUME') {
      if (areas.has(id)) fail(path, '同一区域不能重复绑定据点或撤离区');
      areas.add(id);
    }
    return r;
  }
  for (const ref of zone.extractionRefs) region(ref, 'VOLUME', '/extractionRefs');
  const routes = new Map<string, PatrolRoute>(), teams = new Set<string>();
  if (zone.denseSandstorm != null && typeof zone.denseSandstorm !== 'boolean') fail('/denseSandstorm', '沙尘视距开关无效');
  if ((zone.patrolRoutes?.length ?? 0) > 128 || (zone.roadPatrols?.length ?? 0) > 32)
    fail('', '最多配置 128 条巡逻路线和 32 支道路巡逻队');
  const inside = inPatrolArea;
  for (const [i, r] of (zone.patrolRoutes ?? []).entries()) {
    const path = '/patrolRoutes/' + i;
    if (!validID.test(r.id) || routes.has(r.id) || !r.name?.trim() || r.name.length > 48)
      fail(path, '巡逻路线编号、名称无效或编号重复');
    routes.set(r.id, r);
    if (typeof r.loop !== 'boolean' || !within(r.waitSeconds, 0, 60) || !within(r.pointRefs.length, r.loop ? 3 : 2, 64))
      fail(path, '往返至少 2 点，环线至少 3 点，最多 64 点，每点停留 0 到 60 秒');
    const seen = new Set<string>();
    for (const ref of r.pointRefs) {
      const point = region(ref, 'POINT', path+'/pointRefs');
      const pos = routePosition(content, ref);
      if (point && (!pos || seen.has(pos))) fail(path, '路径点坐标无效或重复');
      seen.add(pos);
    }
  }
  function groupProblems(group: SpawnGroup[], sector: Region | undefined, base: string, road = false) {
    const seen = new Set<string>();
    group.forEach((spawn, i) => {
      const path = base + '/' + i;
      const preset = content.entityPresets[spawn.entityRef];
      if (!preset || !within(spawn.count, 1, 32)) fail(path, '请配置敌人预设和数量（1 到 32）');
      const start = region(spawn.regionRef, 'POINT', path);
      if (road && !spawn.routeRef) fail(path, '道路巡逻必须选择路径');
      if (spawn.routeRef || spawn.sentry) {
        const pos = routePosition(content, spawn.regionRef);
        if (!inside(start, sector) || seen.has(pos) || spawn.count !== 1)
          fail(path, '每个巡逻或固定哨位置仅限一台机器人，且必须位于所属防区内');
        seen.add(pos);
        if (!/^deuterium_mmo_vfx:(cha_|cyborg_)/.test(preset?.entityType ?? '')) fail(path, '请使用机械族实体');
        if (spawn.sentry && (spawn.routeRef || base.endsWith('/reinforcements'))) fail(path, '固定哨不能绑定路线或作为增援');
      }
      if (spawn.routeRef) {
        const route = routes.get(spawn.routeRef);
        if (!route) fail(path+'/routeRef', '找不到巡逻路线');
        else if (route.pointRefs.some(ref => !inside(content.regions[ref], sector)))
          fail(path+'/routeRef', '路线必须在本防区内');
      }
      enemies += spawn.count;
    });
  }
  for (const [i, team] of (zone.roadPatrols ?? []).entries()) {
    const path = '/roadPatrols/' + i;
    if (!validID.test(team.id) || teams.has(team.id) || !team.name?.trim() || team.name.length > 48 || !team.members.length)
      fail(path, '巡逻队编号、名称或成员无效');
    teams.add(team.id);
    groupProblems(team.members, region(team.regionRef,'VOLUME',path+'/regionRef'),path+'/members',true);
  }
  zone.outposts.forEach((post, i) => {
    const path = '/outposts/' + i;
    if (!validID.test(post.id) || teams.has(post.id) || posts.has(post.id) || !post.name?.trim() || post.name.length > 48)
      fail(path, '请检查据点编号、名称或重复项');
    posts.add(post.id);
    const area = region(post.regionRef, 'VOLUME', path + '/regionRef');
    if (!post.guards.length && !post.objectiveRef) fail(path, '请配置守军或占领点');
    if (post.objectiveRef) {
      const point = region(post.objectiveRef, 'POINT', path + '/objectiveRef');
      if (point && area && (['x','y','z'] as const).some(k => point.min[k] < area.min[k] || point.min[k] > area.max[k]))
        fail(path, '占领点必须在据点内');
    }
    if (!within(post.reinforcementChance, 0, 100) || !within(post.reinforcementDelaySeconds, 0, 300)
        || (post.reinforcementChance > 0 && !post.reinforcements.length)) fail(path, '请检查增援概率、预告时间和增援组');
    groupProblems(post.guards, area, path + '/guards');
    groupProblems(post.reinforcements, area, path + '/reinforcements');
  });
  zone.boxes.forEach((box, i) => {
    const path = '/boxes/' + i;
    if (!validID.test(box.id) || boxes.has(box.id) || !Object.hasOwn(boxKinds, box.kind)) fail(path, '箱池编号或类型无效');
    boxes.add(box.id);
    if (box.kind === 'OUTPOST') {
      if (!posts.has(box.outpostId) || assigned.has(box.outpostId) || box.drawCount !== 1)
        fail(path, '每个据点最多绑定一个箱池，抽取一处位置');
      assigned.add(box.outpostId);
    } else if (box.outpostId) fail(path, '自由箱不能绑定据点');
    if ((box.kind === 'SUPPLY') !== (box.rewards.length === 0)) fail(path, '补给箱只发临时补给，其他箱须配置奖励');
    if (box.pointRefs.length > 128 || !within(box.drawCount, 1, box.pointRefs.length)) fail(path, '抽取数或候选位置数无效');
    chests += box.drawCount;
    for (const ref of box.pointRefs) {
      const point = region(ref, 'POINT', path + '/pointRefs');
      if (!point) continue;
      const key = [point.min.x, point.min.y, point.min.z].join(',');
      if (positions.has(key)) fail(path, '不同箱子不能共用一个候选坐标');
      positions.add(key);
    }
  });
  zone.outposts.forEach((post, i) => {
    if (post.bonusRewards.length && (!assigned.has(post.id) || !post.reinforcementChance))
      fail('/outposts/' + i, '配置增援追加奖励时，需要启用增援并绑定据点箱');
  });
  if (chests > 128 || enemies > 512) fail('', '每局最多 128 个箱子和 512 名敌人');
  return problems;
}
