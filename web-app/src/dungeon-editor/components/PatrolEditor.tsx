import { useState } from 'react';
import type { TemplateContent } from '../types';
import { inPatrolArea, routesForArea, reorderPoint, routePosition, usesRoute, type PatrolRoute, type SpawnGroup } from '../openZone';
import { TextField, NumberField, SelectField, Toggle } from './EditorFields';

type Options = string[][];

export function GuardGroups({ title, entities, points, content, areaId, editRoute, groups, change, scope }: {
  title: string; entities: Options; points: Options; groups: SpawnGroup[];
  content: TemplateContent; areaId: string; editRoute: (id: string) => void;
  change: (next: SpawnGroup[]) => void; scope: 'road' | 'post' | 'relief';
}) {
  const [current, choose] = useState(0);
  const index = Math.min(current, groups.length - 1);
  const group = groups[index];
  const update = (patch: Partial<SpawnGroup>) => change(groups.map((row, i) => i === index ? { ...row, ...patch } : row));
  const area = content.regions[areaId];
  const routes = routesForArea(content, areaId, group?.routeRef);
  const selected = routes.find(route => route.id === group?.routeRef);
  // Keep the existing selection visible when a designer moves the sector or a waypoint.
  const starts = area && !area.unplaced && (scope === 'road' || group?.sentry || group?.routeRef)
    ? points.filter(([id]) => !id || id === group?.regionRef || inPatrolArea(content.regions[id], area))
    : points;
  const modes = [
    ['', scope === 'road' ? '选择巡逻路线' : scope === 'relief' ? '追击后返回入口' : '机动守卫 · 脱战回岗'],
    ...(scope === 'post' ? [['$fixed', '固定观察哨 · 原地射击']] : []),
    ...routes.map(route => [route.id, (route.loop ? '环线' : '往返') + ' · ' + route.name])
  ];
  const total = groups.reduce((sum, row) => sum + row.count, 0);
  return <section className="guard-section"><h3>{title} · {total} 台</h3>
    {scope === 'relief' && <p>增援会直接追击玩家。若入口被建筑遮挡，可指定从入口向内的路线。遇敌时离开路线，脱战后按该路线巡逻。</p>}
    <div className="guard-list">
      {groups.map((unit, i) => {
        const mode = unit.sentry ? '固定哨' : scope === 'relief' ? unit.routeRef ? '绕行增援' : '增援' : unit.routeRef ? '巡逻' : '守卫';
        return <button key={i} type="button" aria-pressed={i === index} onClick={() => choose(i)}
          title={points.find(p=>p[0]===unit.regionRef)?.[1]}>
          <b>{String(i+1).padStart(2,'0')}</b><span>{entities.find(e=>e[0]===unit.entityRef)?.[1] || '未配置'}</span>
          <small>{mode}{unit.count > 1 ? ' ×'+unit.count : ''}</small></button>;
      })}
    </div>
    {group && <div className="zone-group">
      <SelectField label="敌人预设" options={entities} value={group.entityRef}
        onChange={entityRef => update({entityRef})}/>
      <SelectField label={scope==='relief'?'增援入口':'生成点'} options={starts} value={group.regionRef}
        onChange={regionRef => update({regionRef})}/>
      <SelectField label="行动方式" options={modes} value={group.sentry ? '$fixed' : group.routeRef || ''}
        onChange={v => update({sentry:v==='$fixed', routeRef:v==='$fixed'?'':v, count:v?1:group.count})}/>
      {selected && <button className="button small quiet" type="button" onClick={()=>editRoute(selected.id)}>
        编辑路线 · {selected.pointRefs.length} 个路径点</button>}
      <NumberField label="数量" value={group.count} min={1} max={32} disabled={!!group.routeRef || !!group.sentry}
        onChange={count => update({count})}/>
      <button type="button" className="button small quiet" onClick={() => {
        change(groups.filter((_,j) => j !== index)); choose(Math.max(0, index - 1));
      }}>移除第 {index+1} 组</button>
    </div>}
    <button className="button small" type="button" onClick={() => {
      choose(groups.length);
      change([...groups, {entityRef:group?.entityRef || '',regionRef:'',count:1}]);
    }}>＋ 添加{title}</button>
  </section>;
}

function RoutePlan({content, route}: {content:TemplateContent; route:PatrolRoute}) {
  const points = route.pointRefs.map((id, i) => ({id, n:i+1, point:content.regions[id]?.min}))
    .filter(p => !!routePosition(content, p.id));
  if (!points.length) return <p>在场景中点选地面，或从已有定位点添加路径。</p>;
  const xs = points.map(p => p.point.x), zs = points.map(p => p.point.z);
  const x = Math.min(...xs), z = Math.min(...zs);
  const width = Math.max(...xs) - x, depth = Math.max(...zs) - z;
  const scale = Math.min(530 / Math.max(width, 1), 146 / Math.max(depth, 1));
  const positions = points.map(p => ({ n:p.n, x:300+(p.point.x-x-width/2)*scale, y:97+(p.point.z-z-depth/2)*scale }));
  const path = (route.loop && positions.length>2 ? [...positions,positions[0]] : positions).map(p=>p.x+','+p.y).join(' ');
  return <svg className="route-plan" role="img" aria-label="巡逻路线俯视图" viewBox="0 0 600 194">
    <text x="17" y="23">北 ↑</text><polyline points={path} fill="none" stroke="currentColor" strokeWidth="2.5"/>
    {positions.map((p,i)=><g key={i} transform={'translate('+p.x+' '+p.y+')'}>
      <circle r="12" fill={i ? '#9fe0dd' : '#ffcf88'}/><text className="route-node" textAnchor="middle" y="4">{p.n}</text>
    </g>)}
  </svg>;
}

export function PatrolEditor({content, route, points, update, remove, draw, haveScene}: {
  content: TemplateContent; route: PatrolRoute; points: Options; update: (patch:Partial<PatrolRoute>)=>void;
  remove:()=>void; draw:()=>void; haveScene:boolean;
}) {
  const used = usesRoute(content.openZone!,route.id);
  const set = (pointRefs:string[]) => update({pointRefs});
  const refs = route.pointRefs;
  const [expanded, expand] = useState(-1);
  return <>
    <section>
      <TextField label="路线名称" value={route.name} maxLength={48} onChange={name=>update({name})}/>
      <SelectField label="行进方式" options={[['back','往返 · 到头折返'],['loop','环线 · 首尾相连']]}
        value={route.loop?'loop':'back'} onChange={v=>update({loop:v==='loop'})}/>
      <NumberField label="每点停留 (秒)" min={0} max={60} value={route.waitSeconds} onChange={waitSeconds=>update({waitSeconds})}/>
      <RoutePlan content={content} route={route}/>
      <p>{used} 个编组使用 · {route.loop?'环线至少 3 点':'往返至少 2 点'} · 所有路径点都要在对应防区内。</p>
      <button type="button" disabled={!haveScene} className="button primary" onClick={draw}>在场景中连续放置路径点</button>
      {!haveScene && <p>场景加载完成后可在地面选点。</p>}
    </section>
    <section><h3>路径点 · {refs.length} / 64</h3>
      {refs.map((ref,i) => <div key={i} className="route-stop">
        <span>{String(i+1).padStart(2,'0')}</span>
        <button type="button" className="button quiet" onClick={()=>expand(expanded===i ? -1:i)}>
          {content.regions[ref]?.displayName || '选择定位点'}　{routePosition(content,ref)}</button>
        <button type="button" className="button small" disabled={!i} aria-label={'上移路径点 '+(i+1)}
          onClick={()=>{set(reorderPoint(refs,i,-1));expand(-1)}}>↑</button>
        <button type="button" className="button small" disabled={i===refs.length-1} aria-label={'下移路径点 '+(i+1)}
          onClick={()=>{set(reorderPoint(refs,i,1));expand(-1)}}>↓</button>
        <button type="button" className="button small quiet" onClick={()=>{set(refs.filter((_,j)=>j!==i));expand(-1)}}>移除</button>
        {(expanded===i || !ref) && <SelectField label={'定位点 '+(i+1)} value={ref} options={points}
          onChange={id=>{set(refs.map((old,j)=>i===j?id:old));expand(-1)}}/>}
      </div>)}
      <button type="button" className="button small" disabled={refs.length>=64} onClick={()=>{expand(refs.length);set([...refs,''])}}>＋ 添加已有定位点</button>
    </section>
    <button type="button" className="button zone-remove" onClick={remove} disabled={used>0}>
      {used?'请先解除编组的路线绑定':'删除路线'}</button>
  </>;
}
