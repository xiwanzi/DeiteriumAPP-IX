import { airFields, gateFields, sentryFields, type FieldOperations, type FieldSecurity,
  type LocalPoint, type ReliefFleet, type SiteDamage } from '../encounters';
import { Numbers, Numeric } from './EnemyFields';

type Apply<T> = (apply:(value:T)=>void)=>void;
type Props = {initial:FieldOperations;current?:FieldOperations;change:Apply<FieldOperations>};
type Mission = NonNullable<FieldOperations['fireMissions']>[number];

export function Position({name,point,base,change}:{name:string;point:LocalPoint;base?:LocalPoint;change:Apply<LocalPoint>}) {
  return <div>
    <strong>{name}</strong>
    <div className="ce-fields">{(['x','y','z'] as const).map(axis=>
      <Numeric key={axis} spec={[axis,axis.toUpperCase(),-30000000,30000000]} value={point[axis]}
        base={base?.[axis]} change={value=>change(p=>{p[axis]=value??base?.[axis]??point[axis]})}/>)}
    </div>
  </div>;
}

export function DamageArea({name,value,base,change,origin}:{
    name:string;value:SiteDamage;base:SiteDamage;change:Apply<SiteDamage>;origin:LocalPoint}) {
  return <details>
    <summary>{name} · 地面和建筑破坏</summary>
    <p>战损只在本局保留。建筑破损点随最近的导弹命中触发，最多可设 24 处。</p>
    <Numbers specs={[[ 'craterRadius','弹坑半径（格）',3,11],['craterDepth','弹坑深度（格）',1,6],
        ['breachRadius','建筑破损半径（格）',2,8]]}
      row={value} defaults={base} change={(key,v)=>change(d=>{
        const attr=key as Exclude<keyof SiteDamage,'breaches'>;
        d[attr]=v??base[attr];
      })}/>
    {value.breaches.map((p,i)=><div key={i}>
      <Position name={'建筑破损点 '+(i+1)} point={p} base={base.breaches[i]} change={fn=>change(d=>fn(d.breaches[i]))}/>
      <button type="button" className="ce-text" onClick={()=>change(d=>d.breaches.splice(i,1))}>移除破损点</button>
    </div>)}
    <button type="button" className="ce-text" disabled={value.breaches.length>=24}
      onClick={()=>change(d=>d.breaches.push({...origin}))}>添加破损点</button>
  </details>;
}

export function AirliftRoutes({initial,current,change}:Props) {
  const values=current??initial;
  const plans=values.airlifts??initial.airlifts;
  if(!plans)return null;
  const names={[values.power.post]:'能源中枢',[values.archive.post]:'核心营地',
    [values.jammer.post]:'通信干扰站',[values.launcher.post]:'导弹营地'};
  return <details>
    <summary>运输机增援 · 架数、兵力和降落位置</summary>
    <p>每架最多 6 人。坚守增援按「据点行动与战利品」中的比例和间隔派出，航线占用时排队进场。空袭压制会减少乘员。各航线按顺序轮换，进场点、降落点和备用点都用地图局部坐标。</p>
    {Object.entries(plans).map(([post,fleet])=>{
      const holdout=post===values.power.post||post===values.archive.post;
      const base=initial.airlifts?.[post];
      const count=fleet.troops??values.squadSize;
      const apply:Apply<ReliefFleet>=fn=>change(row=>{
        const all=row.airlifts??=structuredClone(plans);
        fn(all[post]??=structuredClone(fleet));
      });
      return <details key={post} className="ce-details">
        <summary>{names[post]??post} · {holdout?count+' 人 / 波':'按增援编组'} · 至少 {fleet.minimumAircraft} 架 · {fleet.routes.length} 条航线</summary>
        <div className="ce-fields">
          <Numeric spec={['minimumAircraft','每波最少架数',1,fleet.routes.length]}
            value={fleet.minimumAircraft} base={base?.minimumAircraft}
            change={v=>apply(f=>{f.minimumAircraft=v??base?.minimumAircraft??1})}/>
          {holdout&&<Numeric spec={['troops','本据点每波人数',1,Math.min(32,6*fleet.routes.length)]}
            value={fleet.troops} base={values.squadSize}
            change={v=>apply(f=>{if(v===undefined)delete f.troops;else f.troops=v})}/>}
        </div>
        {fleet.routes.map((route,i)=><details key={i}>
          <summary>航线 {i+1} · 降落在 {route.landing.x}，{route.landing.y}，{route.landing.z}</summary>
          {(['entry','landing','alternate'] as const).map(key=>
            <Position key={key} name={{entry:'进场点',landing:'降落点',alternate:'备用点'}[key]}
              point={route[key]} base={base?.routes[i]?.[key]} change={fn=>apply(f=>fn(f.routes[i][key]))}/>)}
          <button type="button" className="ce-text" disabled={fleet.routes.length<=1}
            onClick={()=>apply(f=>f.routes.splice(i,1))}>移除航线</button>
        </details>)}
        <button type="button" className="ce-text" disabled={fleet.routes.length>=8}
          onClick={()=>apply(f=>f.routes.push(structuredClone(f.routes[f.routes.length-1])))}>复制末条航线并调整位置</button>
        {base&&<button type="button" className="ce-text"
          onClick={()=>change(r=>{(r.airlifts??=structuredClone(plans))[post]=structuredClone(base)})}>恢复本据点默认增援</button>}
      </details>;
    })}
  </details>;
}

export function StrikeSites({initial,current,change}:Props) {
  const values=current??initial;
  const missions=values.fireMissions??[];
  const presets=initial.fireMissions??[];
  const label=(post:string)=>post===values.power.post?'能源中枢':'核心营地';
  return <details>
    <summary>可选打击目标 · {missions.length} 处</summary>
    <p>干扰站命中后摧毁。其他据点按比例削减兵力，任务与奖励保留。调整坐标时，观察点和六处落点需位于对应据点内。</p>
    {missions.map((site,index)=>{
      const base=presets.find(s=>s.post===site.post)??site;
      const apply:Apply<Mission>=fn=>change(r=>fn(r.fireMissions![index]));
      return <details key={site.post}>
        <summary>{label(site.post)} · 减员 {site.reduction}%</summary>
        <Numeric spec={['reduction','削减兵力 %',1,90]} value={site.reduction} base={base.reduction}
          change={n=>apply(s=>{s.reduction=n??base.reduction})}/>
        <Position name="观察点" point={site.observer} base={base.observer} change={fn=>apply(s=>fn(s.observer))}/>
        {(['impacts','courtyard'] as const).map(k=>site[k].map((p,i)=><Position key={k+i}
          name={(k==='impacts'?'设施打击点 ':'地面打击点 ')+(i+1)} point={p} base={base[k][i]}
          change={fn=>apply(s=>fn(s[k][i]))}/>))}
        <DamageArea name={label(site.post)} value={site.damage} base={base.damage} origin={site.impacts[0]}
          change={fn=>apply(s=>fn(s.damage))}/>
        {presets.some(p=>p.post===site.post)&&<button type="button" className="ce-text"
          onClick={()=>change(r=>r.fireMissions!.splice(index,1))}>停用此目标并移除自定义点位</button>}
      </details>;
    })}
    {presets.filter(s=>!missions.some(m=>m.post===s.post)).map(s=><button type="button" key={s.post}
      className="ce-text" onClick={()=>change(r=>(r.fireMissions??=[]).push(structuredClone(s)))}>
      启用{label(s.post)}默认落点</button>)}
  </details>;
}

export function FieldDefenses({initial,current,change}:Props) {
  const base=initial.security??current?.security;
  const security=(current??initial).security;
  if(!base)return null;
  const apply:Apply<FieldSecurity>=fn=>change(r=>fn(r.security??=structuredClone(base)));
  const names=new Map([[initial.jammer.post,'通信干扰站'],[initial.launcher.post,'导弹营地'],
      [initial.power.post,'能源中枢'],[initial.archive.post,'核心营地']]);
  return <details>
    <summary>聚变堆屏蔽门与防空部署</summary>
    {!security?<button type="button" className="ce-text" onClick={()=>change(r=>{r.security=structuredClone(base)})}>
      启用默认防御设施</button>:<>
      <details>
        <summary>联动屏蔽门 · {security.gates.length} 道</summary>
        <p>任一开关只可开启一次，所有门扇同时向两侧滑开。中心坐标填写门底中间的空格。</p>
        <Numbers specs={gateFields} row={security} defaults={base} change={(k,v)=>apply(s=>{
          const key=k as 'doorHeight'|'unlockTicks'|'slideTicks'; s[key]=v??base[key];
        })}/>
        {security.gates.map((gate,i)=><details key={i}>
          <summary>屏蔽门 {i+1}</summary>
          <Position name="门底中心" point={gate.center} base={base.gates[i]?.center}
            change={fn=>apply(s=>fn(s.gates[i].center))}/>
          <label className="ce-field"><span>门外朝向</span>
            <select value={gate.outward} onChange={event=>{const direction=event.target.value;apply(s=>{s.gates[i].outward=direction})}}>
              {Object.entries({north:'北',south:'南',east:'东',west:'西'}).map(([v,n])=><option key={v} value={v}>{n}</option>)}
            </select>
          </label>
          <Numeric spec={['halfWidth','半宽（格）',2,8]} value={gate.halfWidth} base={base.gates[i]?.halfWidth}
            change={n=>apply(s=>{s.gates[i].halfWidth=n??base.gates[i]?.halfWidth??gate.halfWidth})}/>
          <button type="button" className="ce-text" onClick={()=>apply(s=>s.gates.splice(i,1))}>移除屏蔽门</button>
        </details>)}
        <button type="button" className="ce-text" disabled={security.gates.length>=4} onClick={()=>apply(s=>{
          const next=base.gates.find(g=>!s.gates.some(e=>e.outward===g.outward));
          s.gates.push(structuredClone(next??{center:initial.reactor,outward:'south',halfWidth:5}));
        })}>添加屏蔽门</button>
      </details>
      <details>
        <summary>防空导弹 · {security.launchers.length} 座</summary>
        <p>高度从发射台底座算起。发射后仅在追踪时长内修正航向，20 刻约为 1 秒。</p>
        <Numbers specs={airFields} row={security.air} defaults={base.air}
          change={(k,v)=>apply(s=>{s.air[k]=v??base.air[k]})}/>
        {security.launchers.map((pad,i)=><details key={i}>
          <summary>发射台 {i+1} · {names.get(pad.post)??pad.post}</summary>
          <label className="ce-field"><span>所属据点</span>
            <select value={pad.post} onChange={event=>{const post=event.target.value;apply(s=>{s.launchers[i].post=post})}}>
              {[...names].map(([value,label])=><option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <Position name="发射台底座" point={pad.at} base={base.launchers[i]?.at} change={fn=>apply(s=>fn(s.launchers[i].at))}/>
          <button type="button" className="ce-text" onClick={()=>apply(s=>s.launchers.splice(i,1))}>移除发射台</button>
        </details>)}
        <button type="button" className="ce-text" disabled={security.launchers.length>=16} onClick={()=>apply(s=>{
          s.launchers.push(structuredClone(base.launchers[s.launchers.length]??{post:initial.power.post,at:initial.power.terminal}));
        })}>添加发射台</button>
      </details>
      <details>
        <summary>制高点固定机枪 · {security.guns.length} 座</summary>
        <p>只部署在主楼屋顶。警戒中心的 Y 值是触发下限，半径限制水平距离。遮挡视线或远离屋面后停火。</p>
        <Numbers specs={sentryFields} row={security.sentry} defaults={base.sentry}
          change={(k,v)=>apply(s=>{s.sentry[k]=v??base.sentry[k]})}/>
        {security.guns.map((gun,i)=><details key={i}>
          <summary>制高点机枪 {i+1}</summary>
          <Position name="机枪底座" point={gun.at} base={base.guns[i]?.at} change={fn=>apply(s=>fn(s.guns[i].at))}/>
          <Position name="警戒中心" point={gun.center} base={base.guns[i]?.center} change={fn=>apply(s=>fn(s.guns[i].center))}/>
          <Numeric spec={['radius','警戒半径（格）',3,96]} value={gun.radius} base={base.guns[i]?.radius}
            change={v=>apply(s=>{s.guns[i].radius=v??base.guns[i]?.radius??gun.radius})}/>
          <button type="button" className="ce-text" onClick={()=>apply(s=>s.guns.splice(i,1))}>移除机枪</button>
        </details>)}
        <button type="button" className="ce-text" disabled={security.guns.length>=12} onClick={()=>apply(s=>{
          s.guns.push(structuredClone(base.guns[s.guns.length]??{at:initial.reactor,center:initial.reactor,radius:12}));
        })}>添加机枪</button>
      </details>
    </>}
  </details>;
}
