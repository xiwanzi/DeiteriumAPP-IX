import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { copyEdit, editableRoster, encounterError, line, lineup, occupied, setLimit, setValue, type Area, type EncounterEdit, type EncounterView, type Group } from '../encounters';
import type { ZoneTarget } from './ZoneWorkspace';
import { EditorDialog } from './EditorDialog';
import { EnemyFields, Numeric, Parts } from './EnemyFields';
import { BasePayout, SiegeControls } from './SiegeControls';
import { LoadoutControls, TimingControls } from './LoadoutControls';
import './lootEditor.css';
import './encounterEditor.css';

type Page='loadout'|'groups'|'boss'|'rewards'|'limits'|'carrier';
type Update=(fn:(change:EncounterEdit)=>void)=>void;
type Props={template:string;name:string;target:ZoneTarget;initial:Page;close:()=>void;loot:()=>void};

export function EncounterEditor({template,name,target,initial,close,loot}:Props){
  const [data,setData]=useState<EncounterView>(),[edit,setEdit]=useState<EncounterEdit>();
  const [busy,setBusy]=useState(true),[conflict,setConflict]=useState(false);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const [page,setPage]=useState<Page>(initial),[area,choose]=useState(0),[wave,setWave]=useState(0),[tier,setTier]=useState(0);
  const dirty=!!(edit&&data&&JSON.stringify(copyEdit(data))!==JSON.stringify(edit));
  const invalid=edit&&data?encounterError(data,edit):'';
  const discard=()=>!dirty||window.confirm('有未保存的副本配置。放弃本次修改吗？');
  const update:Update=fn=>{
    if(!edit||busy)return;
    const next=structuredClone(edit);fn(next);setEdit(next);setNotice('');
    if(!conflict)setError('');
  };
  async function load(save?:EncounterEdit,signal?:AbortSignal){
    setBusy(true);setError('');setNotice('');
    try{
      const view=await api.dungeonEncounters(template,save,signal);
      if(signal?.aborted)return;
      if(view.template!==template||!view.areas?.length)throw new Error('当前发布版本没有有效的场地区域。');
      setData(view);setEdit(copyEdit(view));setConflict(false);
      if(!save){
        choose(Math.max(0,view.areas.findIndex(row=>row.id===target.id&&row.kind===(target.kind==='road'?'patrols':'guards'))));
        setWave(0);setTier(0);setPage(initial==='rewards'&&!view.baseRewards?'groups':initial);
      }else setNotice('已保存。下次入场生效，进行中的挑战保持原配置。');
    }catch(cause){
      if(signal?.aborted)return;
      if(cause instanceof ApiError&&cause.status===409)setConflict(true);
      setError(cause instanceof Error?cause.message:'无法读取服务端编组');
    }finally{if(!signal?.aborted)setBusy(false);}
  }
  useEffect(()=>{const abort=new AbortController();void load(undefined,abort.signal);return ()=>abort.abort();},[template]);
  useEffect(()=>{
    if(!dirty)return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true;};
    window.addEventListener('beforeunload',warn);return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty]);
  const save=()=>{if(edit&&!invalid&&dirty&&!busy&&!conflict)void load(edit);};
  const difficulty=data?.tiers[tier]?.name??'';
  const move=(steps:number)=>update(e=>{
    const waves=editableRoster(e,difficulty).waves!;
    const to=wave+steps;
    [waves[wave],waves[to]]=[waves[to],waves[wave]];setWave(to);
  });
  const add=()=>update(e=>{
    const waves=editableRoster(e,difficulty).waves!;waves.splice(wave+1,0,structuredClone(waves[wave]));setWave(wave+1);
  });
  const remove=()=>{if(window.confirm('移除当前波次并重排后续波次？'))update(e=>{
    const waves=editableRoster(e,difficulty).waves!;waves.splice(wave,1);setWave(Math.max(0,wave-1));
  });};
  const scenario=edit&&lineup(edit.scenario,difficulty);
  const waves=scenario?.waves;
  const active=data?.areas[area];
  const title=page==='loadout'?'携枪与补给':page==='rewards'?'基础掉落':page==='boss'?'首领参数':page==='limits'?'时限与复活':page==='carrier'?'支援运输舰':'战斗配置';
  return <EditorDialog title={title} context={name+'  /  已发布地图'+(data?' v'+data.revision:'')} className="loot-editor encounter-editor"
    onClose={()=>{if(discard())close();}} dismissible={!busy} action={busy?'处理中…':'保存副本配置'}
    onApply={save} disabled={!dirty||busy||!!invalid||conflict}
    footer={<div className="loot-status">
      <button className="button quiet" disabled={busy} onClick={()=>{if(discard())void load();}}>重新读取</button>
      <span role="status" className={error||invalid?'bad':''}>{error||invalid||notice||
        (dirty?'有未保存的修改':'独立保存，不改地图草稿。新挑战读取最新配置。')}</span>
    </div>}>
    {data&&edit&&scenario&&active?<fieldset disabled={busy} className="loot-layout">
      <aside className="ce-sidebar">
        <nav className="ce-nav">
          <button type="button" aria-pressed={page==='groups'} onClick={()=>setPage('groups')}>{waves?'波次编组':'区域编组'}</button>
          {data.carrier&&<button type="button" aria-pressed={page==='carrier'} onClick={()=>setPage('carrier')}>支援运输舰</button>}
          {data.gunIds&&<button type="button" aria-pressed={page==='loadout'} onClick={()=>setPage('loadout')}>携枪与补给</button>}
          <button type="button" aria-pressed={page==='limits'} onClick={()=>setPage('limits')}>时限与复活</button>
          {edit.boss&&<button type="button" aria-pressed={page==='boss'} onClick={()=>setPage('boss')}>首领参数</button>}
          {data.baseRewards&&<button type="button" aria-pressed={page==='rewards'} onClick={()=>setPage('rewards')}>基础掉落</button>}
        </nav>
        {(page==='carrier'||page==='groups'&&!edit.boss)&&<div className="ce-tier-select">
          <div className="loot-tiers">{data.tiers.map((t,i)=><button type="button" key={t.name} aria-pressed={tier===i}
            onClick={()=>{if(i!==tier){setTier(i);setWave(0);}}}>{t.name}<small>Lv.{t.level}</small></button>)}</div>
          <small>编组与部位设置仅修改当前难度。</small>
        </div>}
        {page==='groups'?<>
          <h4>{waves?'波次顺序':'场地区域'}</h4>
          <div className="ce-locations">
            {waves?waves.map((list,i)=><button type="button" key={i} aria-pressed={wave===i} onClick={()=>setWave(i)}>
              <span>{edit.boss?'首领目标':'第 '+(i+1)+' 波'}</span><small>{occupied(list)} 名</small></button>)
             :data.areas.map((a,i)=><button type="button" key={a.kind+a.id} aria-pressed={i===area} onClick={()=>choose(i)}>
                <span>{a.name}<small>{a.kind==='guards'?'守军':a.kind==='reinforcements'?'增援':'道路巡逻'}</small></span>
                <small>{occupied(line(scenario,a,0))} / {a.points.length}</small></button>)}
          </div>
          {waves&&!edit.boss&&<div className="ce-actions">
            <button type="button" className="button" disabled={waves.length>=64} onClick={add}>复制为下一波</button>
            <button type="button" className="button" disabled={!wave} onClick={()=>move(-1)}>上移</button>
            <button type="button" className="button" disabled={wave===waves.length-1} onClick={()=>move(1)}>下移</button>
            <button type="button" className="button" disabled={waves.length<=1} onClick={remove}>移除</button>
          </div>}
        </>:page==='loadout'?<>
          <h4>配装范围</h4>
          <p>通用规则适用于本地图所有未单独设置的难度。修改某一难度后，该难度独立保存整套配装。</p>
          <p>只影响新挑战。修改携枪清单不会改变可掉落的枪械。</p>
        </>:page==='carrier'?<p>支援舰由据点增援触发。选择「区域编组 → 增援」设置乘员和支援概率。</p>:page==='limits'?<>
          <h4>已发布地图默认值</h4>
          <p>{data.endless?'每轮初始时限':'挑战时限'} {data.defaults.timeLimitSeconds} 秒<br/>复活 {data.defaults.reviveLimit} 次</p>
          <p>时限可设 1 至 {data.maxTime} 秒。复活可设 0 至 {data.maxRevives} 次，填 0 禁止复活。</p>
        </>:<>
          <h4>选择难度</h4>
          <div className="loot-tiers">{data.tiers.map((t,i)=><button key={t.name} type="button" aria-pressed={i===tier} onClick={()=>setTier(i)}>
            {t.name}<small>Lv.{t.level}</small></button>)}</div>
          <p>{page==='boss'?'生命、护盾和伤害按难度设置。装甲、火控和六足结构由四档共用。':'每个副本可以有自己的基础表。单项调整和整表替换在基础表之后生效。'}</p>
        </>}
        {!data.endless&&<button type="button" className="button quiet ce-link" onClick={()=>{if(discard())loot();}}>打开掉落配置 ↗</button>}
        {data.endless&&<p>无尽挑战按轮数计分，不发通关物品。</p>}
        <small>配置版本 · {data.version.slice(0,10)}</small>
      </aside>
      {page==='groups'?<Squads key={tier+':'+area+':'+wave} data={data} edit={edit} area={active} wave={wave} difficulty={difficulty}
        update={update} siege={()=>setPage('boss')}/>:page==='boss'?<SiegeControls data={data} edit={edit} tier={tier} update={update}/>
        :page==='loadout'?<LoadoutControls data={data} edit={edit} update={update}/>
        :page==='limits'?<ChallengeLimits data={data} edit={edit} update={update}/>
        :page==='carrier'&&data.carrier?<section className="ce-panel">
          <h3>{difficulty} · 支援运输舰</h3>
          <p>机身与四台引擎分别判定。载员时击毁一台引擎即可击落，空载时需要两台。各据点共用本档的运输舰设置。</p>
          <Parts carrier model={data.carrier} row={{enemy:'cyborg_dropship',count:1,parts:scenario.carrierParts}} mutate={fn=>update(e=>{
            const current=editableRoster(e,difficulty);
            const row:Group={enemy:'cyborg_dropship',count:1,parts:current.carrierParts};
            fn(row);setValue(current,'carrierParts',row.parts);
          })}/>
        </section>:<BasePayout data={data} edit={edit} tier={tier} update={update}/>}
    </fieldset>:<div className="loot-empty">{busy?'正在读取服务器编组…':error||'暂时无法读取。请检查游戏节点与已发布版本。'}</div>}
  </EditorDialog>;
}

function ChallengeLimits({data,edit,update}:{data:EncounterView;edit:EncounterEdit;update:Update}){
  const rows=edit.scenario.limits;
  const count=data.tiers.length;
  return <section className="ce-panel">
    <div className="ce-heading"><h3>按难度设置</h3>
      <button type="button" className="ce-text" disabled={!rows} onClick={()=>{
        if(window.confirm('所有难度恢复地图的时限和复活次数？'))update(e=>delete e.scenario.limits);
      }}>全部恢复地图默认</button>
    </div>
    <p>留空继承地图默认值。{data.endless?'时限用于每轮挑战，满级后随轮次缩短。':'倒计时结束时，未完成的挑战按超时处理。'} 保存后仅影响新入场的玩家。</p>
    {data.tiers.map(({name,level},i)=>{
      const seconds=rows?.[i].timeLimitSeconds??data.defaults.timeLimitSeconds;
      const revives=rows?.[i].reviveLimit??data.defaults.reviveLimit;
      return <div key={name} className="ce-limit-row">
        <div><h4>{name} · Lv.{level}</h4>
          <small>{Number.isInteger(seconds)&&seconds>0?Math.floor(seconds/60)+' 分 '+seconds%60+' 秒':'请检查时限'} · {revives===0?'不可复活':'可复活 '+revives+' 次'}</small>
        </div>
        <Numeric spec={['',name+(data.endless?'每轮时限（秒）':'时限（秒）'),1,data.maxTime]} base={data.defaults.timeLimitSeconds}
          value={rows?.[i].timeLimitSeconds} change={n=>update(e=>setLimit(e,count,i,'timeLimitSeconds',n))}/>
        <Numeric spec={['',name+'复活次数',0,data.maxRevives]} base={data.defaults.reviveLimit} value={rows?.[i].reviveLimit}
          change={n=>update(e=>setLimit(e,count,i,'reviveLimit',n))}/>
        <button type="button" className="ce-text" onClick={()=>{
          if(window.confirm('用「'+name+'」的设置覆盖当前副本所有难度？'))update(e=>{
            for(let j=0;j<count;j++){
              setLimit(e,count,j,'timeLimitSeconds',rows?.[i].timeLimitSeconds);
              setLimit(e,count,j,'reviveLimit',rows?.[i].reviveLimit);
            }
          });
        }}>应用到全部</button>
        {data.extractionSeconds&&seconds<=data.extractionSeconds&&<p className="ce-notice">时限不长于撤离读条，正常流程可能无法完成撤离。</p>}
      </div>;
    })}
    {data.settingsDefaults&&<TimingControls data={data} edit={edit} update={update}/>}
  </section>;
}

export function Squads({data,edit,area,wave,update,siege,difficulty}:{
  data:EncounterView;edit:EncounterEdit;area:Area;wave:number;update:Update;siege:()=>void;difficulty:string;
}){
  const [index,select]=useState(0);
  const roster=lineup(edit.scenario,difficulty);
  const group=line(roster,area,wave);
  const row=group[index];
  const title=area.kind==='waves'?(data.boss?'讨伐目标':'第 '+(wave+1)+' 波'):area.name+' · '+
    (area.kind==='guards'?'守军':area.kind==='reinforcements'?'增援':'道路巡逻');
  const apply=(fn:(rows:Group[])=>void)=>update(d=>fn(line(editableRoster(d,difficulty),area,wave)));
  const add=(copy:boolean)=>apply(rows=>{
    const enemy=copy&&row?row.enemy:Object.keys(data.models)[0];
    const next=copy&&row?structuredClone(row):{enemy,count:1} as Group;
    next.count=1;delete next.point;rows.push(next);select(rows.length-1);
  });
  const used=occupied(group);
  const full=used>=area.points.length||group.length>=128;
  return <section className="ce-panel ce-squads">
    <div className="ce-heading"><h3>{!edit.boss&&difficulty+' · '}{title}</h3><span>{used} / {area.points.length} 个出生点</span></div>
    {area.kind==='reinforcements'&&<div className="ce-relief">
      <Numeric spec={['chance','增援概率 %',0,100]} value={roster.outposts![area.id].reinforcementChance}
        change={n=>update(e=>editableRoster(e,difficulty).outposts![area.id].reinforcementChance=n??NaN)}/>
      <Numeric spec={['','增援延迟（秒）',0,300]} base={data.reinforcementDelays?.[area.id]}
        value={roster.outposts![area.id].reinforcementDelaySeconds}
        change={n=>update(e=>setValue(editableRoster(e,difficulty).outposts![area.id],'reinforcementDelaySeconds',n))}/>
      <p>可自由选择型号。编组含无法登机的敌人时，这批增援从地面进入。</p></div>}
    <div className="ce-split">
      <div className="ce-unit-list">
        {group.map((g,i)=><button type="button" key={i} aria-pressed={index===i} onClick={()=>select(i)}>
          <div><strong>{g.name||data.models[g.enemy]?.name||g.enemy}</strong><small>{g.point?'已指定出生点':g.fire||g.secondary?'自定义火控':'自动分配'}</small></div>
          <span>×{g.count}</span></button>)}
        {!data.boss&&<div className="ce-actions">
          <button className="button" type="button" onClick={()=>add(false)} disabled={full}>＋ 添加敌人</button>
          <button type="button" className="button" disabled={full||!row} onClick={()=>add(true)}>复制本组</button>
          <button type="button" className="button" disabled={!row} onClick={()=>apply(rows=>{rows.splice(index,1);select(Math.max(0,index-1));})}>移除</button>
        </div>}
      </div>
      {row?<EnemyFields key={index+':'+row.enemy} row={row} area={area} data={data} mutate={fn=>apply(rows=>fn(rows[index]))} siege={siege}/>
        :<div className="ce-native"><h4>当前区域没有敌人</h4><p>添加编组后可选择型号、出生点和火控参数。</p></div>}
    </div>
  </section>;
}
