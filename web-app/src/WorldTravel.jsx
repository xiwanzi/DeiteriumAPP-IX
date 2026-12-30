import React, {useEffect, useRef, useState} from "react";
import {ArrowLeft, Check, ChevronDown, ChevronRight, Copy, EyeOff, ImagePlus, MapPin, Pencil, RefreshCw, Search, Terminal, X} from "lucide-react";
import {caption, matches, ordered, plan, publish, saveTravelImage, states, status, validDraft} from "./world-travel.js";
import "./world-travel.css";

const endpoint = "/api/v1/admin/travel";
const tabs = {ALL:"全部", OPEN:"可进入", PAUSED:"暂停", HIDDEN:"隐藏", MISSING:"待补图"};
const editable = ["name","group","author","subtitle","order","state"];
function without(map, keys) {
  const result = new Map(map);
  for (const k of keys) result.delete(k);
  return result;
}
function Dialog({close, children}) {
  const ref = useRef();
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    return () => d.close();
  }, []);
  return <dialog className="wt-dialog" ref={ref} onCancel={close}>
    <button className="wt-x" aria-label="关闭" onClick={close}><X size={17}/></button>{children}
  </dialog>;
}
function Photo({point}) {
  const [failed,setFailed]=useState(false), [attempt,setAttempt]=useState(0);
  useEffect(()=>{setFailed(false);setAttempt(0);},[point.url]);
  useEffect(()=>{
    if(!failed||attempt>=2)return;
    const timer=setTimeout(()=>{setAttempt(n=>n+1);setFailed(false);},attempt?3200:850);
    return ()=>clearTimeout(timer);
  },[failed,attempt]);
  if(!point.image)return <ImagePlus size={18}/>;
  if(!point.url||failed)return <span title="图片已保存，预览暂不可用">已存图</span>;
  return <img key={attempt} alt="" referrerPolicy="no-referrer" loading="lazy" src={point.url} onError={()=>setFailed(true)}/>;
}
function ResourceCover({cover, original, storage, save, close}) {
  const picker=useRef();
  const [file,setFile]=useState(null), [preview,setPreview]=useState(""), [hint,setHint]=useState("");
  const [reset,setReset]=useState(false);
  const stale=original.revision!==cover?.revision;
  useEffect(()=>{
    if(!file) {setPreview("");return;}
    const url=URL.createObjectURL(file);
    setPreview(url);
    return ()=>URL.revokeObjectURL(url);
  },[file]);
  function choose(next) {
    if(!next || !storage || stale)return;
    setReset(false);
    const error=photoError(next);
    setHint(error);setFile(error?null:next);
  }
  const image=reset?"":preview||cover?.url;
  return <>
    <h3>资源世界封面</h3>
    <input ref={picker} hidden type="file" accept="image/png,image/jpeg,image/webp"
      onChange={e=>{choose(e.target.files[0]);e.target.value="";}}/>
    <button className="wt-resource-photo" aria-label="选择资源世界封面" disabled={!storage||stale}
      onClick={()=>picker.current.click()} onDragOver={e=>e.preventDefault()}
      onDrop={e=>{e.preventDefault();choose(e.dataTransfer.files[0]);}}>
      {image?<img src={image} alt="资源世界封面预览" referrerPolicy="no-referrer"/>:
        <span>{!reset&&cover?.image?"自定义封面暂不可预览":"客户端默认封面"}</span>}
      <span className="wt-photo-action"><ImagePlus size={14}/>{image?"换图":"选择图片"}</span>
    </button>
    <p>{stale?"封面已被其他管理员更改，请关闭后重新打开。":hint||(!storage?"图片存储暂不可用。":reset?"保存后将恢复客户端默认封面。":file?file.name:"点击或拖入 JPG、PNG、WebP，最大 8 MiB，单边不超过 4096 像素。")}</p>
    <p>保存后在线玩家会自动收到新封面。个人落点和清图周期保持不变。</p>
    <div className="wt-foot">
      {original.image&&<button disabled={stale||reset} onClick={()=>{setReset(true);setFile(null);setHint("");}}>恢复默认</button>}
      <button onClick={close}>取消</button>
      <button className="wt-main" disabled={stale||(!reset&&(!file||!storage||!preview))} onClick={()=>save(original.revision,reset?null:file)}>{reset?"确认恢复":"保存封面"}</button>
    </div>
  </>;
}
function photoError(file) {
  return !file.size || file.size>8*1024*1024 || !["image/png","image/jpeg","image/webp"].includes(file.type)
    ? "请选择 8 MiB 以内的 JPG、PNG 或 WebP 图片。" : "";
}
function Options({storage}) {
  return Object.entries(states).map(([v,n])=><option key={v} disabled={v==="OPEN"&&!storage} value={v}>{n}</option>);
}
function Details({point:p, draft, change, busy, storage, save, upload, copy, back}) {
  const picker = useRef();
  const [drag, setDrag] = useState(false);
  const form = draft || p;
  const stale = draft && draft.revision !== p.revision;
  const valid = validDraft(form,storage);
  const field = key => ({value:form[key], onChange:e=>change({...form,[key]:e.target.value})});
  const pose = p.pose;
  const blocked = busy || !storage || !!draft;
  function choose(file) {
    if (!blocked && file) upload(p,file);
  }
  return <form className="wt-panel wt-detail" onSubmit={e=>{e.preventDefault(); if(draft && valid && !busy && !stale) save(form);}}>
    <div className="wt-paneltop">
      <button type="button" className="wt-back" onClick={back}><ArrowLeft size={16}/>列表</button>
      <strong>地点设置</strong><span>{p.id} · v{p.revision}</span>
    </div>
    <div className="wt-form">
      <input ref={picker} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{choose(e.target.files[0]);e.target.value="";}}/>
      <button className={"wt-cover"+(p.url?" has-photo":"")+(drag?" dragging":"")} type="button"
        aria-label={p.image?"更换实景图":"上传实景图"} aria-disabled={blocked} onClick={()=>{if(!blocked)picker.current.click();}}
        onDragOver={e=>{e.preventDefault();setDrag(!blocked);}} onDragLeave={()=>setDrag(false)}
        onDrop={e=>{e.preventDefault();setDrag(false);choose(e.dataTransfer.files[0]);}}>
        <Photo point={p}/>
        <span className="wt-photo-action"><ImagePlus size={14}/>{drag?"松开上传":p.image?"换图":"上传实景图"}</span>
        <span className="wt-legend"><b>{form.name || p.id}</b><span>{caption(form)}</span></span>
      </button>
      <div className="wt-hint">{draft?"保存或撤销编辑后可换图":!storage?"图片存储未就绪":p.image?"拖入或点击换图，换图后需重新放行":"拖入 JPG、PNG 或 WebP，最大 8 MiB，单边 ≤ 4096"}</div>
      <fieldset disabled={busy} className="wt-fields">
        <label>地点名称<input required maxLength={24} {...field("name")}/></label>
        <label>排序<input required type="number" min="0" max="9999" {...field("order")}/></label>
        <label>地点类型<select {...field("group")}><option value="PUBLIC">公共地点</option><option value="PLAYER">玩家地标</option></select></label>
        <label>建造者<input required={form.group==="PLAYER"} maxLength={24} placeholder={form.group==="PLAYER"?"必填":"选填"} {...field("author")}/></label>
        <label>地点下方文字<input maxLength={32} placeholder={caption({...form,subtitle:""})} {...field("subtitle")}/></label>
        <label>放行状态<select disabled={!p.image} {...field("state")}><Options storage={storage}/></select></label>
      </fieldset>
      <div className="wt-hint">{!p.image?"缺少实景图，地点仅后台可见":form.state==="HIDDEN"?"仅后台可见":form.state==="OPEN"?"玩家可以查看并传送":"玩家可以查看，暂时无法传送"}</div>
      <div className="wt-pose">
        <div><MapPin size={14}/><b>落点与朝向</b>
          <button type="button" title="在新位置执行，重新设点后将隐藏并清空旧图" onClick={()=>copy(p.cmi?"/setwarp "+p.id:"/setwarp wt_"+p.id.slice(0,13))}><Copy size={13}/>复制重设指令</button>
        </div>
        <code>{pose.dimension} · {pose.epoch}</code>
        <code>X {pose.x.toFixed(3)}　Y {pose.y.toFixed(3)}　Z {pose.z.toFixed(3)}</code>
        <code>水平 {pose.yaw.toFixed(2)}°　俯仰 {pose.pitch.toFixed(2)}°</code>
      </div>
      {stale&&<p role="alert">该地点已更新。草稿已保留，请复制需要的内容，再撤销草稿查看新版。</p>}
      <div className="wt-foot">
        <button type="button" disabled={busy||!draft} onClick={()=>change(p)}>撤销编辑</button>
        <button className="wt-main" type="submit" disabled={busy||!draft||!valid||stale}><Check size={15}/>{form.state==="OPEN"&&p.state!=="OPEN"?"保存并放行":"保存设置"}</button>
      </div>
    </div>
  </form>;
}
export default function WorldTravel({client}) {
  const [view,setView] = useState(null), [query,search] = useState(""), [group,filter] = useState("");
  const [tab,setTab] = useState("ALL"), [active,focus] = useState(""), [detail,show] = useState(false);
  const [selected,select] = useState(new Map()), [drafts,edit] = useState(new Map());
  const [busy,setBusy] = useState(false), [note,message] = useState(""), [dialog,prompt] = useState(null);
  const [retry,setRetry]=useState(null);
  const lock=useRef(false), seq=useRef(0), all=useRef();
  const items = view?.items || [];
  const visible = items.filter(p=>matches(p,tab,query,group));
  const current = visible.find(p=>p.id===active) || visible[0];
  const checked = visible.filter(p=>selected.get(p.id)===p.revision);
  const storage = !!view?.storageReady;
  useEffect(()=>{
    if(!retry||busy)return;
    const latest=view?.items?.find(row=>row.id===retry.point.id);
    if(!latest||latest.revision!==retry.point.revision){
      setRetry(null);
      message("「"+retry.point.name+"」的版本已更新，请核对最新图片和状态。");
    }
  },[view,retry,busy]);
  async function load(force=false) {
    const current=++seq.current;
    const {data}=await client.request(endpoint);
    if (current!==seq.current) return;
    setView(prev=>{
      const old=new Map(prev?.items?.map(p=>[p.id,p]));
      const now=Date.now();
      const cover=data.resourceCover;
      const previous=prev?.resourceCover;
      const resourceCover=cover&&(!force&&cover.revision===previous?.revision&&previous.url&&cover.url&&now-previous.fetched<600000?previous:{...cover,fetched:now});
      return {...data,resourceCover,items:ordered(data.items.map(p=>{
        const last=old.get(p.id);
        return !force && last?.revision===p.revision && last.url && p.url && now-last.fetched<600000 ? last : {...p,fetched:now};
      }))};
    });
    select(prev=>new Map(data.items.filter(p=>prev.get(p.id)===p.revision).map(p=>[p.id,p.revision])));
  }
  async function run(work) {
    if(lock.current) return;
    ++seq.current;
    lock.current=true; setBusy(true); message("");
    let result="";
    try {
      if(work) result=await work();
    } catch(e) { result=e.message; }
    try { await load(!work); }
    catch(e) { result+=(result?"。":"")+"刷新失败，请核对最新状态。"+e.message; }
    finally { lock.current=false; setBusy(false); message(result); }
  }
  useEffect(()=>{
    run();
    const timer=setInterval(()=>{
      if(!document.hidden&&!lock.current) load().catch(()=>message("列表暂时无法刷新"));
    },12000);
    return ()=>{clearInterval(timer);++seq.current;lock.current=false;};
  },[client]);
  useEffect(()=>{if(all.current) all.current.indeterminate=checked.length>0&&checked.length<visible.length;});
  useEffect(()=>{
    if(!drafts.size) return;
    const warn=e=>{e.preventDefault();e.returnValue=true;};
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[drafts]);
  function changeFilters(fn,v) {
    fn(v); select(new Map()); show(false); message("");
  }
  function change(p) {
    const changed = editable.some(k=>String(p[k])!==String(current[k]));
    edit(old=>changed?new Map(old).set(p.id,p):without(old,[p.id]));
    if(changed) select(old=>without(old,[p.id]));
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); message("已复制 "+text+"，变更落点后请重新补图放行"); }
    catch { message("请手动复制 "+text+"，变更落点后请重新补图放行"); }
  }
  function save(rows, skipped=[]) {
    prompt(null);
    return run(async()=>{
      const {saved,failed}=await publish(rows,(id,body)=>client.request(endpoint+"/"+id,{method:"POST",body}));
      select(old=>without(old,[...saved,...skipped.map(p=>p.id)]));
      edit(old=>without(old,saved));
      return (saved.length?"已保存 "+saved.length+" 处地点":"")+(failed.length?"　未保存 "+failed.map(p=>p.name+"（"+p.id+"）"+p.message).join("、"):"");
    });
  }
  function requestState(rows,state) {
    const planned=plan(rows,new Map(rows.map(p=>[p.id,p.revision])),drafts,state);
    if(!planned.rows.length) {message("无需更改。待补图、编辑中或状态相同的地点会自动跳过。");return;}
    prompt({...planned,state});
  }
  function reviewDrafts() {
    const rows=[...drafts.values()];
    const bad=rows.find(p=>!validDraft(p,storage) || items.find(v=>v.id===p.id)?.revision!==p.revision);
    if(bad) {
      changeFilters(search,""); filter("");setTab("ALL");focus(bad.id);show(true);
      message("请先核对 "+bad.id+" 的名称、建造者、排序和当前版本");
      return;
    }
    prompt({rows,drafts:true});
  }
  function sendPhoto(p,file) {
    return run(async()=>{
      setRetry(null);
      message("正在上传并校验「"+p.name+"」的图片，请勿重复提交。");
      try{
        const saved=await saveTravelImage(client,endpoint,p,file);
        return p.name+" 的图片已保存。"+(saved.state==="HIDDEN"?"核对后可放行。":"当前状态为「"+states[saved.state]+"」。");
      }catch(e){
        if(e.status===409)return "地点已被修改，请核对最新位置和图片。";
        if(e.status>=400&&e.status<500)throw e;
        setRetry({point:p,file});
        return "暂未确认「"+p.name+"」上传成功，文件已在本页保留。";
      }
    });
  }
  function upload(p,file) {
    const error=photoError(file);
    if(error){message(error);return;}
    const work=()=>sendPhoto(p,file);
    if(p.image) prompt({replace:p,work}); else work();
  }
  const close=()=>prompt(null);
  function saveCover(revision,file) {
    close();
    return run(async()=>{
      await client.request(endpoint+"/system/resource/image?revision="+revision,{
        method:file?"PUT":"DELETE",body:file||undefined,signal:AbortSignal.timeout(60000)
      });
      return file?"资源世界封面已保存，将随下次目录同步生效。":"已恢复资源世界默认封面。";
    });
  }
  return <section className="world-travel">
    <div className="wt-title">
      <h1>世界传送</h1>
      <span>{items.length} 处地点 · {items.filter(p=>status(p)==="OPEN").length} 处可进入</span>
      <button disabled={busy} onClick={()=>run()}><RefreshCw size={15}/>刷新</button>
      <button disabled={busy||!view?.resourceCover} onClick={()=>prompt({cover:view.resourceCover})}><ImagePlus size={15}/>资源世界封面</button>
      <button className="wt-main" onClick={()=>prompt({help:true})}><Terminal size={16}/>游戏内设点</button>
    </div>
    {view&&!storage&&<p role="alert">图片存储未配置，上传和游戏端图片分发暂停。</p>}
    {note&&<div role="status"><span>{note}</span>
      {retry&&note.includes("「"+retry.point.name+"」")&&!busy&&items.some(p=>p.id===retry.point.id&&p.revision===retry.point.revision)&&
        <button className="wt-retry" disabled={!storage||drafts.has(retry.point.id)} onClick={()=>sendPhoto(retry.point,retry.file)}>重试上传</button>}
      <button aria-label="清除提示" onClick={()=>{message("");setRetry(null);}}><X size={15}/></button></div>}
    <div className={"wt-split"+(detail&&current?" wt-editing":"")}>
      <div className="wt-panel wt-list">
        <div className="wt-tools">
          <label><Search size={16}/><input type="search" aria-label="搜索地点" placeholder="搜索地点、编号或建造者" value={query} onChange={e=>changeFilters(search,e.target.value)}/></label>
          <select aria-label="筛选地点类型" value={group} onChange={e=>changeFilters(filter,e.target.value)}>
            <option value="">全部类型</option><option value="PUBLIC">公共地点</option><option value="PLAYER">玩家地标</option>
          </select>
        </div>
        <div className="wt-tabs">{Object.entries(tabs).map(([id,name])=>
          <button key={id} aria-pressed={tab===id} onClick={()=>changeFilters(setTab,id)}>{name}<span>{items.filter(p=>matches(p,id,query,group)).length}</span></button>)}</div>
        <div className="wt-scroll">
          <div className={"wt-row wt-thead"+(checked.length?" wt-bulk":"")}>
            <input ref={all} type="checkbox" aria-label="全选当前结果" disabled={!visible.length||busy}
              checked={visible.length>0&&checked.length===visible.length}
              onChange={e=>select(e.target.checked?new Map(visible.map(p=>[p.id,p.revision])):new Map())}/>
            {checked.length?<div className="wt-actions">
              <strong>已选 {checked.length}</strong>
              <button disabled={busy||!storage} onClick={()=>requestState(checked,"OPEN")}><Check size={14}/>放行</button>
              <button disabled={busy} onClick={()=>requestState(checked,"OFFLINE")}>维护</button>
              <button disabled={busy} onClick={()=>requestState(checked,"HIDDEN")}><EyeOff size={14}/>隐藏</button>
              <button aria-label="取消选择" onClick={()=>select(new Map())}><X size={15}/></button>
            </div>:<><span className="wt-colname"><span>排序</span>地点 / 编号</span><span className="wt-owner">类型 / 建造者</span><span>放行状态</span></>}
          </div>
          {visible.map(p=>{
            const picked=selected.get(p.id)===p.revision;
            const open=()=>{focus(p.id);show(true);};
            return <div key={p.id} className={"wt-row"+(p.id===current.id?" current":"")+(picked?" picked":"")}>
              <input aria-label={"选择"+p.name} type="checkbox" disabled={busy} checked={picked} onChange={()=>select(old=>picked?without(old,[p.id]):new Map(old).set(p.id,p.revision))}/>
              <button className="wt-entry" onClick={open} aria-current={p===current} aria-label={"编辑"+p.name}>
                <span className="wt-sort">{String(p.order).padStart(2,"0")}</span>
                <span className="wt-thumb"><Photo point={p}/></span>
                <span className="wt-name"><b>{p.name}{drafts.has(p.id)&&<Pencil size={12}/>}</b><small>{p.id}</small></span>
                <span className="wt-owner">{p.group==="PLAYER"?p.author:"公共地点"}</span>
              </button>
              {p.image?<label className="wt-state" data-state={status(p)}>
                {states[p.state]}<ChevronDown size={13}/>
                <select aria-label={p.name+"快捷状态"} disabled={busy||drafts.has(p.id)} value={p.state} onChange={e=>requestState([p],e.target.value)}><Options storage={storage}/></select>
              </label>:<button className="wt-state" data-state="MISSING" onClick={open}>待补图</button>}
              <button className="wt-go" onClick={open} aria-label={"查看"+p.id}><ChevronRight size={16}/></button>
            </div>;
          })}
          {!visible.length&&<div className="wt-empty">{!view?(busy?"正在读取地点…":"地点暂不可用，请刷新重试"):items.length?"没有匹配的地点":"在阿米娅输入 /setwarp wt_wharf 记录第一处落点"}</div>}
        </div>
        {drafts.size>0&&<div className="wt-drafts"><button onClick={()=>{
          changeFilters(search,""); filter("");setTab("ALL");focus(drafts.keys().next().value);show(true);
        }}>{drafts.size} 处待保存 · 查看编辑</button>
          <button disabled={busy} onClick={reviewDrafts}>保存全部编辑</button></div>}
      </div>
      {current&&<Details key={current.id} point={current} draft={drafts.get(current.id)}
        change={change} busy={busy} storage={storage} save={p=>save([p])} upload={upload} copy={copy} back={()=>show(false)}/>}
    </div>
    {dialog?.cover?<Dialog close={close}><ResourceCover original={dialog.cover} cover={view?.resourceCover}
      storage={storage} save={saveCover} close={close}/></Dialog>:dialog&&<Dialog close={close}>
      {dialog.help?<><h3>在阿米娅记录落点</h3><p>站在玩家抵达的位置，调整朝向和俯仰后，输入指令。保留 wt_ 前缀，后接 1 至 13 位小写字母或数字，可在中间使用下划线。普通 Warp 保持原样。</p>
        <code>/setwarp wt_wharf</code><p>刷新列表，在「待补图」中上传实景图。填好名称并选择「可进入」，保存后生效。</p>
        <p>位置与视角从 CMI 同步。移动落点后原图撤下，补图并放行后才能重新使用。删除对应 Warp 会撤下地标。资源世界单独使用 /warp resource。</p></>:
        dialog.replace?<><h3>更换「{dialog.replace.name}」的图片？</h3><p>换图后地点会隐藏，需要重新放行。</p></>:
        dialog.drafts?<><h3>保存全部 {dialog.rows.length} 处编辑？</h3>
          {dialog.rows.map(p=><p key={p.id}>{p.name}（{p.id}） · {states[p.state]} · 排序 {p.order}</p>)}</>:
        <><h3>将 {dialog.rows.length} 处地点设为「{states[dialog.state]}」？</h3>
          <p>{dialog.rows.map(p=>p.name+" ("+p.id+")").join("、")}</p>
          {dialog.skipped.length>0&&<p>已跳过缺图、编辑中或状态相同的地点共 {dialog.skipped.length} 处。</p>}</>}
      <div className="wt-foot"><button onClick={close}>{dialog.help?"知道了":"取消"}</button>
        {!dialog.help&&<button className="wt-main" disabled={busy} onClick={()=>{close();dialog.work?dialog.work():save(dialog.rows,dialog.skipped);}}>确认更改</button>}
      </div>
    </Dialog>}
  </section>;
}
