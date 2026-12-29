import { useState } from 'react';
import { Numbers, Numeric } from './EnemyFields';
import { RewardItemIcon, rewardItemName } from './RewardItemPicker';
import { useRewardItemPreviews } from '../useRewardItemPreviews';
import { type LootView } from '../loot';
import { type FieldSpec, fieldError } from '../encounters';

type Base=LootView['base'];
const globalFields:FieldSpec[]=[
  ['boxes','每周期箱数',1,10000],['weaponCard','经验卡概率 %',0,100,.01,100],['basicShare','初级卡占比 %',0,100,.01,100],
  ['discount','重复降权系数',0,1,.01],['minWeight','最低权重',0,1,.01],
  ['newCount','保底新枪数',0,10000],['firstGuns','首批抽枪次数',0,10000],['gunWindow','枪械轮次窗口',1,10000],
  ['gunClasses','枪械类别数',1,10000],['accessoryWindow','配件轮次窗口',1,10000],['accessoryClasses','配件类别数',1,10000]
];
const tierFields:FieldSpec[]=[['gunChance','整枪概率 %',0,100,.01,100],['accessoryChance','配件概率 %',0,100,.01,100],
  ['points','每周期战区点数',1,1000000000]];
export function baseError(base:Base):string{
  const valid=(xs:number[])=>xs.length>0&&xs.every((v,i)=>Number.isInteger(v)&&v>(i?xs[i-1]:0))&&xs.at(-1)===base.boxes;
  const err=fieldError(base,globalFields,true);if(err)return err;
  if(!valid(base.accessoryEnds))return '配件保底位置须递增，最后一项须等于周期箱数。';
  if(base.newCount>base.firstGuns||base.firstGuns>base.boxes||base.gunClasses>base.gunWindow||base.accessoryClasses>base.accessoryWindow)return '请检查抽取窗口与类别数量。';
  for(const [name,values] of Object.entries(base.tiers)){
    const invalid=fieldError(values,tierFields,true);
    if(invalid)return name+' · '+invalid;
    if(!valid(values.gunEnds)||values.points<base.boxes)return name+' · 请检查整枪保底位置和周期点数。';
    for(const drops of Object.values(values.loot)){
      if(!Number.isInteger(drops.period)||!Number.isInteger(drops.amount)||drops.period<0||drops.amount<0||drops.period>10000||drops.amount>drops.period||
          (!!drops.extra)!==(drops.amount>0&&drops.period>0)||(!drops.extra&&drops.period!==0))return name+' · 请检查特产周期与数量。';
      if(Object.values(drops.halves).some(x=>!Number.isInteger(x)||x<0||x>126))return name+' · 每箱均值应为 0 至 63 的半件倍数。';
    }
    for(const weights of Object.values(values.weights))for(const group of [weights.guns,weights.accessories]){
      const numbers=Object.values(group);
      if(numbers.some(x=>!(x>=0&&x<=1))||Math.abs(numbers.reduce((a,b)=>a+b,0)-1)>1e-8)return name+' · 每组权重须合计 100%，可点击按比例归一。';
    }
  }
  return '';
}

function Ends({label,values,change}:{label:string;values:number[];change:(n:number[])=>void}){
  const [text,setText]=useState(values.join(', '));
  return <label>{label}<input className="ce-ends" type="text" aria-label={label} value={text} onChange={e=>{
    const v=e.currentTarget.value;setText(v);change(v.split(/[,，]/).map(s=>Number(s.trim())));
  }}/></label>;
}

export function ZoneLootBase({view,base,tier,post,setPost,update}:{view:LootView;base:Base;tier:string;post:string;
  setPost:(key:string)=>void;update:(fn:(draft:Base)=>void)=>void}){
  const selected=base.tiers[tier];
  const id=selected.loot[post]?post:Object.keys(selected.loot)[0];
  const drops=selected.loot[id];
  const previews=useRewardItemPreviews(Object.keys(drops.halves).map(itemId=>({itemId,stackData:''})));
  const label=(itemId:string)=>{const s={itemId,stackData:''};return rewardItemName(s,previews(s));};
  return <section className="loot-content ce-panel">
    <h3>{tier} · 据点箱基础掉落</h3>
    <p>按难度设置自然抽取率和周期保底。单项调整与整表替换会在此基础上生效，已开启的挑战保留入场配置。</p>
    <Numbers specs={tierFields} row={selected} required change={(k,v)=>update(d=>(d.tiers[tier] as any)[k]=v)}/>
    <Ends label="整枪保底位置" values={selected.gunEnds} change={xs=>update(d=>d.tiers[tier].gunEnds=xs)}/>
    <p>位置用逗号分隔，最后一项等于每周期箱数。当前周期为 {base.boxes} 箱。</p>
    <label>据点<select value={id} onChange={e=>setPost(e.currentTarget.value)}>
      {Object.keys(selected.loot).map(k=><option key={k} value={k}>{view.posts.find(p=>p.id===k)?.name??k}</option>)}
    </select></label>
    <h4>材料 · 每箱平均数量</h4>
    <div className="ce-fields">{Object.entries(drops.halves).map(([item,n])=>
      <div key={item} title={item} className="ce-material"><RewardItemIcon stack={{itemId:item,stackData:''}} preview={previews({itemId:item,stackData:''})}/>
        <Numeric spec={[item,label(item),0,63,.5]} value={n/2} change={value=>update(d=>d.tiers[tier].loot[id].halves[item]=(value??NaN)*2)}/></div>)}</div>
    <details className="ce-details"><summary>特产与周期</summary>
      <p>同一据点的特产在各难度间共用。保存时同步该据点的四档填写值。</p>
      <label>特产<select value={drops.extra} onChange={e=>{
        const extra=e.currentTarget.value;
        update(d=>{for(const t of Object.values(d.tiers)){const row=t.loot[id];row.extra=extra;row.period=extra?(row.period||4):0;row.amount=extra?(row.amount||1):0;}});
      }}><option value="">不启用</option>{Object.keys(drops.halves).map(k=><option key={k} value={k}>{label(k)}</option>)}</select></label>
      {drops.extra&&<Numbers specs={[[ 'period','周期',1,10000],['amount','数量',1,10000]]} row={drops} required change={(key,value)=>update(d=>{
        for(const t of Object.values(d.tiers))(t.loot[id] as any)[key]=value;
      })}/>}
    </details>
    {(['guns','accessories'] as const).map(category=>{
      const w=selected.weights[id][category];
      const sum=Object.values(w).reduce((a,b)=>a+b,0);
      return <details key={category} className="ce-details">
        <summary>{category==='guns'?'枪械':'配件'}分类权重 · 合计 {Number((sum*100).toFixed(5))}%</summary>
        <div className="ce-heading"><small>按本难度和当前据点分别设置</small>
          <button type="button" className="ce-text" disabled={!(sum>0)} onClick={()=>update(d=>{
            const weights=d.tiers[tier].weights[id][category];for(const k of Object.keys(weights))weights[k]/=sum;
          })}>按比例归一</button>
        </div>
        <Numbers specs={Object.keys(w).map(k=>[k,k+' %',0,100,.001,100])} row={w} required change={(key,value)=>update(d=>d.tiers[tier].weights[id][category][key]=value!)}/>
      </details>;
    })}
    <details className="ce-details"><summary>全区共享 · 经验卡、保底周期与重复保护</summary>
      <Numbers specs={globalFields} row={base} required change={(k,v)=>update(d=>(d as any)[k]=v)}/>
      <Ends label="配件保底位置" values={base.accessoryEnds} change={xs=>update(d=>d.accessoryEnds=xs)}/>
    </details>
  </section>;
}
