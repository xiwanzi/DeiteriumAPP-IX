import { useState } from 'react';
import { DamageArea, FieldDefenses, StrikeSites, AirliftRoutes } from './FieldDefenses';
import { acceptsGun, ammoFields, changeLoadout, kitFields, loadout, mechanicFields, setValue, timingFields,
  operationFields, tempoFields, validGunId, type FieldOperations, type EncounterEdit, type EncounterView, type Fields, type Loadout } from '../encounters';
import { Numbers, Numeric } from './EnemyFields';

type Props = { data: EncounterView; edit: EncounterEdit; update: (fn:(change:EncounterEdit)=>void)=>void };

export function LoadoutControls({data, edit, update}:Props) {
  const [scope, setScope] = useState('default');
  const [query, setQuery] = useState('');
  const [roundGun, setRoundGun] = useState('');
  const [count, setCount] = useState<number>();
  const row = loadout(edit.scenario, scope);
  const local = edit.scenario.loadouts?.[scope];
  const change = (fn:(rule:Loadout)=>void) => update(e => changeLoadout(e, scope, fn));
  const models = data.gunIds ?? [];
  const visible = models.filter(id => id.includes(query.trim().toLowerCase()));
  const available = models.filter(id => acceptsGun(row, id)).length;
  const toggle = (id:string) => change(rule => {
    rule.guns = rule.guns.includes(id) ? rule.guns.filter(g => g !== id) : [...rule.guns, id];
  });
  const switchMode = (mode:Loadout['mode']) => change(rule => {
    rule.mode = mode;
    if (mode === 'ALL') rule.guns = [];
  });
  const updateSupply = (key:'reserves'|'kit', field:string, n?:number) => change(rule => {
    const defaults = data[key]!;
    const next = {...(rule[key] ?? defaults), [field]: n ?? defaults[field]};
    setValue(rule, key, Object.keys(defaults).every(k => next[k] === defaults[k]) ? undefined : next);
  });
  const saveRounds = (id:string, n?:number) => change(rule => {
    const next = {...rule.rounds};
    setValue(next, id, n);
    setValue(rule, 'rounds', Object.keys(next).length ? next : undefined);
  });
  return <section className="ce-panel ce-loadout">
    <div className="ce-heading">
      <h3>携枪与补给</h3>
      <button type="button" className="ce-text" disabled={!local} onClick={() => update(e => {
        delete e.scenario.loadouts![scope];
        if (!Object.keys(e.scenario.loadouts!).length) delete e.scenario.loadouts;
      })}>{scope==='default'?'恢复全部开放与默认补给':'恢复继承通用规则'}</button>
    </div>
    <div className="ce-choices" aria-label="配装范围">
      {['default', ...data.tiers.map(t => t.name)].map(key =>
        <button type="button" key={key} aria-pressed={scope===key} onClick={() => {setScope(key);setQuery('');setRoundGun('');setCount(undefined);}}>
          {key==='default'?'通用':key}{key!=='default' && edit.scenario.loadouts?.[key] && <small> · 独立</small>}
        </button>)}
    </div>
    <div className="ce-heading">
      <h4>{models.length ? '可携带 '+available+' / '+models.length+' 把' : '未读取到枪包目录'} · {scope!=='default'&&!local?'继承通用规则':'当前规则'}</h4>
      <Numeric spec={['maxWeapons','携枪上限',1,3]} value={row.maxWeapons} base={3} change={n=>change(r=>setValue(r,'maxWeapons',n))}/>
    </div>
    <div className="ce-choices" aria-label="枪械准入">
      {(['ALL','ALLOW','DENY'] as const).map(mode =>
        <button key={mode} type="button" aria-pressed={row.mode===mode} onClick={()=>switchMode(mode)}>
          {{ALL:'全部开放',ALLOW:'仅允许清单',DENY:'禁止清单'}[mode]}
        </button>)}
    </div>
    <p>{row.mode==='ALL'?'服务器能识别的永久 TaCZ 枪均可携带，今后安装的新型号也会自动开放。':
      '点击型号加入或移出清单，也可输入枪包名加 :* 批量选择，如 tacz:*。'}</p>
    {row.mode!=='ALL' && <>
      <div className="ce-choices ce-models">{row.guns.map(id=><button type="button" key={id}
        title="从清单移除" onClick={()=>toggle(id)}>{id} ×</button>)}</div>
      <div className="ce-id-edit">
        <input aria-label="搜索枪械或输入完整 ID" placeholder="搜索型号或输入完整 ID" value={query} onChange={e=>setQuery(e.currentTarget.value)}/>
        <button type="button" className="button" disabled={!validGunId(query.trim(),true)||row.guns.includes(query.trim())}
          onClick={()=>{toggle(query.trim());setQuery('');}}>加入清单</button>
      </div>
      <div className="ce-choices ce-models ce-catalog">{visible.map(id =>
        <button key={id} type="button" aria-pressed={row.guns.includes(id)} onClick={()=>toggle(id)}>{id}</button>)}
        {!visible.length&&<small>当前目录没有匹配项。外部枪包可以按完整 ID 添加。</small>}
      </div>
    </>}
    {data.kit && data.reserves && <>
      <h4>随身补给</h4>
      <Numbers specs={kitFields} row={row.kit} defaults={data.kit} change={(k,n)=>updateSupply('kit',k,n)}/>
      <h4>分类备弹 · 每把枪</h4>
      <Numbers specs={ammoFields} row={row.reserves} defaults={data.reserves} change={(k,n)=>updateSupply('reserves',k,n)}/>
      <h4>单枪备弹 · 优先于分类</h4>
      {Object.entries(row.rounds??{}).map(([id,n])=><div className="ce-id-edit" key={id}>
        <code>{id}</code><Numeric spec={['','备弹（发）',1,1000000]} value={n} change={value=>saveRounds(id,value??NaN)}/>
        <button type="button" className="ce-text" onClick={()=>saveRounds(id)}>移除</button>
      </div>)}
      <div className="ce-id-edit">
        <label className="ce-field"><span>枪械型号</span>
          <input list="ce-gun-options" value={roundGun} placeholder="输入或选择枪械 ID" onChange={e=>setRoundGun(e.currentTarget.value)}/>
        </label>
        <datalist id="ce-gun-options">{models.map(id=><option key={id} value={id}/>)}</datalist>
        <Numeric spec={['','备弹（发）',1,1000000]} value={count} change={setCount}/>
        <button type="button" className="button" disabled={!validGunId(roundGun.trim())||!count||!Number.isInteger(count)||count<1||count>1000000}
          onClick={()=>{saveRounds(roundGun.trim(),count);setCount(undefined);setRoundGun('');}}>设置</button>
      </div>
    </>}
  </section>;
}

export function TimingControls({data,edit,update}:Props) {
  const defaults = data.settingsDefaults!;
  const settings = edit.scenario.settings;
  const sections = edit.scenario.waves ? (data.endless ? ['arrival','endurance'] as const : ['arrival'] as const) : ['field'] as const;
  const change = (section:typeof sections[number],key:string,n?:number) => update(e=>{
    const row = e.scenario.settings??={};
    const base = defaults[section]! as Record<string,unknown>;
    const next:Record<string,unknown> = {...(row[section]??base)};
    setValue(next,key,n??base[key]);
    setValue(row,section,Object.keys(next).some(k=>JSON.stringify(next[k])!==JSON.stringify(base[k]))?next:undefined);
    if (!Object.keys(row).length) delete e.scenario.settings;
  });
  const arena=edit.scenario.arena;
  const capacity=arena??data.arenaDefaults;
  const ops=defaults.field?.operations;
  const terminal=ops?.terminal;
  const changeStation=(apply:(rules:FieldOperations)=>void)=>update(e=>{
    if(!ops||!defaults.field)return;
    const row=e.scenario.settings??={};
    const field=row.field??={...defaults.field};
    const rules=structuredClone(field.operations??ops);
    apply(rules);
    field.operations=rules;
  });
  return <>
    {capacity&&<>
      <h4>地图槽位</h4>
      <label><input type="checkbox" checked={!!arena} onChange={event=>{
        const enabled=event.currentTarget.checked;
        update(e=>setValue(e.scenario,'arena',enabled?{...capacity}:undefined));
      }}/> 单独配置本地图</label>
      {arena?<div className="ce-fields">
        <Numeric spec={['initialCount','预建数量',0,256]} value={arena.initialCount}
          change={n=>update(e=>{e.scenario.arena!.initialCount=n??NaN})}/>
        <label><input type="checkbox" checked={arena.maximumCount===-1} onChange={event=>{
          const unlimited=event.currentTarget.checked;
          update(e=>{e.scenario.arena!.maximumCount=unlimited?-1:Math.max(1,arena.initialCount||1)});
        }}/> 按需扩容，不限总数</label>
        {arena.maximumCount!==-1&&<Numeric spec={['maximumCount','槽位总上限',1,256]} value={arena.maximumCount}
          change={n=>update(e=>{e.scenario.arena!.maximumCount=n??NaN})}/>}
      </div>:<p>当前继承世界配置。勾选后可以为本地图单独设置。</p>}
      <p>保存后按目标逐个预建。填 0 时仅在入场时创建。调低数量保留现有槽位。</p>
    </>}
    <h4>本地图通用设置</h4>
    <label className="ce-field"><span>玩法介绍 · 最多 44 字</span>
      <input value={edit.scenario.guide??''} maxLength={44} placeholder={data.guideDefault??'继承地图说明'}
        onChange={event=>{const value=event.currentTarget.value;update(e=>setValue(e.scenario,'guide',value))}}/>
    </label>
    <p>新挑战使用保存后的参数。暂离倒计时按真实时间计算，重连不会延长。</p>
    <Numbers specs={timingFields} row={settings} defaults={{...defaults,cleanupSeconds:data.cleanupSeconds}}
      change={(k,n)=>update(e=>{
        const row=e.scenario.settings??={};
        setValue(row,k,n);
        if (!Object.keys(row).length) delete e.scenario.settings;
      })}/>
    {defaults.tempo&&<>
      <h4>移动和火力</h4>
      <p>射击间隔越短，弹幕越密。单独指定的敌人开火间隔和弹速优先。</p>
      <Numbers specs={tempoFields} row={settings?.tempo} defaults={defaults.tempo} change={(key,value)=>update(e=>{
        const row=e.scenario.settings??={};
        const next={...(row.tempo??defaults.tempo)};
        setValue(next,key,value??defaults.tempo![key]);
        setValue(row,'tempo',Object.keys(next).some(k=>next[k]!==defaults.tempo![k])?next:undefined);
        if(!Object.keys(row).length)delete e.scenario.settings;
      })}/>
    </>}
    {sections.map(section=><div key={section}>
      <h4>{{arrival:'入场准备',endurance:'无尽挑战',field:'战区撤离与物资'}[section]}</h4>
      <Numbers specs={mechanicFields[section]} row={settings?.[section]} defaults={{...defaults[section],
        extractionSeconds:data.extractionSeconds,deathLoss:data.deathLoss,capturedBatteries:data.capturedBatteries}}
        change={(k,n)=>change(section,k,n)}/>
    </div>)}
    {!edit.scenario.waves&&ops&&<>
      <h4>据点行动与战利品</h4>
      <Numbers specs={operationFields.filter(([key])=>!key.startsWith('reinforcement')||ops[key as keyof FieldOperations]!=null)} row={settings?.field?.operations} defaults={ops}
        change={(key,value)=>changeStation(r=>setValue(r,key,value??ops[key as keyof FieldOperations]))}/>
      <p>核心营地在二楼启动下载后可自由战斗。敌人追击玩家，数据终端没有生命值。离开二楼不会中断下载。</p>
      {ops.reinforcementClearPercent!=null&&<p>能源中枢和核心营地共用此规则。填 0 只按间隔增援，填 100 需清完本波。填 50 时，18 人清掉 9 人或 9 人清掉 5 人后开始计时。其他波次的残兵不计入进度。驻军不占坚守增援名额。航线繁忙或增援满员时顺延，不累积补发。</p>}
      {terminal&&<>
        <h4>能源中枢 · 侵入终端</h4>
        <p>侵入开始后，守军和反扑小队优先攻击终端。生命值归零后进度重置，修复完成后可重新启动。</p>
        <div className="ce-fields">
          {terminal.health.map((base,i)=><Numeric key={i} spec={['health',data.tiers[i].name+' · 终端生命值',1,100000000]}
            value={settings?.field?.operations?.terminal?.health[i]} base={base}
            change={n=>changeStation(r=>{(r.terminal??=structuredClone(terminal)).health[i]=n??base})}/>)}
          <Numeric spec={['repairSeconds','终端修复（秒）',1,600]}
            value={settings?.field?.operations?.terminal?.repairSeconds} base={terminal.repairSeconds}
            change={n=>changeStation(r=>{(r.terminal??=structuredClone(terminal)).repairSeconds=n??terminal.repairSeconds})}/>
        </div>
      </>}
      <h4>据点出枪率</h4>
      <p>增幅按剩余未出枪概率计算。若之前没有出枪，从保底据点起补枪，第四点必出。被炸毁的干扰站不计入进度。</p>
      <div className="ce-fields">{ops.gunSteps.map((base,i)=><Numeric key={i} spec={['gunSteps','第 '+(i+1)+' 点增幅 %',0,100,.1,100]}
        value={settings?.field?.operations?.gunSteps[i]} base={base} disabled={i===3}
        change={n=>changeStation(r=>{r.gunSteps[i]=n??base})}/>)}</div>
      <details>
        <summary>终端、发射井、堆芯与楼梯的地图局部坐标</summary>
        <p>每行按 X、Y、Z 填写。六口井同时发射。设施打击点依次为西塔、东塔和雷达，地面打击点位于干扰站院内。</p>
        <StationCoordinates initial={ops} current={settings?.field?.operations} change={changeStation}/>
      </details>
      <AirliftRoutes initial={ops} current={settings?.field?.operations} change={changeStation}/>
      <StrikeSites initial={ops} current={settings?.field?.operations} change={changeStation}/>
      <FieldDefenses initial={ops} current={settings?.field?.operations} change={changeStation}/>
    </>}
  </>;
}

function StationCoordinates({initial,current,change}:{initial:FieldOperations;current?:FieldOperations;
    change:(apply:(rules:FieldOperations)=>void)=>void}) {
  type Point=FieldOperations['reactor'];
  const terrain=initial.damageSite;
  const damage=current?.damageSite??terrain;
  type Site=NonNullable<FieldOperations['damageSite']>;
  const damageChange=(update:(d:Site)=>void)=>change(r=>{
    if(terrain)update(r.damageSite??=structuredClone(terrain));
  });
  const fields=(title:string,get:(row:FieldOperations)=>Point)=><div key={title}>
    <strong>{title}</strong>
    <div className="ce-fields">{(['x','y','z'] as const).map(axis=>
      <Numeric key={axis} spec={[axis,axis.toUpperCase(),-30000000,30000000]}
        value={current&&get(current)?.[axis]} base={get(initial)?.[axis]}
        change={v=>change(r=>{get(r)[axis]=v??get(initial)?.[axis]??get(r)[axis]})}/>)}</div>
  </div>;
  return <>
    {fields('通信干扰站',r=>r.jammer.terminal)}
    {fields('发射终端',r=>r.launcher.terminal)}
    {fields('入侵电脑',r=>r.power.terminal)}
    {fields('数据终端',r=>r.archive.terminal)}
    {fields('反应堆',r=>r.reactor)}
    {(current?.silos??initial.silos).map((_,i)=>fields('发射井 '+(i+1),r=>r.silos[i]))}
    {initial.impacts.map((_,i)=>fields('设施打击点 '+(i+1),r=>r.impacts[i]))}
    {initial.courtyard?.map((p,i)=><div key={'ground'+i}>
      <strong>地面打击点 {i+1}</strong>
      <div className="ce-fields">{(['x','y','z'] as const).map(axis=>
        <Numeric key={axis} spec={[axis,axis.toUpperCase(),-30000000,30000000]}
          value={current?.courtyard?.[i]?.[axis]} base={p[axis]}
          change={v=>change(r=>{(r.courtyard??=structuredClone(initial.courtyard!))[i][axis]=v??p[axis]})}/>)}</div>
    </div>)}
    {terrain&&damage&&<DamageArea name="干扰站" value={damage} base={terrain}
      origin={(current??initial).jammer.terminal} change={damageChange}/>}
    {(current??initial).stairways.map((lane,i)=><details key={i}><summary>楼梯 {i+1}</summary>
      {lane.map((_,j)=>fields('路径点 '+(j+1),r=>r.stairways[i]?.[j]))}</details>)}
  </>;
}
