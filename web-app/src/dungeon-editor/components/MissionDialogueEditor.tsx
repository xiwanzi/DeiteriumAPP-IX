import {useMemo,useState} from 'react';
import {EditorDialog} from './EditorDialog';
import {DialogueFlowMap} from './DialogueFlowMap';
import {DialogueNodeInspector} from './DialogueNodeInspector';
import {DialoguePreview} from './DialoguePreview';
import type {EditTasks} from './MissionTasks';
import {isConversationTask,type Task,type TaskGraph} from '../taskGraph';
import {connectExit,explicitExits,projectLibraryScript} from '../dialogueGraph';
import {choicesOf,dialogueProblems,newDialogue,scriptReferences,uniqueDialogueId,type DialogueLibrary,type DialogueScript} from '../missionDialogue';

export type DialogueSlot='dialog'|'narration';
type Props={task:Task;graph:TaskGraph;slot:DialogueSlot;library:DialogueLibrary;libraryStatus:string;retry:()=>void;
  locked:boolean;edit:EditTasks;close:()=>void};

/** A dedicated dialogue graph and preview. The outer task only stores the script binding and completion choice. */
export function MissionDialogueEditor({task,graph,slot,library,libraryStatus,retry,locked,edit,close}:Props){
  const initial=task[slot]||'',radio=slot==='narration'||task.kind==='LISTEN';
  const [selected,setSelected]=useState(initial),[working,setWorking]=useState<DialogueScript|null>(null);
  const [accept,setAccept]=useState(task.acceptOption||''),[node,setNode]=useState(''),[preview,setPreview]=useState(false);
  const [previewNode,setPreviewNode]=useState('');
  const [external,setExternal]=useState(false),[externalId,setExternalId]=useState(''),[notice,setNotice]=useState('');
  const local=graph.dialogues||{};
  const source=Object.hasOwn(library.scripts,selected)?library.scripts[selected]:undefined;
  const fromLibrary=useMemo(()=>source?projectLibraryScript(source):undefined,[source]);
  const saved=Object.hasOwn(local,selected)?local[selected]:undefined;
  const authored=useMemo(()=>saved?projectLibraryScript(saved):undefined,[saved]);
  const doc=working??authored??fromLibrary;
  const selectedNode=node==='$start'||doc?.entries.some(l=>l.id===node)?node:doc?.start||doc?.entries[0]?.id||'';
  const other=selected?scriptReferences(graph,selected).filter(t=>t.id!==task.id):[];
  const quiet=radio||graph.tasks.some(t=>t.narration===selected||t.kind==='LISTEN'&&t.dialog===selected);
  const issues=doc?dialogueProblems(doc,quiet):[],options=doc?choicesOf(doc):[];
  if(doc&&slot==='dialog'&&accept&&!options.some(o=>o.id===accept))issues.push('请选择已有的完成选项');
  if(doc)for(const t of other)if(t.dialog===selected&&isConversationTask(t.kind)&&t.acceptOption&&!options.some(o=>o.id===t.acceptOption))
    issues.push('任务「'+t.name+'」正在使用选项 '+t.acceptOption);
  const dirty=!!working||selected!==initial||slot==='dialog'&&accept!==(task.acceptOption||'');
  const exit=()=>{if(!dirty||window.confirm('放弃尚未应用的对话修改？'))close();};
  const pick=(id:string)=>{
    if(working&&!window.confirm('放弃当前脚本尚未应用的修改？'))return;
    setSelected(id);setWorking(null);setNode('');setPreview(false);setExternal(false);setNotice('');setAccept(id===initial?task.acceptOption||'':'');
  };
  const fresh=(copy:boolean)=>{
    if(!copy&&working&&!window.confirm('放弃当前脚本尚未应用的修改？'))return;
    const prefix=(radio?'radio_':'talk_')+task.id.replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,65);
    const id=uniqueDialogueId(prefix,[...Object.keys(local),...Object.keys(library.scripts),...Object.keys(library.external),selected]);
    const next=copy&&doc?{...structuredClone(doc),id,title:(doc.title||doc.id)+' 副本'}:newDialogue(id,radio);
    setSelected(id);setWorking(next);setNode(next.start||next.entries[0].id);setPreview(false);setExternal(false);setNotice('');
    if(!copy)setAccept('');
  };
  const change=(fn:(d:DialogueScript)=>void)=>{
    if(locked||!doc)return;
    const next=structuredClone(doc);explicitExits(next);
    try{fn(next);setWorking(next);setNotice('');}
    catch(e){setNotice(e instanceof Error?e.message:'修改未能应用');}
  };
  const apply=()=>{
    if(locked||issues.length)return;
    edit(g=>{const t=g.tasks.find(x=>x.id===task.id);if(!t)return;
      if(doc&&(working||(selected!==initial&&!Object.hasOwn(g.dialogues||{},selected))))
        g.dialogues={...g.dialogues,[selected]:structuredClone(doc)};
      t[slot]=selected;if(slot==='dialog')t.acceptOption=selected&&isConversationTask(task.kind)?accept:'';
    });close();
  };
  const status=notice||issues[0];
  return <EditorDialog title={radio?'旁白流程':'对话流程'} context={task.name||task.id} onClose={exit} onApply={locked?undefined:apply}
    action="应用到草稿" disabled={!!issues.length||!dirty} className="dialogue-editor story-editor"
    footer={status?<span role="alert" className="field-error">{status}</span>:dirty?'有待应用的修改':undefined}>
    <div className="dialogue-tools"><label>脚本<select aria-label="选择脚本" value={selected} disabled={locked} onChange={e=>pick(e.target.value)}>
      <option value="">未绑定</option>
      {selected&&!local[selected]&&!library.scripts[selected]&&!library.external[selected]&&<option value={selected}>{working?.title||selected}</option>}
      <optgroup label="副本脚本">{Object.values(local).map(d=><option key={d.id} value={d.id}>{d.title||d.id}</option>)}</optgroup>
      <optgroup label="游戏服脚本">{Object.values(library.scripts).filter(d=>!Object.hasOwn(local,d.id)).map(d=><option key={d.id} value={d.id}>{d.title||d.id}</option>)}</optgroup>
      <optgroup label="服务端专用脚本">{Object.entries(library.external).filter(([id])=>!Object.hasOwn(local,id)).map(([id,n])=><option key={id} value={id}>{n||id}</option>)}</optgroup>
    </select></label>
    {!locked&&<><button className="button small" onClick={()=>fresh(false)}>新建</button>{doc&&<button className="button small" onClick={()=>fresh(true)}>复制脚本</button>}
      <button className="button small quiet" onClick={()=>setExternal(!external)}>按 ID 绑定</button></>}
    {doc&&<div className="dialogue-view-actions"><button className="button small" aria-pressed={!preview&&selectedNode==='$start'}
      onClick={()=>{setPreview(false);setNode('$start');}}>流程设置</button>
      <button className="button" disabled={!preview&&!!issues.length} onClick={()=>{if(!preview)setPreviewNode(doc.start||doc.entries[0]?.id||'');setPreview(!preview);}}>{preview?'返回编辑':'预演对话'}</button></div>}</div>
    {external&&<form className="dialogue-ref" onSubmit={e=>{e.preventDefault();if(externalId.trim())pick(externalId.trim());}}>
      <label>外部脚本 ID<input autoFocus maxLength={256} value={externalId} onChange={e=>setExternalId(e.target.value)}/></label>
      <button className="button">绑定</button></form>}
    {libraryStatus&&<div className="dialogue-status" role="status">{libraryStatus} <button type="button" className="button small quiet" onClick={retry}>刷新目录</button></div>}
    {!doc?<section className="dialogue-empty"><h3>{selected?'外部脚本 · '+selected:'选择对话来源'}</h3>
      <p>{selected?'可保留游戏服脚本的绑定，或新建当前副本的对话。':'选择已有脚本，或新建第一段台词。'}</p>
      {selected&&slot==='dialog'&&isConversationTask(task.kind)&&<label>完成选项 ID<input disabled={locked} value={accept} onChange={e=>setAccept(e.target.value)}/></label>}</section>:
      <div className="story-workspace">
        <DialogueFlowMap key={selected} doc={doc} locked={locked||preview} selected={preview?previewNode:selectedNode} select={id=>{if(!preview)setNode(id);setNotice('');}}
          connect={(from,port,to)=>change(d=>connectExit(d,from,port,to))} move={(id,x,y)=>change(d=>{(d.positions??={})[id]={x,y};})}
          arrange={()=>change(d=>{delete d.positions;})}/>
        <aside className="story-details" aria-label={preview?'剧情播放':'剧情节点属性'}>
          {preview?<DialoguePreview doc={doc} onVisit={setPreviewNode}/>:<>
          {other.length>0&&<p className="dialogue-status">另有 {other.length} 个任务使用这段对话。</p>}
          <DialogueNodeInspector doc={doc} selected={selectedNode} locked={locked} radio={radio} completion={slot==='dialog'&&isConversationTask(task.kind)}
            accept={accept} setAccept={setAccept} select={setNode} change={change}/>
          </>}
        </aside>
      </div>}
  </EditorDialog>;
}
