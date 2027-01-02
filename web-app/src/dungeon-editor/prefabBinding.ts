import type { EntityPreset } from './types';

type Scalar = string | number | boolean;
type Field = { type: string; defaultValue: Scalar; min?: number; max?: number; mutable: boolean };
export interface ActorInfo { name: string; role: string; healthGrowth: number; shieldGrowth: number }
export interface PrefabCatalog {
  actors?: Record<string, ActorInfo>;
  schemaVersion: number;
  definitions: Record<string, { id: string; kind: string; entityType?: string; parameters: Record<string, Field> }>;
}
type Binding = { id: string; params: Record<string, Scalar> };

// The editor emits the JSON-compatible subset of SNBT. Leave arbitrary hand-written patches untouched.
export function readBinding(patch = ''): Binding | null {
  if (!patch.trim()) return { id: '', params: {} };
  try {
    const root = JSON.parse(patch);
    const binding = root.DeuteriumPrefab;
    if (!binding || Object.keys(root).length !== 1 || typeof binding.id !== 'string'
        || Object.keys(binding).some(k => !['id','params','snapshot'].includes(k))) return null;
    const values = binding.params ?? {};
    if (Array.isArray(values) || typeof values !== 'object'
        || Object.values(values).some(v => !['number','string','boolean'].includes(typeof v))) return null;
    return { id: binding.id, params: values };
  } catch { return null; }
}
export function encodeBinding(binding: Binding): string {
  return binding.id ? JSON.stringify({ DeuteriumPrefab: binding }) : '';
}

export function inheritedValue(preset: EntityPreset, key: string, fallback: Scalar, actor?: ActorInfo, rank?: number): Scalar {
  const spec = preset.mmoCombat;
  const def = spec?.definition;
  if (key === 'level' && spec) return spec.level;
  const level = rank ?? spec?.level ?? 1;
  const scale = (base: number, growth: number) => Math.min(100_000_000, base * (1 + growth * (level - 1)));
  if (key === 'health.max') {
    if (def) return scale(def.health, def.growth.health);
    return preset.health ?? scale(Number(fallback), actor?.healthGrowth ?? 0);
  }
  if (key === 'shield.max') return def ? scale(def.shield, def.growth.shield) : scale(Number(fallback), actor?.shieldGrowth ?? 0);
  if (key === 'movement.speed') return def?.movementSpeed || preset.movementSpeed || fallback;
  if (key.startsWith('parts.') && key.endsWith('.health')) return def?.parts?.[key.split('.')[1]]?.partHp || fallback;
  if (def?.recovery) {
    const r = def.recovery;
    if (key === 'shield.regenDelayTicks') return r.delayTicks;
    if (key === 'shield.brokenDelayTicks') return r.brokenDelayTicks;
    if (key === 'shield.regenIntervalTicks') return r.intervalTicks;
    if (key === 'shield.regenFraction') return r.shieldFraction;
  }
  return fallback;
}
