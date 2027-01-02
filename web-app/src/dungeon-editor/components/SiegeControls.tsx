import { useState } from 'react';
import { useRewardItemPreviews } from '../useRewardItemPreviews';
import { bossOrders, missiles, pools, protection, rewards, setValue, type EncounterView, type EncounterEdit, type Siege } from '../encounters';
import { RewardItemIcon, rewardItemName } from './RewardItemPicker';
import { Numeric, Numbers, ShieldRecovery } from './EnemyFields';

type Props={data:EncounterView;edit:EncounterEdit;tier:number;update:(fn:(e:EncounterEdit)=>void)=>void};

export function SiegeControls({data,edit,tier,update}:Props) {
  const boss=edit.boss!;
  const target=boss.tiers[tier];
  const native=data.models[edit.scenario.waves![0][0].enemy].entityType==='deuterium_mmo_vfx:cyborg_siege_colossus';
  function updateBoss(fn:(b:Siege)=>void){update(e=>fn(e.boss!));}
  const share=100*boss.legHealthFraction*(boss.legTransfer??1/(6*boss.legHealthFraction));
  return <section className="ce-panel">
    {!native&&<div className="ce-notice">当前目标已替换。以下参数只影响六足首领，切换回来后生效。</div>}
    <h3>{data.tiers[tier].name} · Lv.{target.level}</h3>
    <Numbers specs={[[ 'health','机体生命',1,1e8],['shield','能量护盾',0,1e8],['attack','伤害倍率',.01,1000,.01]]} row={target} required
      change={(k,n)=>updateBoss(b=>setValue(b.tiers[tier],k,n))}/>
    <div className="ce-heading"><h4>装甲与结构</h4><small>各难度共用</small></div>
    <Numbers specs={protection} row={boss} defaults={{defense:0,reduction:0}} change={(k,n)=>updateBoss(b=>setValue(b,k,n))}/>
    {data.bossRecovery&&<ShieldRecovery row={boss.recovery} defaults={data.bossRecovery} change={v=>updateBoss(b=>setValue(b,'recovery',v))}/>}
    <Numbers specs={[['hull','主体与武器护甲',1,10],['lens','头部透镜护甲',0,boss.plates.hull],['radiator','散热器护甲',0,boss.plates.hull]]}
      row={boss.plates} required change={(k,n)=>updateBoss(b=>setValue(b.plates,k,n))}/>
    <div className="ce-fields">
      <Numeric spec={['weakMultiplier','弱点倍率',.01,10,.01]} value={boss.weakMultiplier} change={n=>updateBoss(b=>b.weakMultiplier=n??NaN)}/>
      <Numeric spec={['coreTransfer','暴露核心传导倍率',.01,10,.01]} value={boss.coreTransfer} base={1}
        change={n=>updateBoss(b=>setValue(b,'coreTransfer',n))}/>
      <Numeric spec={['leg','单腿耐久占比 %',.01,100,.01,100]} value={boss.legHealthFraction} change={n=>updateBoss(b=>b.legHealthFraction=n??NaN)}/>
      <Numeric spec={['transfer','腿部伤害传导倍率',0,1/(6*boss.legHealthFraction),.0001]}
        value={boss.legTransfer} base={1/(6*boss.legHealthFraction)} change={n=>updateBoss(b=>setValue(b,'legTransfer',n))}/>
    </div>
    <p>腿部与核心护甲 {boss.plates.hull-1} 级。单腿耐久 {Number((target.health*boss.legHealthFraction).toFixed(2))}，传导 {Number(share.toFixed(2))}% 机体生命。
      腿部传导留空时自动均分，拆完六腿即可击杀。命中武器只扣机体生命。
      核心暴露时，在弱点结算后再乘 {boss.coreTransfer??1}，关闭时按主体结算。</p>
    <div className="ce-heading"><h4>射程、节奏与散布</h4><small>各难度共用</small></div>
    <Numbers specs={bossOrders} row={boss.orders} required change={(k,n)=>updateBoss(b=>setValue(b.orders,k,n))}/>
    <p>散布角越小越精准，设为 0 沿枪口方向开火。激光及带锁定预警的攻击仍沿预警方向释放。</p>
    <p>机腹范围内的玩家即使悬空也会受到直伤。高度为 0 时跟随核心位置，外圈仍为贴地冲击波。</p>
    <Numbers specs={missiles} row={boss.orders} defaults={data.defaultOrders} change={(k,n)=>updateBoss(b=>setValue(b.orders,k,n))}/>
    <p>导弹只跟踪发射时的目标。跟踪强度和近炸距离可分别填 0 关闭。脱靶后继续飞行，撞击仍会引爆。</p>
    <details><summary>按伤害来源覆盖基础值</summary>
      <p>留空沿用引擎伤害。覆盖值仍受当前难度伤害倍率影响。</p>
      <Numbers specs={[...new Set(['minecraft:mob_projectile','minecraft:mob_attack','minecraft:explosion',
        ...Object.keys(boss.baseDamageByType)])].map(key=>[key,key,0,1e6,.01])}
        row={boss.baseDamageByType} change={(k,n)=>updateBoss(b=>setValue(b.baseDamageByType,k,n))}/>
    </details>
  </section>;
}

export function previewModel(group:string,id:string){
  const key=group==='枪械'?'GunId':group==='配件'?'AttachmentId':'';
  if(!key)return {itemId:id,stackData:''};
  const itemId=key==='GunId'?'tacz:modern_kinetic_gun':'tacz:attachment';
  return {itemId,stackData:'{id:"'+itemId+'",count:1,components:{"minecraft:custom_data":{'+key+':'+JSON.stringify(id)+'}}}'};
}

function CandidateList({catalog,title,selected,change}:{catalog:string[];title:string;selected?:string[];change:(ids?:string[])=>void}){
  const [query,setQuery]=useState('');
  const [only,setOnly]=useState(false);
  const stack=(id:string)=>previewModel(title,id);
  const preview=useRewardItemPreviews(catalog.map(stack));
  const name=(id:string)=>{const label=rewardItemName(stack(id),preview(stack(id)));return label===stack(id).itemId?id:label;};
  const active=selected??catalog;
  const items=(only?active:catalog).filter(id=>(name(id)+' '+id).toLowerCase().includes(query.trim().toLowerCase()));
  function toggle(id:string){
    const next=active.includes(id)?active.filter(key=>key!==id):[...active,id];
    change(next.length===catalog.length?undefined:next);
  }
  return <div className="ce-pool">
    <div className="ce-heading"><h4>{title}候选 · {active.length} / {catalog.length}</h4>
      <button type="button" className="ce-text" onClick={()=>change(undefined)}>全部候选</button>
      <button type="button" className="ce-text" onClick={()=>change([])}>清空选择</button>
    </div>
    <div className="loot-search"><input type="search" aria-label="搜索掉落候选" placeholder="搜索名称或 ID" value={query} onChange={e=>setQuery(e.currentTarget.value)}/>
      <button type="button" className="button quiet" aria-pressed={only} onClick={()=>setOnly(!only)}>只看已选</button></div>
    <div className="loot-choices">{items.map(id=><button type="button" aria-pressed={active.includes(id)} title={id}
      className="ce-candidate" key={id} onClick={()=>toggle(id)}><RewardItemIcon stack={stack(id)} preview={preview(stack(id))}/>
      <div>{name(id)}<small>{id}</small></div><b>{active.includes(id)?'✓':'＋'}</b></button>)}</div>
    {!items.length&&<p>没有匹配的候选物品</p>}
  </div>;
}

export function BasePayout({data,edit,tier,update}:Props){
  const [category,pick]=useState(0);
  const pay=edit.scenario.rewards?.[tier]??data.baseRewards![tier];
  const write=(key:string,value:unknown)=>update(e=>{
    e.scenario.rewards??=structuredClone(data.baseRewards!);
    setValue(e.scenario.rewards[tier],key,value);
  });
  const [ids,,title]=pools[category];
  return <section className="ce-panel">
    <div className="ce-heading"><h3>{data.tiers[tier].name} · 基础通关奖励</h3>
      <button className="ce-text" type="button" onClick={()=>{if(window.confirm('恢复当前难度的默认通关奖励？'))update(e=>{
        if(e.scenario.rewards)e.scenario.rewards[tier]=structuredClone(data.baseRewards![tier]);
      });}}>恢复本档默认</button></div>
    <p>固定奖励数量为 0 时不发放。核心、枪械和配件分别抽取，命中后从该类候选中等概率取一件。</p>
    <Numbers specs={rewards} row={pay} required change={write}/>
    <div className="ce-heading"><h4>独立掉落概率</h4><small>各类互不占用概率</small></div>
    <Numbers specs={pools.map(([,key,label])=>[key,label+'概率 %',0,100,.01,100])} row={pay} required change={write}/>
    <div className="loot-tabs ce-part-tabs">{pools.map(([,key,label],i)=><button type="button" key={key}
       onClick={()=>pick(i)} aria-pressed={i===category}>{label}</button>)}</div>
    <CandidateList key={title} title={title} selected={pay[ids]} catalog={data.catalog![title]} change={value=>write(ids,value)}/>
    <p>如需指定单件物品及概率，请在「掉落配置」中做单项调整。覆盖项从基础随机池排除，整表替换会停用本页保底。</p>
    {!data.boss&&edit.scenario.rewards&&<button className="button" type="button" onClick={()=>{
      if(window.confirm('清除该副本四档自定义基础通关奖励，改为使用共享经验卡数量？'))update(e=>delete e.scenario.rewards);
    }}>四档恢复共享基础表</button>}
  </section>;
}
