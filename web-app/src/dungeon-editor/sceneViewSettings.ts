export interface SceneViewSettings { fov: number; flySpeed: number; lighting: boolean; shadows: boolean }
export const DEFAULT_SCENE_VIEW: SceneViewSettings = { fov: 55, flySpeed: 8, lighting: true, shadows: true };
export const SCENE_VIEW_KEY = 'deuterium.editor.scene-view.v1';
const bounded = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

export function sceneViewSettings(value: unknown): SceneViewSettings {
  const data = value && typeof value === 'object' ? value as Partial<SceneViewSettings> : {};
  return { fov: bounded(data.fov, 55, 35, 90),
    flySpeed: bounded(data.flySpeed, 8, 1, 40), lighting: data.lighting !== false, shadows: data.shadows !== false };
}

export function loadSceneViewSettings(storage: Pick<Storage, 'getItem'>): SceneViewSettings {
  try { return sceneViewSettings(JSON.parse(storage.getItem(SCENE_VIEW_KEY) || 'null')); }
  catch { return { ...DEFAULT_SCENE_VIEW }; }
}

/** Perspective framing uses the narrower camera axis, so FOV changes and narrow panels still fit the box. */
export function framingDistance(radius: number, fov: number, aspect: number): number {
  const vertical = Math.max(1, Math.min(179, fov)) * Math.PI / 180;
  const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * Math.max(.01, aspect));
  return Math.max(2, radius * 1.15 / Math.sin(Math.min(vertical, horizontal) / 2));
}
