import type { TemplateContent } from '../types';
import { boxKinds, type BoxKind, type BoxPool, type OpenZone, type Outpost, type RoadPatrol } from '../openZone';
import { GuardGroups, PatrolEditor } from './PatrolEditor';
import { TextField, NumberField, SelectField, Toggle } from './EditorFields';
import { RewardList } from './RewardEditor';
import './openZone.css';

type Options = string[][];
type Change = (edit: (draft: TemplateContent) => void) => void;
type Target = { kind: 'base' | 'post' | 'box' | 'route' | 'road'; id: string };
export type ZoneTarget = Target;

export function ZoneOutline({ zone, search, target, select }: {
  zone: OpenZone; search: string; target: Target; select: (target: Target) => void;
}) {
  function row(kind: Target['kind'], id: string, name: string, meta: string) {
    if (kind !== 'base' && !(name + ' ' + id + ' ' + meta).toLowerCase().includes(search.trim().toLowerCase())) return null;
    return <button type="button" key={kind + id} className={'tree-row zone-row' + (target.kind === kind && target.id === id ? ' active' : '')}
      onClick={() => select({kind, id})}><span className="tree-name">{name}</span><span className="row-meta">{meta}</span></button>;
  }
  return <>
    {row('base', '', '入场和撤离', zone.extractionRefs.length + ' 处')}
    <div className="tree-group-title">据点<span className="count">{zone.outposts.length}</span></div>
    {zone.outposts.map(p => row('post', p.id, p.name || p.id, p.reinforcementChance + '% 增援'))}
    <div className="tree-group-title">道路巡逻队<span className="count">{zone.roadPatrols?.length ?? 0}</span></div>
    {zone.roadPatrols?.map(team => row('road',team.id,team.name || team.id, team.members.length+' 台'))}
    <div className="tree-group-title">巡逻路线<span className="count">{zone.patrolRoutes?.length ?? 0}</span></div>
    {zone.patrolRoutes?.map(route => row('route',route.id,route.name || route.id,(route.loop?'环线':'往返')+' · '+route.pointRefs.length+' 点'))}
    <div className="tree-group-title">箱池<span className="count">{zone.boxes.length}</span></div>
    {zone.boxes.map((box, index) => row('box', box.id, boxKinds[box.kind] + ' ' + (index + 1),
      zone.outposts.find(p => p.id === box.outpostId)?.name || '抽 ' + box.drawCount))}
  </>;
}

function ReferenceList({ label, options, values, onChange }: {
  label: string; options: Options; values: string[]; onChange: (values: string[]) => void;
}) {
  return <div className="zone-refs">
    {values.map((ref, i) => <div key={i}>
      <SelectField label={label + ' ' + (i + 1)} options={options} value={ref}
        onChange={next => onChange(values.map((v, j) => j === i ? next : v))} />
      <button type="button" className="button small quiet" onClick={() => onChange(values.filter((_, j) => i !== j))}>移除</button>
    </div>)}
    <button className="button small" type="button" onClick={() => onChange([...values, ''])}>＋ 添加{label}</button>
  </div>;
}

export function ZoneWorkspace({ content, target, readOnly, change, select, draw, haveScene }: {
  draw: (id:string)=>void; haveScene:boolean;
  content: TemplateContent; target: Target; readOnly: boolean; change: Change; select: (target: Target) => void;
}) {
  const zone = content.openZone!;
  const pi = target.kind === 'post' ? zone.outposts.findIndex(p => p.id === target.id) : -1;
  const bi = target.kind === 'box' ? zone.boxes.findIndex(b => b.id === target.id) : -1;
  const post = zone.outposts[pi], box = zone.boxes[bi];
  const routes = zone.patrolRoutes ?? [];
  const ri = target.kind === 'route' ? routes.findIndex(r=>r.id===target.id) : -1;
  const ti = target.kind === 'road' ? (zone.roadPatrols ?? []).findIndex(t=>t.id===target.id) : -1;
  const route = routes[ri], team = zone.roadPatrols?.[ti];
  const edit = (action: (z: OpenZone) => void) => { if (!readOnly) change(draft => action(draft.openZone!)); };
  const updateTeam = (patch: Partial<RoadPatrol>) => edit(z=>Object.assign(z.roadPatrols![ti],patch));
  const updatePost = (patch: Partial<Outpost>) => edit(z => Object.assign(z.outposts[pi], patch));
  const updateBox = (patch: Partial<BoxPool>) => edit(z => Object.assign(z.boxes[bi], patch));
  const options = (type: 'POINT' | 'VOLUME') => [
    ['', type === 'POINT' ? '选择定位点' : '选择体积区域'],
    ...Object.entries(content.regions).filter(([id,r]) => id !== 'template_bounds' && r.type === type && !r.unplaced)
      .map(([id,r]) => [id, (r.displayName || id) + ' · ' + id])
  ];
  const points = options('POINT'), volumes = options('VOLUME');
  const entities = [['', '选择预设'], ...Object.entries(content.entityPresets).map(([id,p]) => [id, p.displayName || id])];
  const linked = post && zone.boxes.some(b => b.outpostId === post.id);
  const patrol = {
    content, areaId: post?.regionRef ?? team?.regionRef ?? '',
    editRoute: (id: string) => select({ kind: 'route', id })
  };
  return <div className="zone-workspace"><fieldset disabled={readOnly}>
    <header><span>单人开放战区</span><h2>{route ? route.name || '巡逻路线' : team ? team.name || '道路巡逻队' : post ? post.name || '新据点' : box ? boxKinds[box.kind] : '入场和撤离'}</h2>
      <p>{route ? '机器人按路径点顺序巡逻，收到警报后追击，解除警报后就近归队。' :
          team ? '进入警戒区域后生成一次。独立报警，不计入据点清理和奖励。' :
          post ? '16 格内看见玩家，全防区响应。玩家离开防区边界 24 格后脱战。完成目标并清理守军后判定增援。'
        : box ? '开局从候选位置随机抽取，重复交互和断线不会刷新。'
        : '可自由决定据点顺序。零据点也能撤回，至少攻下一处并撤离才记通关。'}</p>
    </header>
    {route ? <PatrolEditor key={route.id} content={content} route={route} points={points} haveScene={haveScene}
      draw={()=>draw(route.id)} update={patch=>edit(z=>Object.assign(z.patrolRoutes![ri],patch))}
      remove={()=>{ edit(z=>z.patrolRoutes!.splice(ri,1));select({kind:'base',id:''});}}/>
    : team ? <>
      <section><h3>道路防区</h3>
        <TextField label="小队名称" value={team.name} maxLength={48} onChange={name=>updateTeam({name})}/>
        <SelectField label="警戒区域" value={team.regionRef} options={volumes} onChange={regionRef=>updateTeam({regionRef})}/>
      </section>
      <GuardGroups key={team.id} {...patrol} title="巡逻队员" entities={entities} points={points} groups={team.members}
        scope="road" change={members=>updateTeam({members})}/>
      <button className="button zone-remove" type="button" onClick={()=>{edit(z=>z.roadPatrols!.splice(ti,1));select({kind:'base',id:''});}}>删除巡逻队</button>
    </> : post ? <>
      <section><h3>攻占条件</h3>
        <TextField label="据点名称" value={post.name} maxLength={48} onChange={name => updatePost({name})}/>
        <SelectField label="激活区域" value={post.regionRef} options={volumes} onChange={regionRef => updatePost({regionRef})}/>
        <SelectField label="占领点" value={post.objectiveRef} options={[['', '只需清理守军'], ...points.slice(1)]}
          onChange={objectiveRef => updatePost({objectiveRef})}/>
      </section>
      <GuardGroups key={'guards/'+post.id} scope="post" {...patrol} title="守军" groups={post.guards} entities={entities} points={points} change={guards => updatePost({guards})}/>
      <section><h3>增援判定</h3>
        <p>同一轮增援共用一次概率判定。请为每扇门分别设置入口。</p>
        <NumberField label="触发概率 (%)" value={post.reinforcementChance} min={0} max={100} onChange={reinforcementChance => updatePost({reinforcementChance})}/>
        <NumberField label="预告秒数" value={post.reinforcementDelaySeconds} min={0} max={300} onChange={reinforcementDelaySeconds => updatePost({reinforcementDelaySeconds})}/>
      </section>
      <GuardGroups key={'wave/'+post.id} scope="relief" {...patrol} title="增援" groups={post.reinforcements} entities={entities} points={points} change={reinforcements => updatePost({reinforcements})}/>
      <section><h3>已保全 · 攻占后保留</h3>
        <RewardList entries={post.securedRewards} onChange={securedRewards => updatePost({securedRewards})}/></section>
      <section><h3>增援追加 · 随据点箱撤出</h3>
        <RewardList entries={post.bonusRewards} onChange={bonusRewards => updatePost({bonusRewards})}/></section>
      <button className="button zone-remove" disabled={linked} onClick={() => {
        edit(z => z.outposts.splice(pi, 1)); select({kind:'base',id:''});
      }}>{linked ? '请先解除据点箱绑定' : '删除据点'}</button>
    </> : box ? <>
      <section><h3>解锁条件</h3>
        <SelectField label="箱池类型" options={Object.entries(boxKinds)} value={box.kind}
          onChange={value => updateBox({kind:value as BoxKind, outpostId:'', drawCount:value === 'OUTPOST' ? 1 : box.drawCount})}/>
        {box.kind === 'OUTPOST' && <SelectField label="所属据点" value={box.outpostId}
          options={[['','请选择'], ...zone.outposts.map(p => [p.id, p.name || p.id])]} onChange={outpostId => updateBox({outpostId})}/>}
        <NumberField label="抽取数量" min={1} max={128} disabled={box.kind === 'OUTPOST'} value={box.drawCount} onChange={drawCount => updateBox({drawCount})}/>
      </section>
      <section><h3>候选位置</h3><ReferenceList label="位置" options={points} values={box.pointRefs} onChange={pointRefs => updateBox({pointRefs})}/></section>
      <section><h3>{box.kind === 'SUPPLY' ? '仅局内补给' : '待撤出 · 成功撤离后获得'}</h3>
        <p>箱池 ID · {box.id}</p>
        {box.kind === 'EXPLORE' && <p>通用模板的旧版实体碎片每人每局最多获得 2 枚。独立掉落由服务器配置。</p>}
        <p>使用独立掉落的副本，请先发布箱位，再点顶部「掉落配置」按难度设置。下方模板奖励仅供通用副本使用。</p>
        {box.kind === 'SUPPLY' && <p>{box.rewards.length ? '请移除永久奖励后再发布。' : '医疗包、电池与补弹仅在本局使用。'}</p>}
        {(box.kind !== 'SUPPLY' || box.rewards.length > 0) && <details>
          <summary>通用模板奖励 · {box.rewards.length} 项</summary>
          <RewardList entries={box.rewards} onChange={rewards => updateBox({rewards})}/>
        </details>}
      </section>
      <button className="button zone-remove" onClick={() => { edit(z => z.boxes.splice(bi,1)); select({kind:'base',id:''}); }}>删除箱池</button>
    </> : <>
      <section><h3>出击</h3>
        <SelectField label="出生点" value={content.taskGraph?.start?.spawnPointRef || ''} options={points}
          onChange={spawnPointRef => change(d => { d.taskGraph!.start = {spawnPointRef}; })}/>
        <Toggle label="沙尘暴 · 48 格能见度" checked={!!zone.denseSandstorm} onChange={value=>edit(z=>{z.denseSandstorm=value;})}/>
        <p>守军在 16 格内看见玩家时通知同区队友。接警后按武器射程交战，玩家离开防区超过 24 格后守军回岗。</p>
        <p>单人出击，携带 3 个医疗包、4 块护盾电池和 2 枚手雷。自救次数在副本属性中设置。</p>
      </section>
      <section><h3>撤离</h3>
        <NumberField label="连续停留秒数" min={1} max={60} value={zone.extractionSeconds}
          onChange={value => edit(z => {z.extractionSeconds = value;})}/>
        <ReferenceList label="撤离区" options={volumes} values={zone.extractionRefs} onChange={refs => edit(z => {z.extractionRefs = refs;})}/>
        <p>玩家在区域内潜行即可开始撤离。离开区域、倒地或断线会取消读条。行动超时只保留已保全奖励。</p>
      </section>
      <section><h3>本局配置</h3>
        <p>{zone.outposts.length} 个据点 · {zone.roadPatrols?.length ?? 0} 支路巡 · {routes.length} 条路线 · {zone.boxes.reduce((sum, b) => sum + b.drawCount, 0)} 个箱子 · {zone.extractionRefs.length} 个撤离区</p>
        <p>切换到场景可放置定位点、体积区域和敌人预设。添加据点后，再为它配置一个据点箱。</p>
      </section>
    </>}
  </fieldset></div>;
}
