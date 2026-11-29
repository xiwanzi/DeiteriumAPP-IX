import {useMemo,useState} from 'react';
import {mergeDraft} from '../draftMerge';
import {normalizeContent} from '../model';
import type {DungeonDraft,TemplateContent} from '../types';

type Working={definition:TemplateContent; name:string};
export function DraftConflictPanel({base,working,remote,onMerge,onExport,onReload}:{
  base:DungeonDraft;working:Working;remote:DungeonDraft;onMerge:(value:Working)=>void;onExport:()=>void;onReload:()=>void;
}) {
  const [expanded,setExpanded]=useState(false),[choices,choose]=useState<Record<string,'local'|'remote'>>({});
  const merged=useMemo(()=>mergeDraft({name:base.displayName,definition:base.content},working,{name:remote.displayName,
    definition:normalizeContent({...remote.content,orchestrationMode:remote.orchestrationMode})},choices),[base,working,remote,choices]);
  return <section className="draft-conflict" role="status"><strong>远端草稿 v{remote.draftRevision} · 本地基于 v{base.draftRevision}</strong>
    <button className="button small" onClick={()=>setExpanded(!expanded)}>比较与合并</button>
    <button className="button small" onClick={onExport}>导出工作副本</button><button className="button small" onClick={onReload}>载入远端</button>
    {expanded && <div className="conflict-choices">{!merged.conflicts.length && <p>双方修改可以自动合并。</p>}
      {merged.conflicts.map(item=><div key={item.path}><code>{item.path}</code>{(['local','remote'] as const).map(key=>
        <label key={key}><input type="radio" name={item.path} checked={choices[item.path]===key} onChange={()=>choose({...choices,[item.path]:key})}/>
          {key==='local'?'本地':'远端'} <code>{JSON.stringify(key==='local'?item.mine:item.remote) ?? '已删除'}</code></label>)}</div>)}
      <button className="button small" disabled={merged.conflicts.some(item=>!choices[item.path])} onClick={()=>onMerge(merged.value)}>应用合并到工作副本</button></div>}
  </section>;
}
