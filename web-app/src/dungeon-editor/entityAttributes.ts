import type { EntityBaseAttributes } from './api';
import type { EntityPreset } from './types';

export type EntityAttributeOverrides = Pick<EntityPreset, 'health' | 'attackDamageMultiplier' | 'armor' | 'movementSpeed'>;

function applied(base: number | null | undefined, override: number | null | undefined, min: number, max: number) {
  // A missing attribute on a known entity cannot be set by EntityPresetSpawner.
  if (base === null) return null;
  if (override == null || !Number.isFinite(override)) return base ?? null;
  if (override < 0) return null;
  return Math.max(min, Math.min(max, override));
}

export function entityAttributePreview(base: EntityBaseAttributes | null | undefined, preset: EntityAttributeOverrides) {
  const multiplier = preset.attackDamageMultiplier ?? 1;
  const damage = base?.attack == null ? null : base.attack * multiplier;
  return {
    health: applied(base?.health, preset.health, 1, 100_000_000),
    attack: damage != null && Number.isFinite(damage) && damage >= 0 ? damage : null,
    armor: applied(base?.armor, preset.armor, 0, 30),
    movementSpeed: applied(base?.movementSpeed, preset.movementSpeed, 0, 1024)
  };
}
