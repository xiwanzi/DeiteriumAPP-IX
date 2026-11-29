import { SelectMenu } from './SelectMenu';
import type { Selection, TemplateContent } from '../types';
import { TaskActions } from './inspector/TaskActions';
import type { Task,TaskEdge,TaskGraph,TaskRule,TaskRoute } from '../taskGraph';
import type { EditTasks } from './MissionTasks';
import { useState } from 'react';
import { edgeId } from '../taskGraph';
import { InspectorIdentity,InspectorTabs } from './InspectorNavigation';
import { PropertySection,SelectField,TextField,NumberField } from './EditorFields';

export function MissionRuleFields({task,rule,content,edit,navigate,fieldRequest}:{fieldRequest?:{path:string;serial:number}|null;task:Task;rule:TaskRule;content:TemplateContent;edit:EditTasks;navigate:(s:Selection)=>void}) {
  const change=(fn:(r:TaskRule)=>void)=>edit(g=>{const r=g.rules?.[task.id];if(r)fn(r);});
  const regionOptions=Object.values(content.regions).filter(r=>!r.unplaced).map(r=><option key={r.id} value={r.id}>{r.displayName}</option>);
  const location=/^Tasks\/([^/]+)\/(onStart|onComplete)\/(\d+)\/(\w+)$/.exec(fieldRequest?.path??'');
  const focus=location?.[1]===task.id?{phase:location[2],index:Number(location[3]),serial:fieldRequest!.serial,
    field:({entityRef:'实体',regionRef:'区域',count:'数量',message:'消息'} as Record<string,string>)[location[4]]}:null;
  const trigger=rule.trigger, end=rule.completion;
  if(!trigger||!end)return null;
  return <><h3>执行条件</h3><label className="mission-check"><input type="checkbox" checked={rule.visible!==false} onChange={e=>change(r=>{r.visible=e.target.checked;})}/>在 HUD 显示此任务</label><label>激活条件<SelectMenu value={trigger.type} onValueChange={choice => change(r=>{r.trigger={type:choice};})}>
    <option value="IMMEDIATE">前置完成</option><option value="PLAYER_ENTER_REGION">玩家进入区域</option><option value="ENTITY_DIED">同一战斗中的指定敌人全部死亡</option></SelectMenu></label>
    {trigger.type==='PLAYER_ENTER_REGION'&&<label>触发区域<SelectMenu value={trigger.regionRef||''} onValueChange={choice => change(r=>{r.trigger!.regionRef=choice;})}><option value="">选择区域</option>{regionOptions}</SelectMenu></label>}
    {trigger.type==='ENTITY_DIED'&&<label>触发实体<SelectMenu value={trigger.entityRef||''} onValueChange={choice => change(r=>{r.trigger!.entityRef=choice;})}><option value="">选择预设</option>{Object.values(content.entityPresets).map(p=><option key={p.id} value={p.id}>{p.displayName}</option>)}</SelectMenu></label>}
    <label>完成条件<SelectMenu value={end.type} onValueChange={choice => change(r=>{r.completion={type:choice,timeoutTicks:20};})}>
      <option value="IMMEDIATE">立即完成</option><option value="ALL_EVENT_SPAWNED_ENTITIES_DEAD">本任务敌人全部死亡</option><option value="TIMEOUT">经过指定时间</option><option value="PLAYER_LEAVE_REGION">玩家离开区域</option></SelectMenu></label>
    {end.type==='TIMEOUT'&&<label>等待时间（游戏刻）<input type="number" min={1} value={end.timeoutTicks??0} onChange={e=>change(r=>{r.completion!.timeoutTicks=Number(e.target.value);})}/></label>}
    {end.type==='PLAYER_LEAVE_REGION'&&<label>离开区域<SelectMenu value={end.regionRef||''} onValueChange={choice => change(r=>{r.completion!.regionRef=choice;})}><option value="">选择区域</option>{regionOptions}</SelectMenu></label>}
    {(['onStart','onComplete'] as const).map(phase=><TaskActions key={phase} title={phase==='onStart'?'激活动作':'完成动作'} content={content}
      focus={focus} phase={phase} actions={rule[phase]??[]} onSelect={navigate} onChange={fn=>change(r=>fn(r[phase]??=[]))}/>)}
  </>;
}

export function MissionLinkInspector({edge,graph,edit,locked,select}:{edge:TaskEdge;graph:TaskGraph;edit:EditTasks;locked:boolean;select:(id:string)=>void}){
  const [tab,setTab]=useState('基础');
  const route=edge.route;
  const name=(id:string)=>graph.tasks.find(t=>t.id===id)?.name||(id==='$start'?'入口':id==='$end'?'通关':id);
  const replace=(update:(e:TaskEdge)=>void)=>{
    const next=structuredClone(edge);update(next);
    const before=edgeId(edge), after=edgeId(next);
    edit(g=>{const i=g.edges.findIndex(e=>edgeId(e)===before);if(i>=0)g.edges[i]=next;});if(after!==before)select(after);
  };
  const set=(value:Partial<TaskRoute>)=>replace(e=>Object.assign(e.route!,value));
  const labels=route?['基础','条件']:['基础'];
  return <><InspectorIdentity title={name(edge.from)+' → '+name(edge.to)} kind="任务连线" id={edge.from+' → '+edge.to} icon="branch"/>
    <InspectorTabs labels={labels} active={labels.includes(tab)?tab:'基础'} select={setTab}/>
    <div className="inspector-body"><div className="inspector"><fieldset className="inspector-fields" disabled={locked}>
    {tab==='基础'||!route?<PropertySection title="连线"><SelectField label="连线作用" value={route?'route':edge.optional?'optional':'required'}
      options={[[ 'required','必需前置'],['optional','可选关联'],['route','条件分支']]} onChange={mode=>replace(e=>{
        e.optional=mode==='optional';if(mode==='route')e.route={id:'route_'+crypto.randomUUID().replaceAll('-','').slice(0,12),label:name(e.to),mode:'PLAYER_CHOICE',condition:'ALWAYS',reference:'',priority:0};
        else delete e.route;
      })}/>{route&&<><TextField label="选项文案" value={route.label||''} onChange={label=>set({label})}/>
      <SelectField label="选择方式" value={route.mode} options={[[ 'AUTOMATIC','自动'],['PLAYER_CHOICE','玩家选择']]} onChange={v=>set({mode:v as TaskRoute['mode']})}/></>}</PropertySection>:
      <PropertySection title="开放条件"><SelectField label="开放条件" value={route.condition}
        options={[[ 'ALWAYS','始终开放'],['PLAYER_IN_REGION','玩家在区域内'],['EVENT_COMPLETED','任务已完成'],['CHECKPOINT_SAVED','检查点已保存']]} onChange={v=>set({condition:v as TaskRoute['condition'],reference:''})}/>
        {route.condition!=='ALWAYS'&&<TextField label="条件引用" value={route.reference||''} onChange={reference=>set({reference})}/>}
        <NumberField label="优先级" min={-10000} max={10000} value={route.priority||0} onChange={priority=>set({priority})}/></PropertySection>}
    </fieldset></div></div></>;
}
