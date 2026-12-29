import { useState } from 'react';
import { acceptsGun, ammoFields, changeLoadout, kitFields, loadout, mechanicFields, setValue, timingFields,
  validGunId, type EncounterEdit, type EncounterView, type Fields, type Loadout } from '../encounters';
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
    const base = defaults[section]!;
    const next:Fields = {...(row[section]??base)};
    setValue(next,key,n??base[key]);
    setValue(row,section,Object.keys(next).some(k=>next[k]!==base[k])?next:undefined);
    if (!Object.keys(row).length) delete e.scenario.settings;
  });
  return <>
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
    {sections.map(section=><div key={section}>
      <h4>{{arrival:'入场准备',endurance:'无尽挑战',field:'战区撤离与物资'}[section]}</h4>
      <Numbers specs={mechanicFields[section]} row={settings?.[section]} defaults={{...defaults[section],
        extractionSeconds:data.extractionSeconds,deathLoss:data.deathLoss,capturedBatteries:data.capturedBatteries}}
        change={(k,n)=>change(section,k,n)}/>
    </div>)}
  </>;
}
