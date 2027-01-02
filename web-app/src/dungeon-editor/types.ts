export type JsonObject = Record<string, any>;

export interface DungeonSummary {
  sceneSha256?: string | null;
  id: string;
  displayName: string;
  provider: string;
  orchestrationMode: string;
  draftRevision: number;
  publishedRevision: number;
  sizeBytes: number;
  updatedAtEpochMillis: number;
  sourceNode: string | null;
}

export interface DungeonDraft extends DungeonSummary {
  content: TemplateContent;
}

export interface DungeonRevisionInfo {
  dungeonId: string;
  revision: number;
  createdAtEpochMillis: number;
  sha256: string;
  sizeBytes: number;
  publishedBy: string | null;
  note: string | null;
}

export interface DungeonRevision extends DungeonRevisionInfo {
  content: TemplateContent;
}

export interface SceneSection {
  x: number;
  y: number;
  z: number;
  sizeX: number;
  sizeY: number;
  sizeZ: number;
  palette: string[];
  states: number[];
}

export interface SceneData {
  version: number;
  sizeX: number;
  sizeY: number;
  sizeZ: number;
  origin: { x: number; y: number; z: number };
  sections: SceneSection[];
}

export interface DungeonScene {
  scene: SceneData;
  sha256: string;
  sizeBytes: number;
  updatedAtEpochMillis: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Region {
  id: string;
  displayName: string;
  type: 'POINT' | 'VOLUME' | 'PLANE';
  min: Vec3;
  max: Vec3;
  yaw?: number;
  unplaced?: boolean;
  [key: string]: any;
}

export interface EntityPreset {
  id: string;
  displayName: string;
  entityType: string;
  health?: number | null;
  attackDamageMultiplier?: number;
  armor?: number | null;
  movementSpeed?: number | null;
  allowBlockBreaking?: boolean;
  nbtPatch?: string;
  mmoCombat?: MmoEnemySpec | null;
  damagePolicy?: EntityDamagePolicy;
  dropPolicy?: { mode: 'VANILLA' | 'REPLACE' | 'APPEND'; entries: RewardEntry[] };
  [key: string]: any;
}

export interface WeaponDamageRule {
  mode: 'MULTIPLIER' | 'BASE_OVERRIDE';
  value: number;
}

export interface EntityDamagePolicy {
  intrinsicElement: string;
  elementMultipliers: Record<string, number>;
  gunCategoryRules: Record<string, WeaponDamageRule>;
  gunIdRules: Record<string, WeaponDamageRule>;
}

export interface RewardStack {
  itemId: string;
  stackData: string;
}

export interface RewardPrize extends RewardStack {
  count: number;
  weight: number;
}

export interface RewardEntry extends RewardStack {
  mode?: 'FIXED' | 'RANGE' | 'PROBABILITY' | 'POOL';
  minCount: number;
  maxCount: number;
  chance: number;
  pool?: { name: string; prizes: RewardPrize[] } | null;
}

export interface CompletionRewards {
  firstClearRewards?: RewardEntry[];
  followup?: { clearLimit: number; rewards: RewardEntry[] };
  /** Older game exports use this alias. */
  recurring?: { everySubsequentClears: number; rewards: RewardEntry[] };
  delivery?: { method: 'INVENTORY' | 'MAIL'; mailTitle?: string; mailSender?: string; mailBody?: string; expireSeconds?: number };
  experience?: { firstClear: number; repeatClear: number; settleOnFailure: boolean };
}

export interface Checkpoint {
  id: string;
  displayName: string;
  type: string;
  pointRef: string;
  stageRef?: string;
  [key: string]: any;
}

export interface TemplateContent {
  orchestrationMode?: string;
  regions: Record<string, Region>;
  entityPresets: Record<string, EntityPreset>;
  checkpoints: Record<string, Checkpoint>;
  visualAssets?: Record<string, any>;
  sceneDisplays?: Record<string, any>;
  stages?: unknown[];
  stageRoutes?: unknown;
  taskGraph?: import('./taskGraph').TaskGraph;
  presentation?: Record<string, any>;
  completionRewards?: CompletionRewards;
  endless?: EndlessDefinition;
  openZone?: import('./openZone').OpenZone;
  [key: string]: any;
}

export type Selection =
  | { kind: 'missionTask'; id:string }
  | { kind: 'template' }
  | { kind: 'none' }
  | { kind: 'folder'; key: string }
  | { kind: 'region'; id: string }
  | { kind: 'entityPreset'; id: string }
  | { kind: 'checkpoint'; id: string }
  | { kind: 'display'; id: string }
  | { kind: 'visual'; id: string }
  | { kind: 'endless'; section: 'general' | 'rule' | 'growth' | 'rewards' | 'exit'; id?: string };

export type GunDamageType = 'BALLISTIC' | 'EXPLOSIVE' | 'LASER' | 'STREAM' | 'MELEE' | 'DOT';

export interface MmoEnemySurface {
  armorLevel: number;
  transferRate: number;
  pierceCost?: number | null;
}

export interface MmoEnemyHitPart {
  surface: MmoEnemySurface;
  partHp: number;
  maxTransferDamage?: number | null;
  fatal?: boolean;
  weakPoint?: boolean;
  postBreakOverride?: MmoEnemySurface | null;
}

export interface MmoEnemySpec {
  schemaVersion: 1;
  revision: string;
  level: number;
  defenseScale: number;
  definition: {
    id: string; name: string; entityType: string; role: 'MELEE' | 'RANGED' | 'ELITE' | 'BOSS';
    health: number; shield: number; armor: number; defense: number; reduction: number;
    attackMultiplier: number; movementSpeed: number; followRange: number;
    weakPointMultiplier: number; controlResistance: number; attackIntervalTicks: number; attackRange: number;
    growth: { health: number; shield: number; armor: number; defense: number; attack: number };
    recovery: { delayTicks: number; brokenDelayTicks: number; intervalTicks: number; shieldFraction: number };
    parts?: Record<string, MmoEnemyHitPart>;
    baseDamageByType?: Record<string, number>;
  };
}

export interface EndlessCurve { mode: 'LINEAR' | 'COMPOUND'; base: number; step: number; every: number; cap: number }
export type EndlessMetric = 'level' | 'health' | 'shield' | 'armor' | 'defense' | 'damage' | 'count';
export interface EndlessSpawn { presetRef: string; regionRef: string; count: number }
export interface EndlessWave { id: string; delayTicks: number; spawns: EndlessSpawn[] }
export interface EndlessRound { id: string; delayTicks: number; waves: EndlessWave[] }
export interface EndlessRule {
  id: string; name: string; kind: 'COMBAT' | 'ELITE' | 'BOSS'; from: number; to: number; every: number;
  priority: number; rounds: EndlessRound[];
}
export interface EndlessRoom { id: string; name: string; from: number; to: number; arenaRef: string; pointRef: string }
export interface EndlessMilestone {
  id: string; name: string; every: number; repeat: boolean; experience: number; rewards: RewardEntry[];
}
export interface EndlessDefinition {
  schemaVersion: 1; startLayer: number; prepareSeconds: number; autoAdvance: boolean;
  rooms: EndlessRoom[]; rules: EndlessRule[]; growth: Record<EndlessMetric, EndlessCurve>;
  milestones: EndlessMilestone[]; healBetweenLayers: number;
  exit: { allowRetreat: boolean; retreatEvery: number; death: 'FAIL' | 'SETTLE'; disconnect: 'SAVE' | 'END'; keepRewardsOnFailure: boolean };
}

export interface Problem {
  code?: string;
  tab?: string;
  field?: string;
  severity: 'ERROR' | 'WARNING';
  path: string;
  message: string;
}

export type EditorTab = 'scene' | 'routes' | 'events';

export interface DungeonBlockFaces {
  top: number;
  bottom: number;
  side: number;
  tint?: string | null;
}

export interface DungeonAssets {
  tileSize: number;
  columns: number;
  atlasWidth: number;
  atlasHeight: number;
  blocks: Record<string, DungeonBlockFaces>;
}
