import type { TemplateContent } from './types';

export function removeVisualAsset(content: TemplateContent, id: string) {
  if (content.visualAssets) delete content.visualAssets[id];
  if (content.presentation?.coverVisualRef === id) content.presentation.coverVisualRef = '';
  for (const display of Object.values(content.sceneDisplays || {})) if (display.visualRef === id) display.visualRef = '';
  if (content.sceneOrganization?.entries) content.sceneOrganization.entries = content.sceneOrganization.entries
    .filter((entry: any) => entry.category !== 'visual' || entry.objectId !== id);
}

export function createSceneDisplay(content: TemplateContent, id: string, visualRef = '') {
  const asset = content.visualAssets?.[visualRef];
  const bounds = content.regions.template_bounds;
  const min = bounds?.min || { x: 0, y: 0, z: 0 }, max = bounds?.max || min;
  const display = { id, displayName: asset?.displayName ? `${asset.displayName} 展示` : '场景展示', visualRef,
    x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2, yaw: 0, pitch: 0,
    width: 2, height: asset ? Math.max(.05, Math.min(64, 2 * asset.height / asset.width)) : 1.125,
    facingMode: 'FIXED', fullBright: true, doubleSided: true, placed: true };
  (content.sceneDisplays ??= {})[id] = display;
  return display;
}
