import type { Checkpoint, EntityPreset, Region, TemplateContent, Vec3 } from './types';
import { clearZoneReference, normalizeZone } from './openZone.ts';
import { clearEndlessReference } from './endless.ts';

export function clone<T>(value: T): T {
  return structuredClone(value);
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export const START = '$start';
export const END = '$end';
export const INITIAL_CHECKPOINT = 'initial_spawn';

export function regionOptions(content: TemplateContent, types?: string[]) {
  return Object.values(content.regions)
    .filter((region) => !types || types.includes(region.type))
    .map((region) => ({ value: region.id, label: `${region.displayName} (${region.type})` }));
}

export function entityOptions(content: TemplateContent) {
  return Object.values(content.entityPresets).map((preset) => ({
    value: preset.id,
    label: `${preset.displayName}${preset.entityType ? ` · ${preset.entityType}` : ''}`
  }));
}

export function pointOptions(content: TemplateContent) {
  return Object.values(content.regions).filter(region => region.type === 'POINT' && !region.unplaced)
    .map(region => ({ value: region.id, label: region.displayName }));
}

export function checkpointOptions(content: TemplateContent) {
  return Object.values(content.checkpoints).map((checkpoint) => ({
    value: checkpoint.id,
    label: checkpoint.displayName
  }));
}

export function displayName(content: TemplateContent, id: string): string {
  return content.regions[id]?.displayName || content.entityPresets[id]?.displayName
    || content.checkpoints[id]?.displayName || content.sceneDisplays?.[id]?.displayName || id || '未设置';
}

function vec(x: number, y: number, z: number): Vec3 {
  return { x: Math.round(x), y: Math.round(y), z: Math.round(z) };
}

export function newPointAt(content: TemplateContent, block: Vec3): Region {
  const id = uid('point');
  const region: Region = {
    id,
    displayName: `点 ${Object.values(content.regions).filter((value) => value.type === 'POINT').length + 1}`,
    type: 'POINT',
    min: vec(block.x, block.y, block.z),
    max: vec(block.x, block.y, block.z),
    yaw: 0,
    unplaced: false
  };
  content.regions[id] = region;
  return region;
}

export function newVolume(content: TemplateContent, first: Vec3, second: Vec3): Region {
  const id = uid('region');
  const region: Region = {
    id,
    displayName: `区域 ${Object.values(content.regions).filter((value) => value.type === 'VOLUME').length + 1}`,
    type: 'VOLUME',
    min: vec(Math.min(first.x, second.x), Math.min(first.y, second.y), Math.min(first.z, second.z)),
    max: vec(Math.max(first.x, second.x), Math.max(first.y, second.y), Math.max(first.z, second.z)),
    yaw: 0,
    unplaced: false
  };
  content.regions[id] = region;
  return region;
}

export function newCheckpoint(content: TemplateContent, pointRef = ''): Checkpoint {
  const id = uid('checkpoint');
  const checkpoint: Checkpoint = {
    id,
    displayName: `检查点 ${Object.keys(content.checkpoints).length + 1}`,
    type: 'CHECKPOINT',
    pointRef,
    stageRef: ''
  };
  content.checkpoints[id] = checkpoint;
  return checkpoint;
}

export function newEntityPreset(content: TemplateContent): EntityPreset {
  const id = uid('entity');
  const preset: EntityPreset = {
    id,
    displayName: `实体 ${Object.keys(content.entityPresets).length + 1}`,
    entityType: 'minecraft:zombie',
    health: null,
    attackDamageMultiplier: 1,
    allowBlockBreaking: false,
    nbtPatch: '',
    damagePolicy: { elementMultipliers: {}, gunCategoryRules: {}, gunIdRules: {}, intrinsicElement: '' },
    dropPolicy: { mode: 'VANILLA', entries: [] }
  };
  content.entityPresets[id] = preset;
  return preset;
}

export function removeRegion(content: TemplateContent, regionId: string) {
  if (regionId === 'template_bounds') return;
  clearEndlessReference(content, 'region', regionId);
  clearZoneReference(content.openZone, 'region', regionId);
  for(const task of content.taskGraph?.tasks ?? []) {
    if(task.region===regionId)task.region='';
    if(task.target===regionId)task.target='';
  }
  for(const r of Object.values(content.taskGraph?.rules??{})) {
    if(r.trigger?.regionRef===regionId)r.trigger.regionRef='';
    if(r.completion?.regionRef===regionId)r.completion.regionRef='';
    for(const a of [...r.onStart??[],...r.onComplete??[]])if(a.regionRef===regionId)a.regionRef='';
  }
  for(const e of content.taskGraph?.edges??[])if(e.route?.condition==='PLAYER_IN_REGION'&&e.route.reference===regionId)e.route.reference='';
  delete content.regions[regionId];
  if (content.taskGraph?.start?.spawnPointRef === regionId) content.taskGraph.start.spawnPointRef = '';
  if (content.playerSpawnRef === regionId) content.playerSpawnRef = '';
  for (const checkpoint of Object.values(content.checkpoints)) {
    if (checkpoint.pointRef === regionId) checkpoint.pointRef = '';
  }
}

export function removeEntityPreset(content: TemplateContent, entityId: string) {
  clearEndlessReference(content, 'entity', entityId);
  clearZoneReference(content.openZone, 'entity', entityId);
  for(const task of content.taskGraph?.tasks ?? []) if(task.entity===entityId)task.entity='';
  for(const r of Object.values(content.taskGraph?.rules??{})){
    if(r.trigger?.entityRef===entityId)r.trigger.entityRef='';
    for(const a of [...r.onStart??[],...r.onComplete??[]])if(a.entityRef===entityId)a.entityRef='';
  }
  delete content.entityPresets[entityId];
}

export function removeTemplateCheckpoint(content: TemplateContent, checkpointId: string) {
  if (checkpointId !== INITIAL_CHECKPOINT) delete content.checkpoints[checkpointId];
}

export function bindTemplateCheckpoint(content: TemplateContent, checkpointId: string, pointRef: string) {
  if (checkpointId === INITIAL_CHECKPOINT && ['STAGE_ROUTES', 'OPEN_ZONE', 'WAVE_ARENA'].includes(content.orchestrationMode ?? 'STAGE_ROUTES') && content.taskGraph) {
    content.taskGraph.start = { spawnPointRef: pointRef };
    return;
  }
  content.checkpoints[checkpointId].pointRef = pointRef;
  if (checkpointId === INITIAL_CHECKPOINT) content.playerSpawnRef = pointRef;
}

export function normalizeContent(value: TemplateContent): TemplateContent {
  const content = clone(value);
  content.regions ??= {};
  content.entityPresets ??= {};
  content.checkpoints ??= {};
  content.visualAssets ??= {};
  content.sceneDisplays ??= {};
  if (content.orchestrationMode === 'OPEN_ZONE') {
    normalizeZone(content);
    return content;
  }
  if (['STAGE_ROUTES', 'WAVE_ARENA'].includes(content.orchestrationMode ?? 'STAGE_ROUTES')) {
    if(!content.taskGraph && (content.stages?.length || content.stageRoutes)) throw Error('服务器未返回迁移后的任务图，请更新中间件');
    content.taskGraph??={tasks:[],edges:[],folders:[],positions:{}};
    // Historical revisions may still use DIALOGUE for books, consoles and other scene objects.
    for (const task of content.taskGraph.tasks) {
      if (task.kind==='DIALOGUE' && task.guide!=='NPC') task.kind='INTERACT';
    }
    const spawn = content.playerSpawnRef || content.checkpoints[INITIAL_CHECKPOINT]?.pointRef || '';
    if (content.taskGraph.start?.spawnPointRef === undefined && spawn) {
      content.taskGraph.start = { spawnPointRef: spawn };
    }
    delete content.playerSpawnRef;
    content.checkpoints = {};
    if (content.sceneOrganization?.entries) {
      content.sceneOrganization.entries = content.sceneOrganization.entries.filter((entry: { category: string }) => entry.category !== 'checkpoint');
    }
    delete content.stages;
    delete content.stageRoutes;
    return content;
  }
  const legacySpawn = content.playerSpawnRef || '';
  content.checkpoints[INITIAL_CHECKPOINT] ??= {
    id: INITIAL_CHECKPOINT, displayName: '初始出生点', type: 'INITIAL', pointRef: legacySpawn, stageRef: ''
  };
  const initial = content.checkpoints[INITIAL_CHECKPOINT];
  if (!initial.pointRef && legacySpawn) initial.pointRef = legacySpawn;
  return content;
}
