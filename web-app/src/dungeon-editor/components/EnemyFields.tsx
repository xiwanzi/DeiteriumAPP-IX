import { useState } from 'react';
import { bodySpecs, fireFields, patchStats, regeneration, setValue, stats, type Area, type EncounterView, type Fields, type FieldSpec, type Group, type Model } from '../encounters';

export function Numeric({spec,value,base,change,disabled=false}:{
  spec:FieldSpec;value?:number;base?:number;change:(n?:number)=>void;disabled?:boolean
}) {
  const [,title,min,max,step=1,scale=1]=spec;
  const show=(v?:number)=>v===undefined||!Number.isFinite(v)?'':String(Number((v*scale).toFixed(8)));
  const invalid=value!==undefined&&(!Number.isFinite(value)||value*scale<min-1e-8||value*scale>max+1e-8||(step===1&&!Number.isInteger(value)));
  return <label className="ce-field"><span>{title}</span>
    <input type="number" disabled={disabled} min={min} max={max} step={step} value={show(value)}
      aria-invalid={invalid} aria-label={title} placeholder={base===undefined?'继承':show(base)}
      onChange={event=>change(event.currentTarget.value===''?undefined:event.currentTarget.valueAsNumber/scale)}/>
  </label>;
}

export function Numbers({specs,row,defaults={},change,required=false}:{
  specs:FieldSpec[];row:any;defaults?:any;change:(key:string,v?:number)=>void;required?:boolean
}){
  return <div className="ce-fields">{specs.map(spec=><Numeric key={spec[0]} spec={spec}
    value={row?.[spec[0]]} base={defaults[spec[0]]} change={num=>change(spec[0],required&&num===undefined?NaN:num)}/>)}</div>;
}

const partLabels:Record<string,string>={body:'主体',chest:'胸甲',head:'头部',abdomen:'腹部',backpack:'背部',
  left_leg:'左腿',right_leg:'右腿',left_arm:'左臂',right_arm:'右臂',left_shoulder_armor:'左肩甲',right_shoulder_armor:'右肩甲',
  left_autocannon:'左侧机炮',right_autocannon:'右侧机炮',deck_gun:'甲板炮',left_flak:'左侧防空炮',right_flak:'右侧防空炮'};
export function ShieldRecovery({row,defaults,change}:{row?:Fields;defaults:Fields;change:(n?:Fields)=>void}){
  return <details className="ce-details">
    <summary>护盾恢复 · 20 刻为 1 秒</summary>
    <Numbers specs={regeneration} row={row} defaults={defaults} change={(key,value)=>{
      const next={...(row??defaults),[key]:value??defaults[key]};
      change(regeneration.every(([k])=>next[k]===defaults[k])?undefined:next);
    }}/>
    <p>恢复量按护盾上限计算，设置为 0 停止自动回盾。</p>
    <button type="button" className="ce-text" disabled={!row} onClick={()=>change(undefined)}>恢复默认回盾</button>
  </details>;
}
const kindLabel:Record<string,string>={BALLISTIC:'射弹',EXPLOSIVE:'爆炸',MELEE:'近战'};
type Mutate=(fn:(row:Group)=>void)=>void;

function WeaponFields({row,model,channel,mutate,data}:{row:Group;model:Model;channel:'fire'|'secondary';mutate:Mutate;data:EncounterView}) {
  const base=(channel==='fire'?model.fire:model.fire?.secondary)!;
  const tuning=row[channel];
  const melee=base.type==='MELEE';
  const ticks=tuning?.ticks??base.ticks??[];
  const byTier=tuning?.intervalTicks===undefined;
  const change=(key:string,value:unknown)=>mutate(r=>patchStats(r,channel,key,value));
  return <>
    <div className="ce-heading"><h4>{kindLabel[base.type??'']??base.type}参数</h4>
      <button type="button" className="ce-text" disabled={!tuning} onClick={()=>mutate(r=>delete r[channel])}>恢复本栏默认</button></div>
    <Numbers specs={fireFields.filter(([key])=>!(melee&&key==='accuracy'))} row={tuning} defaults={{strafeScale:1,...base}} change={change}/>
    <p>{melee?'近战按武器实际接触判定。':base.type==='EXPLOSIVE'?'带方向预警的攻击始终遵循锁定轨迹。':'精准度控制弹着散布。100% 时无额外散布，不保证命中移动目标。'}</p>
    <div className="ce-heading"><h4>开火间隔 · 20 刻为 1 秒</h4>
      <div className="loot-tabs">{['统一间隔','按难度'].map((title,i)=><button type="button" key={title} aria-pressed={i===Number(byTier)}
        onClick={()=>{if(i===Number(byTier))return;if(i===0)change('intervalTicks',ticks[0]);else change('ticks',ticks.map(()=>tuning!.intervalTicks));}}>{title}</button>)}</div></div>
    <div className="ce-fields">
      {byTier?ticks.map((t,i)=><Numeric key={i} spec={['',data.tiers[i]?.name??('第 '+(i+1)+' 档'),1,1200]}
        base={base.ticks?.[i]} value={tuning?.ticks?.[i]} change={n=>{
          const values=ticks.slice();values[i]=n??base.ticks![i];
          change('ticks',values.every((v,index)=>v===base.ticks![index])?undefined:values);
        }}/>):<Numeric spec={['intervalTicks','所有难度',1,1200]} value={tuning?.intervalTicks} change={v=>change('intervalTicks',v??NaN)}/>}
    </div>
  </>;
}

const carrierLabels:Record<string,string>={chest:'机身',head:'机首',left_arm:'左前引擎',right_arm:'右前引擎',left_leg:'左后引擎',right_leg:'右后引擎'};
export function Parts({row,model,mutate,carrier=false}:{row:Group;model:Model;mutate:Mutate;carrier?:boolean}) {
  const keys=Object.keys(model.parts);
  const [picked,setPicked]=useState(carrier?'left_arm':keys[0]);
  const part=keys.includes(picked)?picked:keys[0];
  const base=model.parts[part];
  if(!base)return <p>该敌人没有单独的部位配置。</p>;
  return <>
    <div className="ce-heading"><h4>部位覆盖</h4><button type="button" className="ce-text" disabled={!row.parts}
      onClick={()=>mutate(r=>delete r.parts)}>恢复所有部位</button></div>
    <div className="loot-tabs ce-part-tabs">{keys.map(k=><button type="button" key={k} aria-pressed={part===k}
      onClick={()=>setPicked(k)}>{(carrier?carrierLabels:partLabels)[k]??k}{row.parts?.[k]?' ·':''}</button>)}</div>
    <Numbers specs={bodySpecs.slice(0,!base.partHp?4:base.fatal||base.weakPoint?5:6)} row={row.parts?.[part]}
      defaults={{armor:base.surface.armorLevel,transfer:base.surface.transferRate,pierceCost:base.surface.pierceCost,
        maxTransferDamage:base.maxTransferDamage,breakHealthFraction:base.breakHealthFraction,
        health:base.partHp*(row.health??model.health)/model.health}}
      change={(key,value)=>mutate(r=>{
        const parts=r.parts??{}, next=parts[part]??{};
        setValue(next,key,value);setValue(parts,part,Object.keys(next).length?next:undefined);
        setValue(r,'parts',Object.keys(parts).length?parts:undefined);
      })}/>
    <p>{base.partHp>0?'耐久按敌人基础等级填写，随成长曲线提升。':'该部位与机体共用生命，没有独立耐久。'} 护甲不会随等级自动增长。</p>
  </>;
}

export function EnemyFields({data,area,row,mutate,siege}:{data:EncounterView;area:Area;row:Group;mutate:Mutate;siege:()=>void}) {
  const [tab,setTab]=useState('基础');
  const model=data.models[row.enemy];
  const tabs=['基础',...(model.fire?['主武器']:[]),...(model.fire?.secondary?['副武器']:[]),'部位'];
  const selected=tabs.includes(tab)?tab:'基础';
  const native=model.entityType==='deuterium_mmo_vfx:cyborg_siege_colossus';
  function replace(id:string){
    if(row.enemy===id)return;
    const overrides=Object.keys(row).filter(k=>!['enemy','point','count'].includes(k));
    if(overrides.length&&!window.confirm('更换型号将清除本组的数值覆盖，保留数量和点位。继续吗？'))return;
    mutate(r=>{for(const key of overrides)setValue(r,key,undefined);r.enemy=id;});
    setTab('基础');
  }
  return <div className="ce-detail">
    <div className="ce-model">
      <label>敌人型号<select aria-label="敌人型号" value={row.enemy} onChange={e=>replace(e.target.value)}>
        {Object.entries(data.models).map(([id,m])=><option key={id} value={id}>{m.name} · {id}</option>)}
      </select></label>
      <Numeric spec={['count','数量',1,area.points.length]} value={row.count} disabled={!!data.boss||!!row.point} change={n=>mutate(r=>r.count=n??NaN)}/>
    </div>
    <label>出生点<select aria-label="出生点" disabled={row.count!==1} value={row.point??''} onChange={e=>mutate(r=>setValue(r,'point',e.target.value))}>
      <option value="">自动分配 · 使用本区域有效点位</option>
      {area.points.map(p=><option key={p.id} value={p.id}>{p.name} · {p.x}, {p.y}, {p.z} · {p.id}</option>)}
    </select></label>
    {native?<div className="ce-native"><h4>六足首领</h4><p>机体、六条腿、核心护甲与武器散布使用独立的首领数值。</p>
      <button type="button" className="button" onClick={siege}>调整首领参数</button></div>:<>
      <div className="loot-tabs ce-part-tabs">{tabs.map(t=><button type="button" key={t} aria-pressed={selected===t} onClick={()=>setTab(t)}>{t}</button>)}</div>
      {selected==='基础'?<>
        <label>敌人展示名<input aria-label="敌人展示名" maxLength={48} value={row.name??''} placeholder={model.name} onChange={e=>mutate(r=>setValue(r,'name',e.target.value))}/></label>
        <Numbers specs={stats} row={row} defaults={{...model,weakMultiplier:model.weakPointMultiplier,knockbackScale:model.taczKnockbackScale,
          weakArmor:Object.values(model.parts).find(p=>p.weakPoint)?.surface.armorLevel??-1}} change={(key,n)=>mutate(r=>setValue(r,key,n))}/>
        <p>留空继承当前数值表。只修改本组，其他区域的同型号敌人不变。弱点护甲填 -1 可关闭弱点。</p>
        <ShieldRecovery row={row.recovery} defaults={model.recovery} change={v=>mutate(r=>setValue(r,'recovery',v))}/>
      </>:selected==='部位'?<Parts row={row} model={model} mutate={mutate}/>:<WeaponFields row={row} model={model} channel={selected==='主武器'?'fire':'secondary'} mutate={mutate} data={data}/>}
    </>}
  </div>;
}
