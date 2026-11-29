import { useMemo, useState } from 'react';
import type { TemplateContent } from '../types';
import { completionText, connectTask, edgeId, taskNames, type TaskGraph } from '../taskGraph';
import { arrangeGraph } from '../graphLayout';
import { GraphView, type GraphNode, type GraphViewport } from './GraphView';
import { Icon } from './Icon';
import { pointOptions } from '../model';
import { PropertySection, SelectField } from './EditorFields';
import { InspectorIdentity } from './InspectorNavigation';
import './missionTasks.css';

export type EditTasks = (modify:(graph:TaskGraph)=>void)=>void;
type Common = {graph:TaskGraph; selected:string; select:(id:string)=>void; edit:EditTasks; locked:boolean};

export function MissionOutline({graph,selected,select,edit,locked,search}:Common & {search:string}) {
  const [folded,setFolded]=useState<Set<string>>(new Set());
  const [folderEdit,setFolder]=useState<{original:string;name:string}|null>(null);
  const needle=search.trim().toLowerCase();
  return <div className="mission-outline">
    {[...new Set(['',...graph.folders,...graph.tasks.map(t=>t.folder||'')])].map(folder=>{
      const tasks=graph.tasks.filter(t=>(t.folder||'')===folder && (!needle || [t.name,t.id,taskNames[t.kind],folder].some(v=>v?.toLowerCase().includes(needle))));
      if(needle && !tasks.length)return null;
      return <div key={folder}><div className="mission-folder-row"><button className="tree-group-title" aria-expanded={!folded.has(folder)} onClick={()=>{
        const next=new Set(folded);if(next.has(folder))next.delete(folder);else next.add(folder);setFolded(next);
      }}><Icon name="folder"/>{folder||'未分组'}<span className="count">{tasks.length}</span></button>
        {folder && !locked && <button className="icon-button mission-folder-edit" title={'编辑分组 '+folder} aria-label={'编辑分组 '+folder}
          onClick={()=>setFolder({original:folder,name:folder})}><Icon name="more"/></button>}</div>
        {(!folded.has(folder)||needle) && tasks.map(t=><button key={t.id} className={'tree-row'+(selected===t.id?' active':'')} onClick={()=>select(t.id)}>
          <Icon name={t.optional?'branch':'target'}/><span className="tree-name">{t.name||taskNames[t.kind]}</span>{t.optional&&<small>可选</small>}</button>)}
      </div>;
    })}
    {folderEdit===null?<button disabled={locked} className="button small quiet" onClick={()=>setFolder({original:'',name:''})}>新建分组</button>:
      <form onSubmit={event=>{
        event.preventDefault();const name=folderEdit.name.trim();
        if(!name || graph.folders.includes(name))return;
        edit(g=>{
          if(folderEdit.original) {
            g.folders=g.folders.map(f=>f===folderEdit.original?name:f);
            for(const t of g.tasks)if(t.folder===folderEdit.original)t.folder=name;
          } else g.folders.push(name);
        });setFolder(null);
      }}>
        <input aria-label="新分组名称" autoFocus placeholder="分组名称" value={folderEdit.name} onChange={e=>setFolder({...folderEdit,name:e.target.value})}/>
        <button className="button small" disabled={!folderEdit.name.trim()||graph.folders.includes(folderEdit.name.trim())}>{folderEdit.original?'保存':'添加'}</button>
        {folderEdit.original&&<button type="button" className="button small quiet" onClick={()=>{
          if(!window.confirm('解散分组并将任务移至未分组？'))return;
          edit(g=>{g.folders=g.folders.filter(f=>f!==folderEdit.original);for(const t of g.tasks)if(t.folder===folderEdit.original)t.folder='';});
          setFolder(null);
        }}>解散</button>}
        <button type="button" className="button small quiet" onClick={()=>setFolder(null)}>取消</button>
      </form>}
  </div>;
}

export function MissionStartInspector({content,edit,locked,pick}:{
  content:TemplateContent;edit:EditTasks;locked:boolean;pick:()=>void
}) {
  const spawn = content.taskGraph?.start?.spawnPointRef ?? '';
  const options = pointOptions(content);
  return <><InspectorIdentity title="进入副本" id="$start" kind="开始节点" icon="target"/>
    <div className="inspector-body"><div className="inspector mission-inspector">
      <fieldset disabled={locked} className="inspector-fields"><PropertySection title="出生点">
        <div className="mission-placement">
          <SelectField label="初始出生点（必填）" value={options.some(option=>option.value===spawn)?spawn:''}
            options={[[ '', '选择已放置的定位点'], ...options.map(option=>[option.value,option.label] as [string,string])]}
            onChange={spawnPointRef=>edit(graph=>{graph.start={spawnPointRef};})}/>
          {!locked && <button type="button" className="button small outlined" onClick={pick}><Icon name="focus"/>从场景选取</button>}
        </div>
        <p className="hint">玩家首次进入，或尚未保存检查点时复活，都会回到这里。</p>
      </PropertySection></fieldset>
    </div></div>
  </>;
}

export function MissionGraphView({graph,sources,selected,select,edit,locked,optional,connectMode,cancel,fit,regions,initialViewport,onViewportChange,focus,placingNode,onPlaceNode,onCancelPlace}:Common & {sources:Record<string,import('../missionDialogue').DialogueScript>;focus:{id:string;serial:number}|null;initialViewport?:GraphViewport;onViewportChange:(v:GraphViewport)=>void;regions:TemplateContent['regions'];optional:boolean;connectMode:boolean;cancel:()=>void;fit:number;placingNode?:{title:string;badge?:string;eyebrow?:string}|null;onPlaceNode?:(x:number,y:number)=>void;onCancelPlace?:()=>void}) {
  // Old event positions come from independent canvases. Fit the unified dependency graph once;
  // drag/arrange persists the actual displayed coordinates together, preserving later manual layouts.
  const initialLayout=useMemo(()=>{
    if(graph.positions.$start || graph.positions.$end || !Object.values(graph.rules??{}).some(r=>(r.cohort??0)>0))return null;
    const nodes=[{id:'$start',kind:'boundary',height:68},...graph.tasks.map(t=>({id:t.id,kind:'event',width:236,height:244})),
      {id:'$end',kind:'boundary',height:52}];
    return arrangeGraph(nodes,graph.edges);
  },[graph]);
  const spawn = regions[graph.start?.spawnPointRef ?? ''];
  const nodes:GraphNode[]=[{id:'$start',title:'进入副本',kind:'boundary',x:60,y:100,
    subtitle:spawn?.type==='POINT'&&!spawn.unplaced?'出生点 · '+(spawn.displayName||spawn.id):'出生点未绑定 · 必填'},
    ...graph.tasks.map((t,index):GraphNode=>({id:t.id,title:t.name||taskNames[t.kind],kind:'event',x:320+index*260,y:t.optional?310:100,
      eyebrow:t.folder||'任务',badge:t.optional?'可选':'主线',rows:[{label:'完成条件',value:completionText(t,graph,sources)},
        ...(t.region?[{label:'目标',value:regions[t.region]?.displayName||t.region}]:[])]})),
    {id:'$end',title:'副本通关',kind:'boundary',x:320+graph.tasks.length*260,y:100}].map(n=>({...n,...(initialLayout??graph.positions)[n.id]})) as GraphNode[];
  return <GraphView focusNode={focus} initialViewport={initialViewport} onViewportChange={onViewportChange} nodes={nodes} edges={graph.edges.map(e=>({...e,id:edgeId(e),execution:true, removalLabel:'删除连线',
    label:e.route?.label, description:e.route ? (e.route.mode==='PLAYER_CHOICE'?'玩家选择':'自动分支') : e.optional?'可选关联，后继无需等待':'前置完成后解锁后继'}))} selectedId={selected} readOnly={locked}
    connectMode={connectMode} fitRequest={fit} onSelect={id=>select(id??'')} onCancelConnect={cancel} placingNode={placingNode} onPlaceNode={onPlaceNode} onCancelPlace={onCancelPlace}
    onMoveNode={(id,x,y)=>edit(g=>{if(initialLayout)Object.assign(g.positions,initialLayout);g.positions[id]={x,y};})}
    onConnect={(from,to)=>edit(g=>connectTask(g,from,to,optional))}
    onDeleteEdge={id=>edit(g=>{g.edges=g.edges.filter(e=>edgeId(e)!==id);})}
    onArrange={nodes=>edit(g=>{Object.assign(g.positions,arrangeGraph(nodes,g.edges));})}/>;
}
