import React, { useEffect, useRef, useState } from "react";
import { CarFront, ChevronLeft, ChevronRight, Clock3, Copy, History, KeyRound, MapPin, RefreshCw, Search, SlidersHorizontal, Warehouse } from "lucide-react";
import { Button, Empty, Modal, PageHead } from "./components.jsx";
import "./vehicles.css";

const base = "/api/v1/admin/vehicles";
const states = { parked: "已停稳", busy: "使用中", stored: "已入库", unloaded: "未加载", missing: "待核查", unknown: "待同步" };
const actions = { pack:"远程收车", key:"补发钥匙", tune:"修改调校", review:"完成人工核验",cancel:"取消预约收车" };
const events = { ...actions, registered:"建立档案", delivered:"新车交付", issued:"签发交付卡", packed:"车辆入库", returned:"取车出库", repair:"整车修复", plate:"变更车牌", wreck:"碰撞抛锚", recovered:"保护性入库", changed:"档案更新", missing:"异常移除" };
const stages = { WAIT_LOAD:"等候区块加载", CANCELLED:"已取消", QUEUED:"等待节点", CLAIMED:"等待回执", VERIFY:"待人工核实", REVIEWED:"已人工核实", FAILED:"执行失败", EXPIRED:"已过期", DONE:"已完成" };
const dimensions = { "minecraft:overworld":"主世界", "minecraft:the_nether":"下界", "minecraft:the_end":"末地" };
const route = v => [base,v.node,v.world,v.id].join("/");
const time = ms => ms ? new Date(ms).toLocaleString("zh-CN",{hour12:false}) : "暂无记录";
const coordinates = v => [v.x,v.y,v.z].join("  ");
const rawValue = (car,c) => car.values?.[c.key] ?? c.base;
const number = v => typeof v==="number" ? Number(v.toPrecision(8)) : v;
function Plate({value}) {
  return <span className="vf-plate"><span aria-hidden="true">✦</span>{value}</span>;
}
function Pager({page,move,more}) {
  if(!more&&!page)return null;
  return <div className="vf-pager"><Button secondary aria-label="上一页" disabled={!page} onClick={()=>move(page-1)}><ChevronLeft size={16}/></Button>第 {page+1} 页<Button secondary aria-label="下一页" disabled={!more} onClick={()=>move(page+1)}><ChevronRight size={16}/></Button></div>;
}

export default function VehicleManagement({client}) {
  const [q,setQ]=useState(""), [state,setState]=useState(""), [page,setPage]=useState(0);
  const [result,setResult]=useState(null), [selection,select]=useState(""), [error,fail]=useState("");
  const [nonce,refresh]=useState(0), [busy,setBusy]=useState(false);
  useEffect(()=>{
    const ac=new AbortController();
    const timer=setTimeout(async()=>{
      setBusy(true);fail("");
      try {
        const {data}=await client.request(base+"?"+new URLSearchParams({q:q.trim(),state,offset:page*30}),{signal:ac.signal});
        if(ac.signal.aborted)return;
        setResult(data);
        select(prev=>data.items.some(v=>route(v)===prev)?prev:data.items[0]?route(data.items[0]):"");
      }catch(e){if(!ac.signal.aborted)fail(e.message);}
      finally{if(!ac.signal.aborted)setBusy(false);}
    },q?300:0);
    return ()=>{clearTimeout(timer);ac.abort();};
  },[client,q,state,page,nonce]);
  return <section className="vf-work">
    <PageHead eyebrow="Deuterium IX" title="车辆管理" subtitle="按车主、车牌或车型查找车辆，核对位置与操作记录。">
      <Button secondary onClick={()=>refresh(nonce+1)} disabled={busy}><RefreshCw size={16}/> 刷新档案</Button>
    </PageHead>
    <div className="vf-filter"><label><Search size={17}/><input aria-label="搜索车辆" placeholder="玩家名、车牌、车型或 UUID" maxLength={100} value={q} onChange={e=>{setQ(e.target.value);setPage(0);}}/></label>
      <select aria-label="车辆状态" value={state} onChange={e=>{setState(e.target.value);setPage(0);}}><option value="">全部状态</option>{Object.entries(states).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></div>
    {error?<div className="vf-note" role="alert">{error}</div>:!result?<div role="status">正在读取车辆档案…</div>:!result.items.length?<Empty title="没有匹配的车辆" text={q||state?"换个关键词或状态再查一次。":"节点首次连接后，这里会显示已同步的车辆。"}>{page>0&&<Button onClick={()=>setPage(0)}>回到首页</Button>}</Empty>:
    <div className="vf-grid">
      <aside className="vf-list"><div className="vf-section"><CarFront size={17}/>车辆档案 <small>本页 {result.items.length} 辆</small></div>
      <div className="vf-rows">{result.items.map(v=><button type="button" className="vf-row" key={route(v)} aria-current={route(v)===selection?"true":undefined} onClick={()=>select(route(v))}>
        <span><b>{v.label}</b><small>{v.player||"未登记车主"} · {v.node}</small></span>
        <span><Plate value={v.plate}/><small>{v.pending?"操作待确认":states[v.state]}</small></span>
      </button>)}</div><Pager page={page} move={setPage} more={result.hasMore}/></aside>
      {selection&&<VehicleDetail key={selection} path={selection} nonce={nonce} client={client} refresh={()=>refresh(n=>n+1)}/>}
    </div>}
  </section>;
}

function VehicleDetail({path,client,nonce,refresh}) {
  const [page,setPage]=useState(0), [tab,setTab]=useState("history"), [reload,load]=useState(0);
  const [data,setData]=useState(null), [clock,setClock]=useState(0), [filter,search]=useState(""), [category,group]=useState("");
  const [draft,setDraft]=useState({}), [dialog,open]=useState(null), [reason,explain]=useState(""), [posting,send]=useState(false);
  const [error,fail]=useState(""), [warning,warn]=useState(""), [more,hasMore]=useState(false), [notice,inform]=useState("");
  const actionRef=useRef(false), watched=useRef("");
  const refreshList=useRef(refresh);
  refreshList.current=refresh;
  useEffect(()=>{
    const ac=new AbortController();
    let poll;
    async function read(){
      try{
        const {data:response}=await client.request(path+"?offset="+page*30,{signal:ac.signal});
        if(ac.signal.aborted)return;
        const v=response.item;
        setData(v);hasMore(response.hasMore);fail("");setClock(response.now);
        if(watched.current && !v.pending){ watched.current="";refreshList.current(); }
        if(v.pending&&page===0){
          watched.current=v.pending;
          const op=v.history.find(h=>h.id===v.pending);
          if(!op||!["VERIFY","REVIEWED","WAIT_LOAD"].includes(op.stage))
            poll=setTimeout(read,3000);
        }
      }catch(e){if(!ac.signal.aborted)fail(e.message);}
    }
    read();
    return ()=>{clearTimeout(poll);ac.abort();};
  },[client,path,page,nonce,reload]);
  useEffect(()=>{setDraft({});group("");search("");},[data?.version]);
  if(error)return <div role="alert" className="vf-note">{error}</div>;
  if(!data)return <div className="vf-detail">正在核对状态…</div>;
  const v=data, offline=clock-v.seen>30000;
  const blocked=offline?"节点暂时离线":v.pending?"有操作等待核对":!v.owner?"该车没有登记车主":v.state==="busy"?"请先停稳熄火，所有乘员下车":v.state==="unloaded"?"车辆所在区块未加载，显示上次位置":!["parked","stored"].includes(v.state)?"需先核对车库状态":"";
  const controls=v.controls||[], fields=controls.filter(c=>!category||category===c.group).filter(c=>(c.label+c.key+c.unit).toLowerCase().includes(filter.trim().toLowerCase()));
  const changed=controls.filter(c=>draft[c.key]!==undefined&&(draft[c.key]===""||Number(draft[c.key])!==rawValue(v,c)));
  const invalid=changed.some(c=>draft[c.key]===""||!Number.isFinite(Number(draft[c.key]))||Number(draft[c.key])<c.min||Number(draft[c.key])>c.max);
  const deferred = v.state==="unloaded" && !offline && !v.pending && !!v.owner;
  const ask=(type,target)=>{
    const changes=type==="tune"?Object.fromEntries(changed.map(c=>[c.key,Number(draft[c.key])])):undefined;
    open({id:crypto.randomUUID(),type,target,version:v.version,changes});warn("");explain("");inform("");
  };
  async function submit(){
    if(actionRef.current||!reason.trim()||!dialog)return;
    actionRef.current=true;send(true);warn("");
    const check=["review","cancel"].includes(dialog.type);
    try{
      const payload=check?{reason:reason.trim()}:{id:dialog.id,version:dialog.version,reason:reason.trim(),action:dialog.type,changes:dialog.changes};
      const {data:ack}=await client.request(path+(check?"/review/"+dialog.target:"/operations"),{method:"POST",body:payload});
      open(null);setTab("history");setPage(0);setDraft({});
      inform(ack.stage==="WAIT_LOAD"?"已预约收车，24 小时内等待车辆加载。":dialog.type==="cancel"?"已取消预约。":check?"已记入核验结果。":"请求已登记，执行结果请以操作记录为准。");
      load(n=>n+1);refresh();
    }catch(e){warn(e.message+" 请先核对操作记录，重复确认沿用本次请求编号。");}
    finally{send(false);actionRef.current=false;}
  }
  async function copy(value){
    try{await navigator.clipboard.writeText(value);inform("已复制到剪贴板。");}
    catch{inform("剪贴板不可用，请选中文字复制。");}
  }
  return <div className="vf-detail">
    <div className="vf-heading"><div><span className="vf-micro">{v.node}　/　{v.model}</span><h2>{v.label} <Plate value={v.plate}/></h2></div>
      <span className={"vf-tag vf-"+v.state}>{states[v.state]}</span></div>
    <div className="vf-info"><div><small>登记车主</small><strong>{v.player||"—"}</strong><span>{v.owner||"未登记"}</span></div>
      <div><small>车身状况</small><strong>{v.health}%</strong><progress value={v.health} max="100"/></div></div>
    <div className="vf-location">
      <MapPin size={20}/><div><small>{v.state==="stored"?"入库前位置":v.state==="unloaded"?"最后已知位置":"最近上报位置"}</small>
      <b>{v.located?(dimensions[v.dimension]||v.dimension)+"　"+coordinates(v):"暂无位置"}</b><small>{time(v.located)}</small></div>
      {v.located>0&&<Button secondary aria-label="复制坐标" onClick={()=>copy(v.dimension+" "+coordinates(v))}><Copy size={15}/></Button>}
    </div>
    <div className="vf-id"><span>车辆 UUID　{v.id}</span><button aria-label="复制车辆 UUID" type="button" onClick={()=>copy(v.id)}><Copy size={13}/></button></div>
    <div className="vf-actions">
      <Button onClick={()=>ask("pack")} disabled={(!deferred&&!!blocked)||v.state==="stored"}><Warehouse size={16}/>{deferred?"预约收车":"远程收车"}</Button>
      <Button secondary disabled={!!blocked||v.noKey} onClick={()=>ask("key")}><KeyRound size={16}/>补发钥匙</Button>
    </div>
    {blocked&&<div className="vf-note">{blocked}</div>}
    {notice&&<p role="status" className="vf-msg">{notice}</p>}
    <div className="vf-tabs"><button type="button" aria-pressed={tab==="history"} onClick={()=>setTab("history")}><History size={16}/>操作记录</button><button type="button" aria-pressed={tab==="tune"} onClick={()=>setTab("tune")}><SlidersHorizontal size={16}/>单车调校 · {controls.length}</button></div>
    {tab==="history"?<div>
      {v.history.length===0?<p className="vf-msg">本页暂无操作记录。</p>:v.history.map(h=><article className="vf-event" key={h.id}>
        <Clock3 size={15}/><div><b>{events[h.kind]||h.kind}</b>{h.stage!=="EVENT"&&<span className={"vf-tag vf-"+h.stage}>{stages[h.stage]||h.stage}</span>}
        <small>{time(h.created)}　{h.actor}</small>
        {h.reason&&<p>{h.reason}</p>}
        {h.changes&&<p>{Object.entries(h.changes).map(([k,x])=>(controls.find(c=>c.key===k)?.label||k)+" → "+number(x)).join("　")}</p>}
        {h.message&&<p>{h.message}</p>}
        {h.stage==="WAIT_LOAD"&&<Button secondary onClick={()=>ask("cancel",h.id)}>取消预约收车</Button>}
        {h.stage==="VERIFY"&&<Button secondary onClick={()=>ask("review",h.id)}>记录人工核验结果</Button>}
        </div></article>)}
      <Pager page={page} move={setPage} more={more}/>
    </div>:controls.length?<div>
      <div className="vf-filter"><label><Search size={16}/><input aria-label="筛选参数" placeholder="名称、字段或单位" value={filter} onChange={e=>search(e.target.value)}/></label>
        <select aria-label="参数系统" value={category} onChange={e=>group(e.target.value)}><option value="">全部系统</option>{[...new Set(controls.map(c=>c.group))].map(g=><option key={g}>{g}</option>)}</select></div>
      <div className="vf-settings">
        {fields.map(c=><div key={c.key} className="vf-param">
          <div><b>{c.label} <small>{c.unit}</small></b><small>{c.group} · {c.key}</small><small>原厂 {number(c.base)}　范围 {number(c.min)} – {number(c.max)}</small></div>
          <div><input aria-label={c.label} type="number" disabled={!!blocked} min={c.min} max={c.max} step={c.step} value={draft[c.key]??rawValue(v,c)} onChange={e=>setDraft({...draft,[c.key]:e.target.value})}/><button type="button" disabled={!!blocked} onClick={()=>setDraft({...draft,[c.key]:c.base})}>还原</button></div>
        </div>)}
        {!fields.length&&<p className="vf-msg">未找到对应参数。</p>}
      </div>
      <div className="vf-bottom"><small>{invalid?"请先检查参数范围":"已修改 "+changed.length+" 项"}</small><Button secondary onClick={()=>setDraft({})} disabled={!Object.keys(draft).length}>撤销修改</Button><Button disabled={!!blocked||!changed.length||invalid} onClick={()=>ask("tune")}>复核调校</Button></div>
    </div>:<p className="vf-msg">尚未取得该车型的参数定义，请确认车包已加载。</p>}
    {dialog&&<Modal title={actions[dialog.type]} close={()=>{if(!posting)open(null);}} dismissOnBackdrop={false}>
      <div className="vf-confirm"><h3>{v.player} 的 {v.label}　<Plate value={v.plate}/></h3>
      <p>{{cancel:"取消后将不再等候此车加载。若游戏服已开始执行，请刷新记录。",pack:deferred?"24 小时内等待车辆自然加载。加载时若车辆被占用、发动机运转或车主已变更，收车会被拒绝。":"车况和货物随车入库。车主离线或背包满时，可在游戏里通过 /ixcar garage 领取。",key:"向在线车主背包补发一把钥匙。原钥匙继续有效。",tune:"仅修改当前车辆，其他同款车辆的设置保持不变。",review:"请先在游戏中核对实际结果。此操作仅记录核验结论并解除等待，不会重新执行原请求。"}[dialog.type]}</p>
      {dialog.changes&&<div className="vf-diff">{changed.map(c=><p key={c.key}>{c.label}　{number(rawValue(v,c))} → {number(dialog.changes[c.key])} {c.unit}</p>)}</div>}
      <label>{dialog.type==="review"?"核验结果":"操作原因"}<textarea autoFocus maxLength={300} value={reason} onChange={e=>explain(e.target.value)} placeholder="填写简要说明，随操作记录保存"/></label>
      {warning&&<p role="alert">{warning}</p>}
      <div className="vf-actions"><Button secondary disabled={posting} onClick={()=>open(null)}>取消</Button>
      <Button disabled={!reason.trim()||posting||v.version!==dialog.version} onClick={submit}>{posting?"登记中…":"确认"+actions[dialog.type]}</Button></div></div>
    </Modal>}
  </div>;
}
