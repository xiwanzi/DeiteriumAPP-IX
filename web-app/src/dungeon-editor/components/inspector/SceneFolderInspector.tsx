import { useState } from 'react';
import { folderContents, moveSceneEntry, reorderSceneEntry, sceneEntries, sceneObject, sceneSelection, setSceneEntries, validateSceneEntries } from '../../sceneOrganization';
import type { InspectorProps, ObjectInspectorProps } from './InspectorProps';
import { SelectField, TextField } from '../EditorFields';

export function SceneFolderInspector({ content, selection, onChange, onSelect, onFocusRegion, onSoloFolder, soloFolder }: ObjectInspectorProps<'folder'> & Pick<InspectorProps,'onFocusRegion'|'onSoloFolder'|'soloFolder'>) {
  const [error, setError] = useState('');
  const entries = sceneEntries(content);
  const folder = entries.find(entry => entry.key === selection.key && !entry.objectId);
  if (!folder) return null;
  const items = folderContents(entries, folder.key);
  const parents = entries.filter(entry => !entry.objectId && entry.category === folder.category && entry.key !== folder.key)
    .filter(entry => {
      try { validateSceneEntries(entries.map(value => value.key === folder.key ? { ...value, parent: entry.key } : value)); return true; }
      catch { return false; }
    });
  return <section className="property-section">
    <TextField label="文件夹名称" value={folder.name} maxLength={80} onChange={name => {
      if (!name.trim()) { setError('请输入文件夹名称'); return; }
      setError('');
      onChange(draft => setSceneEntries(draft, sceneEntries(draft).map(entry => entry.key === folder.key ? {...entry,name} : entry)));
    }} />
    {error && <p role="alert" className="hint">{error}</p>}
    <SelectField label="所在文件夹" value={folder.parent} options={[['','类别根目录'], ...parents.map(entry => [entry.key,entry.name] as const)]}
      onChange={parent => onChange(draft => moveSceneEntry(draft,folder.key,parent))} />
    <div className="reward-tools">{[-1,1].map(step => <button key={step} className="button small quiet" onClick={() => onChange(draft => reorderSceneEntry(draft,folder.key,step))}>{step < 0 ? '上移' : '下移'}</button>)}</div>
    {folder.category==='region' && <div className="reward-tools"><button className="button small" onClick={onFocusRegion}>聚焦此组</button><button className="button small" aria-pressed={soloFolder===folder.key} onClick={()=>onSoloFolder?.(folder.key)}>{soloFolder===folder.key?'取消隔离':'只看此组'}</button></div>}
    <h3>组内对象 · {items.length}</h3>
    {items.map(entry => <button key={entry.key} className="entry-row" onClick={() => onSelect(sceneSelection(entry))}>{sceneObject(content,entry)?.displayName || entry.objectId}</button>)}
  </section>;
}
