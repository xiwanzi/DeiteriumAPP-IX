import type { Selection, TemplateContent } from './types.ts';

export const SCENE_CATEGORIES = ['region', 'entity', 'visual', 'display'] as const;
export type SceneCategory = typeof SCENE_CATEGORIES[number];
export interface SceneEntry { key: string; category: SceneCategory; objectId: string; name: string; parent: string }
const maps = { region: 'regions', entity: 'entityPresets', visual: 'visualAssets', display: 'sceneDisplays' } as const;

export function sceneObject(content: TemplateContent, entry: SceneEntry) { return content[maps[entry.category]]?.[entry.objectId]; }
export function sceneSelection(entry: SceneEntry): Selection {
  if (!entry.objectId) return { kind: 'folder', key: entry.key };
  return { kind: entry.category === 'entity' ? 'entityPreset' : entry.category, id: entry.objectId } as Selection;
}
export function folderContents(entries: SceneEntry[], key: string): SceneEntry[] {
  const found: SceneEntry[] = [], parents = new Set([key]);
  for (const parent of parents) for (const entry of entries) {
    if (entry.parent !== parent) continue;
    if (entry.objectId) found.push(entry);
    else parents.add(entry.key);
  }
  return found;
}
export function sceneEntries(content: TemplateContent): SceneEntry[] {
  const result: SceneEntry[] = (content.sceneOrganization?.entries || []).filter((entry: SceneEntry) => SCENE_CATEGORIES.includes(entry.category) && (!entry.objectId || sceneObject(content, entry)));
  for (const category of SCENE_CATEGORIES) for (const id of Object.keys(content[maps[category]] || {})) {
    if (!result.some(entry => entry.category === category && entry.objectId === id))
      result.push({ key: `${category}/${id}`, category, objectId: id, name: '', parent: '' });
  }
  return result;
}
export function validateSceneEntries(entries: SceneEntry[]) {
  if (entries.length > 4096) throw new Error('场景组织最多4096项');
  const byKey = new Map(entries.map(entry => [entry.key, entry]));
  if (byKey.size !== entries.length) throw new Error('场景组织ID重复');
  const objects = new Set<string>();
  for (const entry of entries) {
    if (!SCENE_CATEGORIES.includes(entry.category) || !entry.key || entry.key.length > 160) throw new Error('场景组织类别或ID无效');
    if ((!entry.objectId && !entry.name.trim()) || entry.name.length > 80) throw new Error('文件夹名称须为1–80字');
    if (entry.objectId) {
      const id = `${entry.category}/${entry.objectId}`;
      if (objects.has(id)) throw new Error('对象不能出现在多个文件夹');
      objects.add(id);
    }
    const seen = new Set<string>();
    let cursor = entry;
    while (cursor.parent) {
      if (seen.has(cursor.key) || seen.size >= 16) throw new Error('文件夹不能循环或超过16层');
      seen.add(cursor.key);
      const parent = byKey.get(cursor.parent);
      if (!parent || parent.objectId || parent.category !== entry.category) throw new Error('文件夹必须位于同一类别');
      cursor = parent;
    }
  }
}
export function setSceneEntries(content: TemplateContent, entries: SceneEntry[]) {
  validateSceneEntries(entries);
  content.sceneOrganization = { entries };
}
export function moveSceneEntry(content: TemplateContent, key: string, parent: string) {
  setSceneEntries(content, sceneEntries(content).map(entry => entry.key === key ? { ...entry, parent } : entry));
}
export function reorderSceneEntry(content: TemplateContent, key: string, offset: number) {
  const entries = sceneEntries(content), current = entries.find(entry => entry.key === key);
  if (!current) return;
  const siblings = entries.filter(entry => entry.parent === current.parent && entry.category === current.category);
  const other = siblings[siblings.indexOf(current) + offset];
  if (!other) return;
  const from = entries.indexOf(current), to = entries.indexOf(other);
  [entries[from], entries[to]] = [entries[to], entries[from]];
  setSceneEntries(content, entries);
}
export function dissolveSceneFolder(content: TemplateContent, key: string) {
  const entries = sceneEntries(content), folder = entries.find(entry => entry.key === key && !entry.objectId);
  if (!folder) return;
  setSceneEntries(content, entries.filter(entry => entry.key !== key).map(entry => entry.parent === key ? { ...entry, parent: folder.parent } : entry));
}
