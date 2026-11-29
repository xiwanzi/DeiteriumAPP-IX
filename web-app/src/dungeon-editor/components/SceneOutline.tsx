import { useEffect, useRef, useState } from 'react';
import type { Selection, TemplateContent } from '../types';
import { uid } from '../model';
import { SCENE_CATEGORIES, sceneEntries, sceneObject, sceneSelection, setSceneEntries,
  type SceneCategory, type SceneEntry } from '../sceneOrganization';
import { Icon } from './Icon';

const labels = { region: '空间对象', entity: '实体预设', visual: '视觉资源', display: '场景展示' };
const icons = { region: 'region', entity: 'entity', visual: 'image', display: 'display' };

/** Scene hierarchy, folder ownership and sibling ordering. It never changes execution order. */
export function SceneOutline({ content, selection, search, readOnly, entityNames, onChange, onSelect }: {
  content: TemplateContent; selection: Selection; search: string; readOnly: boolean; entityNames: ReadonlyMap<string, string>;
  onChange: (mutator: (draft: TemplateContent) => void) => void; onSelect: (selection: Selection) => void;
}) {
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const tree = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const entries = sceneEntries(content), query = search.trim().toLowerCase();
  const current = entries.find(entry => JSON.stringify(sceneSelection(entry)) === JSON.stringify(selection));
  useEffect(() => {
    if (!current) return;
    const ancestors = new Set<string>([current.category]);
    let parent = current.parent;
    while (parent && !ancestors.has(parent)) {
      ancestors.add(parent);
      parent = entries.find(entry => entry.key === parent)?.parent || '';
    }
    setCollapsed(old => new Set([...old].filter(key => !ancestors.has(key))));
    const frame = requestAnimationFrame(() => tree.current?.querySelector('.tree-row.active')?.scrollIntoView({block:'nearest'}));
    return () => cancelAnimationFrame(frame);
  }, [current?.key]);
  const title = (entry: SceneEntry) => {
    if (!entry.objectId) return entry.name;
    const object = sceneObject(content, entry);
    return object?.displayName && object.displayName !== object.entityType ? object.displayName
      : entityNames.get(object?.entityType) || object?.displayName || entry.objectId;
  };
  const toggle = (key: string) => setCollapsed(old => { const next = new Set(old); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const matches = (entry: SceneEntry, depth = 0): boolean => !query || title(entry).toLowerCase().includes(query)
    || entry.objectId.toLowerCase().includes(query) || depth < 16 && entries.some(child => child.parent === entry.key && matches(child, depth + 1));
  const createFolder = (category: SceneCategory) => {
    const key = uid('folder'), parent = current?.category === category ? (!current.objectId ? current.key : current.parent) : '';
    try {
      onChange(draft => setSceneEntries(draft, [...sceneEntries(draft), { key, category, objectId: '', name: '新文件夹', parent }]));
      setError('');
      onSelect({kind:'folder', key});
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };
  const childCount = (key: string, depth = 0): number => depth > 16 ? 0 : entries.filter(entry => entry.parent === key)
    .reduce((count, entry) => count + (entry.objectId ? 1 : childCount(entry.key, depth + 1)), 0);
  const render = (category: SceneCategory, parent = '', depth = 0, showChildren = false): React.ReactNode => depth > 16 ? null
    : entries.filter(entry => entry.category === category && entry.parent === parent && (showChildren || matches(entry))).map(entry => {
      const region = category === 'region' && entry.objectId ? content.regions[entry.objectId] : null;
      const typeLabel = region ? region.id === 'template_bounds' ? '边界' : region.type === 'POINT' ? '点' : region.type === 'PLANE' ? '面' : '区域' : '';
      const icon = !entry.objectId ? 'folder' : region?.type === 'POINT' ? 'point' : region?.type === 'PLANE' ? 'plane' : icons[category];
      const expanded = !collapsed.has(entry.key) || !!query;
      return <div key={entry.key} className="scene-tree-branch">
      <div className={`tree-row${entry.objectId ? '' : ' folder'}${entry.key === current?.key ? ' active' : ''}`}
        role="button" tabIndex={0} aria-label={title(entry)} title={`${title(entry)}${entry.objectId ? ` · ${entry.objectId}` : ''}`}
        onKeyDown={event => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); event.currentTarget.click(); } }}
        onClick={() => onSelect(sceneSelection(entry))}>
        {!entry.objectId ? <button className="tree-folder-toggle" aria-label={`展开或收起 ${entry.name}`} aria-expanded={expanded}
          onClick={event => { event.stopPropagation(); toggle(entry.key); }}><Icon name="down" /></button> : <span className="tree-toggle-space" />}
        <span className="row-icon"><Icon name={icon} /></span><span className="tree-name">{title(entry)}</span>
        {!entry.objectId ? <span className="tree-folder-count" title="文件夹内对象数">{childCount(entry.key)}</span>
          : typeLabel && <span className="scene-type-label">{typeLabel}</span>}
      </div>
      {expanded && !entry.objectId && <div className="scene-tree-children">{render(category, entry.key, depth + 1, showChildren || (!!query && title(entry).toLowerCase().includes(query)))}</div>}
    </div>;
    });
  return <div className="scene-outline" ref={tree}>
    {SCENE_CATEGORIES.map(category => <div className={`tree-group${collapsed.has(category) && !query ? ' collapsed' : ''}`} key={category}>
      <div className="scene-category-heading"><button className="tree-group-title" aria-expanded={!collapsed.has(category) || !!query} onClick={() => toggle(category)}>
        <Icon name="down" /><span>{labels[category]}</span><span className="count">{entries.filter(entry => entry.category === category && entry.objectId).length}</span>
      </button><button className="icon-button" aria-label={`${labels[category]}新建文件夹`} title="新建文件夹" disabled={readOnly} onClick={() => createFolder(category)}><Icon name="plus" /></button></div>
      {(!collapsed.has(category) || query) && render(category)}
    </div>)}
    {error && <p className="field-note error" role="alert">{error}</p>}
  </div>;
}
