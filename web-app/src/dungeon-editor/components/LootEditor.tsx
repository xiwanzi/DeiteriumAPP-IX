import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { groups, inherited, lootError, percentage, selectLoot, type Drop, type LootEdit, type LootView, type Scope } from '../loot';
import { boxKinds } from '../openZone';
import { useRewardItemPreviews } from '../useRewardItemPreviews';
import { EditorDialog } from './EditorDialog';
import { ZoneLootBase, baseError } from './ZoneLootBase';
import { RewardItemIcon, rewardItemName } from './RewardItemPicker';
import { RewardList } from './RewardEditor';
import type { ZoneTarget } from './ZoneWorkspace';
import './lootEditor.css';

type Props = {template:string;name:string;target:ZoneTarget;close:()=>void;baseRewards?:()=>void};
const supplies:Record<string,string> = {MEDKIT:'医疗包',BATTERY:'护盾电池',AMMO:'补弹次数'};

function previewStack(data:LootView, id:string) {
  const component = data.catalog['枪械']?.includes(id) ? 'GunId' : data.catalog['配件']?.includes(id) ? 'AttachmentId' : '';
  if (!component) return {itemId:id,stackData:''};
  const itemId = component==='GunId' ? 'tacz:modern_kinetic_gun' : 'tacz:attachment';
  return {itemId,stackData:`{id:"${itemId}",count:1,components:{"minecraft:custom_data":{${component}:${JSON.stringify(id)}}}}`};
}

function initial(data:LootView, template:string, target:ZoneTarget):Scope {
  const box = target.kind==='box' ? data.boxes.find(b=>b.id===target.id) : undefined;
  const post = target.kind==='post' ? data.posts.find(p=>p.id===target.id)?.id : box?.post;
  return {template,difficulty:data.tiers[0].name,post:post??'',box:box?.id??'',point:''};
}

export function LootEditor({template,name,target,close,baseRewards}:Props) {
  const [data,setData] = useState<LootView>();
  const [edit,setEdit] = useState<LootEdit>();
  const [busy,setBusy] = useState(true);
  const [error,setError] = useState('');
  const [conflict,setConflict] = useState(false);
  const [scoreOnly,setScoreOnly] = useState(false);
  const [message,setMessage] = useState('');
  const [base,setBase]=useState<LootView['base']>();
  const [postKey,setPostKey]=useState(target.kind==='post'?target.id:'');
  const scope = edit?.rule.scope;
  const dirty = base ? JSON.stringify(base)!==JSON.stringify(data?.base) : Boolean(data && edit && scope && (edit.inherit
    ? !selectLoot(data,scope).inherit
    : JSON.stringify(edit)!==JSON.stringify(selectLoot(data,scope))));
  const invalid = base ? baseError(base) : data && edit ? lootError(data,edit) : '';
  const discard = () => !dirty || window.confirm('当前范围有未保存的掉落修改。放弃这些修改吗？');

  async function load(change?:LootEdit, signal?:AbortSignal,baseChange?:LootView['base']) {
    setBusy(true);setError('');setMessage('');
    try {
      const result = baseChange&&data?await api.saveLootBase(template,data.version,baseChange):await api.dungeonLoot(template,change,signal);
      if (signal?.aborted) return;
      setScoreOnly(!!result.scoreOnly);
      if (result.scoreOnly){setData(undefined);setEdit(undefined);return;}
      const next = scope && !lootError(result,{...edit!,inherit:true}) ? scope : initial(result,template,target);
      setData(result);setEdit(selectLoot(result,next));setConflict(false);
      setBase(baseChange?structuredClone(result.base):undefined);
      if (change||baseChange) setMessage('已保存，新入场生效。已预留的物品保持原结果。');
    } catch (e) {
      if (signal?.aborted) return;
      if (e instanceof ApiError && e.status===409) setConflict(true);
      setError(e instanceof Error?e.message:'读取副本掉落失败');
    } finally { if (!signal?.aborted) setBusy(false); }
  }
  useEffect(()=>{
    const controller = new AbortController();
    void load(undefined,controller.signal);
    return ()=>controller.abort();
  },[template]);
  useEffect(()=>{
    if (!dirty) return;
    const warn = (event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true;};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty]);

  function navigate(change:Partial<Scope>) {
    if (!scope || !data || !discard()) return;
    setEdit(selectLoot(data,{...scope,...change}));setMessage('');
    if (!conflict) setError('');
  }
  const save = ()=>{
    if (!edit || busy || conflict || invalid || !dirty) return;
    if(base){void load(undefined,undefined,base);return;}
    if (edit.inherit && !window.confirm('移除当前范围的单独配置，恢复继承上级？')) return;
    if (!edit.inherit && edit.rule.mode==='REPLACE' && !edit.rule.entries.some(row=>row.chance>0)
      && !edit.rule.rewards?.some(row=>row.chance>0)
      && !window.confirm('本层将清空继承掉落。确定保存？')) return;
    void load(edit.inherit ? {...edit,rule:{...edit.rule,entries:[],rewards:undefined}} : edit);
  };
  if(scoreOnly)return <EditorDialog title="无尽挑战" context={name} onClose={close}>
    <div className="loot-empty">本副本按完整守住的轮数计分，没有通关物品。波次、时限和复活次数可在「战斗配置」中调整。</div>
  </EditorDialog>;
  return <EditorDialog title="掉落配置" context={name+'  /  已发布地图'} className="loot-editor"
    onClose={()=>{if(discard()) close();}} dismissible={!busy} action={busy?'处理中…':base?'保存基础掉落':'保存当前范围'}
    onApply={save} disabled={!dirty||busy||!!invalid||conflict}
    footer={<div className="loot-status">
      <button className="button quiet" disabled={busy} onClick={()=>{if(discard())void load();}}>重新读取</button>
      <span role="status" className={error||invalid?'bad':''}>{error||invalid||message||
        (dirty?'有未保存的修改':'独立保存，不发布地图。新入场生效。')}</span>
    </div>}>
    {data && edit && scope ? <fieldset disabled={busy} className="loot-layout">
      <aside>
        {!data.wave&&<div className="loot-tabs ce-part-tabs">
          <button type="button" aria-pressed={!base} onClick={()=>{if(base&&discard())setBase(undefined);}}>分层规则</button>
          <button type="button" aria-pressed={!!base} onClick={()=>{if(!base&&discard()){
            setBase(structuredClone(data.base));setEdit(selectLoot(data,scope));setMessage('');
          }}}>基础掉落</button>
        </div>}
        {data.machine&&baseRewards&&<button type="button" className="button" onClick={()=>{if(discard())baseRewards();}}>编辑保底与随机池 ↗</button>}
        <h3>难度</h3>
        <div className="loot-tiers">{data.tiers.map(t=><button type="button" key={t.name}
          aria-pressed={t.name===scope.difficulty} onClick={()=>{if(t.name===scope.difficulty)return;
            if(base)setEdit(selectLoot(data,{...scope,difficulty:t.name}));else navigate({difficulty:t.name});
          }}>
          {t.name}<small>Lv.{t.level}</small></button>)}</div>
        {!data.wave && !base && <>
          <label>据点<select value={scope.post} onChange={e=>navigate({post:e.target.value,box:'',point:''})}>
            <option value="">全区默认 / 自由箱</option>
            {data.posts.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
          </select></label>
          <label>箱池<select value={scope.box} onChange={e=>navigate({box:e.target.value,point:''})}>
            <option value="">{scope.post?'据点默认':'难度默认'}</option>
            {data.boxes.filter(b=>b.post===scope.post).map(b=>
              <option key={b.id} value={b.id}>{boxKinds[b.kind]} · {b.id}</option>)}
          </select></label>
          {scope.box && <label>具体箱位<select value={scope.point} onChange={e=>navigate({point:e.target.value})}>
            <option value="">全部候选点</option>
            {data.boxes.find(b=>b.id===scope.box)?.points.map(id=><option key={id}>{id}</option>)}
          </select></label>}
          <p>从难度、据点、箱池到箱位依次生效。探索箱与补给箱在全区下选择。新增箱位请先发布地图。</p>
        </>}
        {data.wave && <p>每个难度单独设置通关掉落。保留实战经验和原交付方式。</p>}
        <small>配置版本 · {data.version.slice(0,10)}</small>
      </aside>
      {base?<ZoneLootBase key={scope.difficulty} view={data} base={base} tier={scope.difficulty} post={postKey} setPost={setPostKey}
        update={fn=>{const next=structuredClone(base);fn(next);setBase(next);setMessage('');if(!conflict)setError('');}}/>
        :<LootRows key={JSON.stringify(scope)} data={data} edit={edit} update={next=>{
        setEdit(next);setMessage('');if(!conflict)setError('');
      }}/>}
    </fieldset> : <div className="loot-empty">{busy?'正在读取服务器掉落…':'暂时无法读取。请检查游戏节点和已发布的副本。'}</div>}
  </EditorDialog>;
}

export function LootRows({data,edit,update}:{data:LootView;edit:LootEdit;update:(edit:LootEdit)=>void}) {
  const [search,setSearch] = useState('');
  const [group,setGroup] = useState('');
  const {scope,entries,mode} = edit.rule;
  const box = data.boxes.find(b=>b.id===scope.box);
  const supply = box?.kind==='SUPPLY';
  const options = groups(data,scope);
  const selected = options.find(([name])=>name===group)??options[0];
  const parent = inherited(data,scope);
  const showing = edit.inherit?'INHERIT':mode;
  const previews = useRewardItemPreviews(data.catalog['材料与经验卡'].concat(
    entries.map(e=>e.id),parent.rows.map(e=>e.id),selected?.[1]??[]
  ).filter(id=>id.includes(':')).map(id=>previewStack(data,id)));
  const name = (id:string)=>{
    if (supplies[id]) return supplies[id];
    if (data.catalog['战区资产']?.includes(id)) return '战区点数';
    const stack = previewStack(data,id);
    const label = rewardItemName(stack,previews(stack));
    return label!==stack.itemId ? label : id;
  };
  const add = (row:Drop)=>{
    if (entries.some(r=>r.id===row.id) && !edit.inherit) return;
    update({...edit,inherit:false,rule:{...edit.rule,mode:edit.inherit?'MERGE':mode,
      entries:[...(edit.inherit?[]:entries),row]}});
  };
  const setRows = (rows:Drop[])=>update({...edit,rule:{...edit.rule,entries:rows}});
  const at = (index:number,patch:Partial<Drop>)=>setRows(entries.map((r,i)=>i===index?{...r,...patch}:r));
  const path = [scope.difficulty,data.posts.find(p=>p.id===scope.post)?.name,box?.id,scope.point].filter(Boolean).join(' / ');
  const query = search.trim().toLowerCase();
  const candidates = selected[1].filter(id=>(name(id)+' '+id).toLowerCase().includes(query));
  const tier = data.base.tiers[scope.difficulty];
  const post = tier.loot[scope.post];
  const index = data.tiers.findIndex(t=>t.name===scope.difficulty);
  const payout = data.base.arena.rewardsByTier[index];
  const machine = data.payouts?.[index];
  const samples:Drop[] = [];
  if (parent.base) {
    if(machine) {
      const items=[data.basicCard,data.advancedCard,'deuterium_materials:blue_iron_ore','deuterium_materials:weapon_exp_module',
        'deuterium_materials:weapon_inspector','deuterium_materials:advanced_promotion_material'];
      [machine.basic,machine.advanced,machine.ore,machine.modules,machine.inspectors,machine.promotions].forEach((count,i)=>{
        if(count)samples.push({id:items[i],count,chance:1});
      });
      samples.push(...machine.extra);
    } else if (data.wave) {
      const fixed = {...payout.items,[data.basicCard]:data.base.arena.cards[index],[data.advancedCard]:payout.advanced};
      for (const [id,count] of Object.entries(fixed)) if (count) samples.push({id,count,chance:1});
    } else if (post) {
      for (const [id,units] of Object.entries(post.halves)) if (units) samples.push({id,count:units/2,chance:1});
    }
  }
  const baseRows = [...samples.filter(e=>!parent.rows.some(r=>r.id===e.id)),...parent.rows];
  return <section className="loot-content">
    <h3>{path} · {data.wave?'通关奖励':supply?'局内补给':'箱内掉落'}</h3>
    <div className="loot-tabs">
      {([['INHERIT','继承上级'],['MERGE','单项调整'],['REPLACE','整表替换']] as const).map(([id,label])=>
        <button key={id} type="button" aria-pressed={id===showing} onClick={()=>update({...edit,inherit:id==='INHERIT',
          rule:{...edit.rule,mode:id==='INHERIT'?mode:id}})}>{label}</button>)}
    </div>
    <p>{edit.inherit?'本层不单独配置。保存后移除本层规则，保留上级与下级。':
      mode==='REPLACE'?'仅抽取下表物品，本层不再使用上级掉落和保底。':'同 ID 替换上级与基础掉落。概率设为 0 可禁用该物品，其他规则保留。'}
      {supply?' 仅局内使用，补弹按次数计。':' 各行独立抽取，概率无需相加为 100%。'}</p>
    {!supply&&<div className="loot-advanced">
      <h4>独立奖励与掉落池</h4>
      <p>从创造物品栏、在线玩家背包或完整物品数据选择样品。每个奖励单独结算，同一物品可有不同组件。
        {showing==='REPLACE'?'本层仅发放下方配置。':'与继承的奖励叠加，修改同一型号的基础数量请用下方单项调整。'}</p>
      <RewardList entries={edit.inherit?[]:edit.rule.rewards??[]} onChange={rows=>update({...edit,inherit:false,
        rule:{...edit.rule,mode:edit.inherit?'MERGE':mode,entries:edit.inherit?[]:entries,rewards:rows.length?rows:undefined}})}/>
      {parent.rewards?.length&&showing!=='REPLACE'?<p>另有上级独立奖励 {parent.rewards.length} 项，随当前范围一起结算。</p>:null}
    </div>}
    {!edit.inherit && <div className="loot-table">
      <div className="loot-line labels"><span>物品</span><span>数量</span><span>概率 %</span><span/></div>
      {entries.map((row,i)=>{
        const stack = previewStack(data,row.id);
        return <div key={row.id} className="loot-line">
          <div className="loot-id">{row.id.includes(':')&&<RewardItemIcon stack={stack} preview={previews(stack)}/>}
            <div><strong>{name(row.id)}</strong><small>{row.id}</small></div></div>
          <input type="number" min={1} max={supply?data.maxSupply:data.maxCount} step={1} aria-label={name(row.id)+' 数量'}
            value={Number.isFinite(row.count)?row.count:''} onChange={e=>at(i,{count:e.target.valueAsNumber})}/>
          <input type="number" min={0} max={100} step="any" aria-label={name(row.id)+' 概率'}
            value={percentage(row.chance)} onChange={e=>at(i,{chance:e.target.valueAsNumber/100})}/>
          <button type="button" className="loot-remove" aria-label={'移除 '+name(row.id)}
            onClick={()=>setRows(entries.filter((_,n)=>n!==i))}>移除</button>
        </div>;
      })}
      {!entries.length && <p>尚未添加物品。</p>}
    </div>}
    <div className="loot-source">
      <h4>上级配置 {showing==='REPLACE'?'· 本层已停用':''}</h4>
      {parent.base && (supply ? <p>按当前出战配装提供局内补给。</p> : machine ?
        <p>核心 {percentage(machine.coreChance)}%　枪械 {percentage(machine.gunChance)}%　配件 {percentage(machine.accessoryChance)}%。
          单独添加的具体型号将移出随机池，设置 0% 即可禁用。</p> : data.wave ?
        <p>实战经验 {payout.practice}　轮换 {payout.rotation.map(id=>id?name(id):'无').join(' / ')||'无'}</p> :
        <p>{box?.kind!=='EXPLORE'&&<>据点枪械 {percentage(tier.gunChance)}%　配件 {percentage(tier.accessoryChance)}%　
          每 {data.base.boxes} 箱保底 {tier.gunEnds.length} 把枪、共 {tier.points} 战区点数。<br/></>}
          经验卡 {percentage(data.base.weaponCard)}%　{post?'材料按每箱均值展示。':'选择据点可查看材料。'}
          {post?.extra&&<> {name(post.extra)} 每 {post.period} 箱额外 {post.amount} 件。</>}</p>)}
      <div className="loot-chips">{baseRows.map(r=><button key={r.id} type="button"
        disabled={!edit.inherit && entries.some(e=>e.id===r.id)} title="点击后单独调整，半件均值向上取整"
        onClick={()=>add({...r,count:Math.ceil(r.count)})}>{name(r.id)} ×{r.count} {r.chance!==1?percentage(r.chance)+'%':''}</button>)}</div>
    </div>
    <h4>添加物品</h4>
    <div className="loot-search">
      <select aria-label="物品分类" value={selected[0]} onChange={e=>{setGroup(e.target.value);setSearch('');}}>
        {options.map(([label,ids])=><option key={label} value={label}>{label} ({ids.length})</option>)}
      </select>
      <input type="search" placeholder="按名称或 ID 搜索" value={search} onChange={e=>setSearch(e.target.value)}/>
    </div>
    <div className="loot-choices">
      {candidates.map(id=><button type="button" key={id} title={id}
        disabled={!edit.inherit && (entries.length>=data.maxEntries || entries.some(r=>r.id===id))}
        onClick={()=>add({id,count:1,chance:1})}><span>＋</span>
        {id.includes(':')&&<RewardItemIcon stack={previewStack(data,id)} preview={previews(previewStack(data,id))}/>}
        <div>{name(id)}<small>{id}</small></div></button>)}
      {!candidates.length&&<p>未找到匹配物品</p>}
    </div>
  </section>;
}
