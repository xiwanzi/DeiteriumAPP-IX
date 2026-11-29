import { useLayoutEffect, useRef, useState } from 'react';
import type {Selection,TemplateContent} from '../../types';
import type {TaskAction} from '../../taskGraph';
import { entityOptions,regionOptions } from '../../model';
import { PropertySection, SelectField, TextAreaField, NumberField } from '../EditorFields';

export function TaskActions({title,content,actions,phase,onChange,onSelect,focus}:{
  title:string;content:TemplateContent;actions:TaskAction[];phase:string;focus?:{phase:string; index:number; field:string; serial:number}|null;
  onChange:(mutate:(list:TaskAction[])=>void)=>void;onSelect:(selection:Selection)=>void;
}) {
  const [open,setOpen]=useState(-1);
  const holder=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    if(focus?.phase!==phase)return;
    setOpen(focus.index);
    const frame=requestAnimationFrame(()=>{
      const row=holder.current?.querySelector('[data-action-index="'+focus.index+'"]');
      const label=Array.from(row?.querySelectorAll('label')??[]).find(el=>el.textContent?.trim()===focus.field);
      if(label?.control instanceof HTMLElement)label.control.focus();
    });
    return ()=>cancelAnimationFrame(frame);
  },[focus?.serial,phase]);
  const spawns=actions.filter(action=>action.type==='SPAWN_ENTITY');
  const totals=new Map<string,number>(), uses=new Map<string,number>();
  for(const action of spawns) if(action.regionRef) {
    totals.set(action.regionRef,(totals.get(action.regionRef)||0)+action.count);
    uses.set(action.regionRef,(uses.get(action.regionRef)||0)+1);
  }
  const edit=(i:number,patch:Partial<TaskAction>)=>onChange(value=>Object.assign(value[i],patch));
  const move=(i:number,to:number)=>{if(to<0||to>=actions.length)return;onChange(value=>{const list=value;list.splice(to,0,list.splice(i,1)[0]);});setOpen(to);};
  return <div ref={holder}><PropertySection title={title}>
    <p className="action-totals">{actions.length} 条动作 · {spawns.reduce((sum,a)=>sum+a.count,0)} 只 · {totals.size} 个落点</p>
    {Array.from(uses).filter(([,n])=>n>1).map(([id,n])=><p key={id} className="action-repeat">{content.regions[id]?.displayName || id} · {n} 条合计 {totals.get(id)} 只</p>)}
    {actions.map((action,i)=><div key={i} className="action-card" data-action-index={i} data-action-phase={phase}>
      <button type="button" className="action-summary" aria-expanded={open===i} onClick={()=>setOpen(open===i ? -1:i)}>
        <span>{i+1}</span><strong>{action.type==='SPAWN_ENTITY' ? (content.entityPresets[action.entityRef]?.displayName || '待选实体')+' ×'+action.count+' → '+(content.regions[action.regionRef]?.displayName || '待选落点') : '消息 · '+(action.message || '待填写')}</strong>
      </button>
      {open===i && <div className="action-fields">
        <SelectField label="类型" value={action.type} options={[[ 'SPAWN_ENTITY','生成实体'],['SEND_MESSAGE','发送消息']]} onChange={type=>edit(i,{type:type as TaskAction['type']})}/>
        {action.type==='SPAWN_ENTITY' ? <>
          <SelectField label="实体" value={action.entityRef} options={[[ '', '请选择'], ...entityOptions(content)]} onChange={entityRef=>edit(i,{entityRef})}/>
          <SelectField label="区域" value={action.regionRef} options={[[ '', '请选择'], ...regionOptions(content,['VOLUME','POINT','PLANE'])]} onChange={regionRef=>edit(i,{regionRef})}/>
          <NumberField label="数量" value={action.count} min={0} onChange={count=>edit(i,{count})}/>
          <button className="button small" disabled={!content.regions[action.regionRef]} onClick={()=>onSelect({kind:'region',id:action.regionRef})}>定位落点</button>
        </> : <TextAreaField label="消息" value={action.message} onChange={message=>edit(i,{message})}/>}
        <div className="reward-tools"><button className="button small quiet" disabled={i===0} onClick={()=>move(i,i-1)}>上移</button>
          <button className="button small quiet" disabled={i===actions.length-1} onClick={()=>move(i,i+1)}>下移</button>
          <button className="button small quiet" onClick={()=>{onChange(value=>value.splice(i+1,0,structuredClone(value[i])));setOpen(i+1);}}>复制</button>
          <button className="button small quiet" onClick={()=>{onChange(value=>value.splice(i,1));setOpen(-1);}}>删除动作</button></div>
      </div>}
    </div>)}
    <button className="button small quiet" onClick={()=>{onChange(value=>value.push({type:'SPAWN_ENTITY',entityRef:'',regionRef:'',count:1,message:''}));setOpen(actions.length);}}>+ 添加动作</button>
  </PropertySection></div>;
}
