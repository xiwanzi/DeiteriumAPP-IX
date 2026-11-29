import { useEffect,useLayoutEffect,useRef,useState } from 'react';

import { completionText,guideNames,isConversationTask,taskGuide,taskNames,type Task,type TaskKind,type TaskRule } from '../taskGraph';
import type { Selection,TemplateContent } from '../types';
import type { EditTasks } from './MissionTasks';
import type {DialogueLibrary} from '../missionDialogue';
import { MissionDialogueEditor,type DialogueSlot } from './MissionDialogueEditor';
import { InspectorIdentity,InspectorTabs } from './InspectorNavigation';
import { TextField,SelectField,NumberField,Readout,Toggle,PropertySection } from './EditorFields';
import { MissionRuleFields } from './MissionRuleFields';
import { EditorDialog } from './EditorDialog';
import { Icon } from './Icon';
import './missionDialogue.css';

type Props={templateId:string;fieldRequest?:{path:string;serial:number}|null;content:TemplateContent;task:Task;edit:EditTasks;locked:boolean;
  library:DialogueLibrary;libraryStatus:string;retryLibrary:()=>void;
  viewCache:Map<string,{tab:number;scroll:number}>;remove:()=>void;navigate:(s:Selection)=>void;pick:(field:'region'|'target')=>void};
const tabs=['基础','指引','剧情','执行'];
const byName=(obj:Record<string,string>)=>Object.entries(obj);
export function MissionTaskInspector({templateId,library,libraryStatus,retryLibrary,content,task,edit,locked,viewCache,remove,pick,navigate,fieldRequest}:Props){
  const graph=content.taskGraph!,key=templateId+':mission:'+task.id,scroll=useRef<HTMLDivElement>(null);
  const [tab,setTab]=useState(tabs[viewCache.get(key)?.tab||0]||tabs[0]);
  const [slot,setSlot]=useState<DialogueSlot|null>(null),[ruleDraft,setRuleDraft]=useState<TaskRule|null>(null);

  const talk=task.kind==='DIALOGUE', interactive=isConversationTask(task.kind);
  const scriptSlot=interactive||task.kind==='LISTEN';
  const rule=graph.rules?.[task.id], advanced=!!rule?.completion;
  const selectTab=(name:string)=>{viewCache.set(key,{tab:tabs.indexOf(name),scroll:0});setTab(name);if(scroll.current)scroll.current.scrollTop=0;};
  useLayoutEffect(()=>{if(scroll.current)scroll.current.scrollTop=viewCache.get(key)?.scroll||0;},[key]);

  useEffect(()=>{const path=fieldRequest?.path||'',parts=path.split('/');
    if(parts[0]!=='Tasks'||parts[1]!==task.id)return;
    if(['onStart','onComplete','trigger','completion'].includes(parts[2])){selectTab('执行');if(rule)setRuleDraft(structuredClone(rule));}
    else if(['dialog','acceptOption','narration'].includes(parts[2])){selectTab('剧情');setSlot(parts[2]==='narration'?'narration':'dialog');}
    else if(talk&&['region','entity'].includes(parts[2])||task.kind==='INTERACT'&&parts[2]==='region')selectTab('基础');
    else if(['region','entity','target','guide','hud'].includes(parts[2]))selectTab('指引');
    else if(['seconds','count'].includes(parts[2]))selectTab('执行');else selectTab('基础');
  },[fieldRequest?.serial]);
  const patch=(val:Partial<Task>)=>edit(g=>{const t=g.tasks.find(x=>x.id===task.id);if(t)Object.assign(t,val);});
  const kindChange=(kind:TaskKind)=>{
    if(advanced&&!window.confirm('切换任务类型会替换现有的触发条件和动作，继续？'))return;
    edit(g=>{const t=g.tasks.find(n=>n.id===task.id)!;
      if(!isConversationTask(kind)&&kind!=='LISTEN'){t.dialog='';t.acceptOption='';}
      if(kind==='LISTEN')t.acceptOption='';
      if(kind==='DIALOGUE'&&t.guide!=='NPC'){t.entity='';t.target='';}
      if(kind!=='DIALOGUE')delete t.keepNpc;
      t.kind=kind;t.guide=taskGuide(kind);
      const r=g.rules?.[t.id];if(r){delete r.trigger;delete r.completion;delete r.onStart;delete r.onComplete;}
      if(kind==='ACTION')Object.assign((g.rules??={})[t.id]??={},{trigger:{type:'IMMEDIATE'},completion:{type:'IMMEDIATE'},onStart:[],onComplete:[]});});
  };
  function sceneTarget(label:string,field:'region'|'target'){
    const regions=Object.values(content.regions).filter(r=>!r.unplaced&&(task.kind!=='CHECKPOINT'||r.type==='POINT'));
    return <div className="mission-placement"><SelectField label={label} value={task[field]||''}
      options={[[ '',field==='target'?'使用场景目标':interactive?'选择定位点或区域':'选择场景目标'],
        ...regions.map(r=>[r.id,(r.displayName||r.id)+(interactive?(r.type==='POINT'?' · 点':' · 区域'):'')])]} onChange={v=>patch({[field]:v})}/>
      <button type="button" className="button small outlined" onClick={()=>pick(field)}><Icon name="focus"/>从场景选取</button></div>;
  }
  const cast=new Set(graph.tasks.filter(t=>t.guide==='NPC'&&t.entity).map(t=>t.entity));
  const presets=Object.values(content.entityPresets);
  const npcOptions=(inCast:boolean)=>presets.filter(p=>cast.has(p.id)===inCast).map(p=>
    <option key={p.id} value={p.id}>{p.displayName||p.id}</option>);
  function scriptButton(field:DialogueSlot){
    const id=task[field],doc=graph.dialogues?.[id]||library.scripts[id],isRadio=field==='narration'||task.kind==='LISTEN';
    const label=isRadio?'旁白流程':'对话流程';
    return <button type="button" className="mission-launch" onClick={()=>setSlot(field)} aria-label={'编辑'+label}>
      <Icon name={isRadio?'list':'flow'}/><span><strong>{id?(doc?.title||library.external[id]||id):'选择或新建'+label}</strong>
        <small>{doc?doc.entries.length+' 段台词 · '+(doc.entries.reduce((n,e)=>n+(e.options?.length||0),0))+' 个选项':id?'已绑定脚本':'未绑定'}</small></span><span aria-hidden="true">›</span></button>;
  }
  const originalRule=rule??{},ruleDirty=JSON.stringify(ruleDraft)!==JSON.stringify(originalRule);
  const closeRule=()=>{if(!ruleDirty||window.confirm('放弃尚未应用的执行规则修改？'))setRuleDraft(null);};
  return <><InspectorIdentity title={task.name||taskNames[task.kind]} id={task.id} kind={taskNames[task.kind]} icon={task.optional?'branch':'target'} remove={locked?undefined:remove}/>
    <InspectorTabs labels={tabs} active={tab} select={selectTab}/>
    <div className="inspector-body" ref={scroll} onScroll={e=>viewCache.set(key,{tab:tabs.indexOf(tab),scroll:e.currentTarget.scrollTop})}>
      <div className="inspector mission-inspector">
        {tab==='基础'&&<><fieldset disabled={locked} className="inspector-fields"><PropertySection title="基本">
          <TextField label="节点名称" value={task.name} onChange={name=>patch({name})}/>
          <SelectField label="任务类型" value={task.kind} options={byName(taskNames)} onChange={v=>kindChange(v as TaskKind)}/>
          <SelectField label="分组" value={task.folder||''} options={[[ '', '未分组'],...graph.folders.map(f=>[f,f])]} onChange={folder=>patch({folder})}/>
          <Toggle label="可选任务" checked={task.optional} onChange={optional=>patch({optional,expireOn:''})}/>
          {task.optional&&<SelectField label="截止点" value={task.expireOn||''} options={[[ '', '副本结束'],...graph.tasks.filter(t=>t.id!==task.id).map(t=>[t.id,t.name||taskNames[t.kind]])]} onChange={expireOn=>patch({expireOn})}/>}
        </PropertySection>{talk&&<PropertySection title="交谈对象">
          <div className="field"><label htmlFor="mission-dialogue-npc">NPC</label><div className="field-control">
            <select id="mission-dialogue-npc" value={task.entity||''} onChange={e=>patch({entity:e.target.value})}>
              <option value="">选择 NPC</option>
              {cast.size>0&&<optgroup label="本副本的 NPC">{npcOptions(true)}</optgroup>}
              {presets.some(p=>!cast.has(p.id))&&<optgroup label="其他实体预设">{npcOptions(false)}</optgroup>}
            </select></div></div>
          {!presets.length&&<p className="hint">先在场景中新建一个生物预设。</p>}
          {sceneTarget('刷新位置','region')}
        </PropertySection>}{task.kind==='INTERACT'&&<PropertySection title="交互对象">
          {sceneTarget('交互物品','region')}
        </PropertySection>}</fieldset>{(talk||task.kind==='LISTEN'||task.kind==='INTERACT'&&task.dialog)&&<PropertySection title={task.kind==='LISTEN'?'旁白':'对话'}>{scriptButton('dialog')}</PropertySection>}</>}
        {tab==='指引'&&<fieldset disabled={locked} className="inspector-fields"><PropertySection title="HUD 与世界指引">
          <TextField label="HUD 文案" value={task.hud||''} onChange={hud=>patch({hud})}/>
          {talk?<Readout label="指引样式" value="NPC 描边"/>:
            <SelectField label="指引样式" value={task.guide} options={byName(guideNames)} onChange={v=>patch({guide:v as Task['guide']})}/>}
        </PropertySection>{!talk&&<PropertySection title="场景绑定">
          {task.kind!=='INTERACT'&&((!advanced&&!['WAIT','LISTEN','ACTION','JUNCTION'].includes(task.kind))||task.guide!=='NONE')&&sceneTarget('场景目标','region')}
          {interactive&&task.guide!=='NPC'&&sceneTarget('交互位置','target')}
          {((!advanced&&task.kind==='KILL')||task.guide==='NPC')&&<SelectField label="实体预设" value={task.entity||''}
            options={[[ '', '选择实体预设'],...Object.values(content.entityPresets).map(p=>[p.id,p.displayName||p.id])]} onChange={entity=>patch({entity})}/>}
        </PropertySection>}</fieldset>}
        {tab==='剧情'&&<>{scriptSlot&&<PropertySection title={task.kind==='LISTEN'?'需听完的旁白':talk?'交谈内容':'物品对话（可选）'}>{scriptButton('dialog')}
          {interactive&&task.dialog&&<Readout label="任务完成" value={task.acceptOption?(graph.dialogues?.[task.dialog]||library.scripts[task.dialog])?.entries.flatMap(e=>e.options||[]).find(o=>o.id===task.acceptOption)?.text||task.acceptOption:'正常谈完即可'}/>}</PropertySection>}
          <PropertySection title="任务开始时的旁白">{scriptButton('narration')}</PropertySection></>}
        {tab==='执行'&&<PropertySection title="完成条件">{advanced?<><Readout label="完成方式" value={completionText(task,graph,library.scripts)}/><Readout label="激活动作" value={String(rule?.onStart?.length||0)}/><Readout label="完成动作" value={String(rule?.onComplete?.length||0)}/>
          <button className="mission-launch" onClick={()=>setRuleDraft(structuredClone(rule!))}><Icon name="flow"/><span><strong>编辑执行规则</strong></span><span>›</span></button></>:
          <fieldset disabled={locked} className="inspector-fields">{task.kind==='KILL'?<NumberField label="击杀数量" min={1} max={128} value={task.count} onChange={count=>patch({count})}/>:
          ['WAIT','CHALLENGE'].includes(task.kind)?<NumberField label="持续秒数" min={1} max={86400} value={task.seconds} onChange={seconds=>patch({seconds})}/>:
          <Readout label="完成方式" value={completionText(task,graph,library.scripts)}/>}
          {task.guide==='NPC'&&<SelectField label="NPC 退场时机" value={task.keepNpc?'end':'step'}
            options={[[ 'step','本步结束或失效时'],[ 'end','完成后留场，副本结束时']]} onChange={v=>patch({keepNpc:v==='end'||undefined})}/>}
          </fieldset>}</PropertySection>}
      </div></div>
    {slot&&<MissionDialogueEditor key={slot} task={task} graph={graph} slot={slot} library={library} libraryStatus={libraryStatus}
      retry={retryLibrary} locked={locked} edit={edit} close={()=>setSlot(null)}/>}
    {ruleDraft&&<EditorDialog title="执行规则" context={task.name||task.id} onClose={closeRule} disabled={!ruleDirty} onApply={locked?undefined:()=>{
      edit(g=>{(g.rules??={})[task.id]=ruleDraft;});setRuleDraft(null);
    }}><fieldset className="mission-properties rule-dialog-fields" disabled={locked}><MissionRuleFields task={task} rule={ruleDraft} content={content} fieldRequest={fieldRequest}
      navigate={s=>{if(ruleDirty&&!window.confirm('离开窗口并放弃尚未应用的修改？'))return;setRuleDraft(null);navigate(s);}}
      edit={fn=>setRuleDraft(old=>{if(!old)return old;const draft={...graph,rules:{...graph.rules,[task.id]:structuredClone(old)}};fn(draft);return draft.rules[task.id];})}/></fieldset></EditorDialog>}
  </>;
}
