import React,{useEffect,useRef,useState} from "react";
import {Plus,ImagePlus,Images,Check,ChevronLeft,ChevronRight,X,Upload,RefreshCw,Trash2} from "lucide-react";
import {scenes,endpoint,emptyScene,previewScene,imagesOf,combine,validate,payload,countTips,sourceOf,readArchive,validScene,readTips} from "./loading-scenes.js";
import logo from "./transition-wordmark.png";
import "./loading-scenes.css";

function Preview({url,tip}){
  return <div className="ls-stage">
    {url&&<img className="ls-view" src={url} alt="" referrerPolicy="no-referrer"/>}
    <img className="ls-logo" src={logo} alt="Deuterium IX"/>
    {tip&&<div className="ls-copy"><b>TIPS</b><strong>{tip.title}</strong>
      {tip.lines.map((l,i)=><div key={i}>{l.split("*").map((s,k)=>k%2?<em key={k}>{s}</em>:s)}</div>)}
    </div>}
    <div className="ls-progress"/><small>LOADING</small>
  </div>;
}
function Modal({title,close,children}){
  const ref=useRef(null);
  useEffect(()=>{const d=ref.current;d.showModal();return ()=>d.close()},[]);
  return <dialog ref={ref} className="ls-dialog" aria-label={title} onCancel={e=>{e.preventDefault();close()}}>
    <div className="ls-row"><h2>{title}</h2><button type="button" className="ls-icon" aria-label="关闭" onClick={close}><X/></button></div>
    {children}</dialog>;
}
function Library({client,published,doc,links,own,close,add,initial}){
  const [tab,select]=useState(initial),[q,search]=useState(""),[view,show]=useState(null),[error,fail]=useState("");
  const [picked,choose]=useState([]);
  useEffect(()=>{
    let current=true;
    client.request(endpoint+"/library").then(({data})=>{if(current)show(data)}).catch(e=>{if(current)fail(e.message)});
    return ()=>{current=false};
  },[client]);
  const active=imagesOf(doc),live=imagesOf(published.scenes);
  const items=(view?.items||[]).filter(i=>(tab==="used"?active.has(i.image):tab==="published"?live.has(i.image):i.source===tab)&&(i.name+" "+i.image).toLowerCase().includes(q.toLowerCase().trim()));
  const count=combine(active,picked).length;
  return <Modal title="选择背景" close={close}>
    <div className="ls-tabs">{[["travel","世界传送"],["upload","过场上传"],["published","已发布引用"],["used","编辑中引用"]].map(([key,name])=>
      <button key={key} aria-pressed={tab===key} onClick={()=>select(key)}>{name}</button>)}
      <input type="search" aria-label="搜索图片" placeholder="搜索地点或图片编号" value={q} onChange={e=>search(e.target.value)}/></div>
    {view&&<p>图库共 {new Set(view.items.map(i=>i.image)).size} 张，已发布引用 {live.size} 张，编辑中引用 {active.size} 张，当前筛选 {items.length} 张。</p>}
    <div className="ls-library">
      {items.map(i=>{
        const exists=own.images.includes(i.image),on=picked.includes(i.image);
        return <button key={i.image} disabled={exists} aria-pressed={on||exists} onClick={()=>choose(on?picked.filter(k=>k!==i.image):[...picked,i.image])}>
          <div>{(links[i.image]||view.links[i.image])&&<img loading="lazy" referrerPolicy="no-referrer" src={links[i.image]||view.links[i.image]} alt=""/>}
          {(on||exists)&&<b><Check size={14}/>{exists?"已添加":"选中"}</b>}</div>
          <strong>{i.name}</strong><small>{i.previous?"历史图 · ":""}{i.image.slice(0,8)}{active.has(i.image)?" · 已复用":""}</small>
        </button>
      })}
      {!items.length&&<p>{error||(!view?"正在读取图库…":"没有匹配的图片")}</p>}
    </div>
    <div className="ls-row ls-end"><span>{count>512?"超过 512 张上限，请减少选择。":"原图直接复用，发布后对玩家可见。"}</span>
      <button className="ls-primary" disabled={!picked.length||count>512} onClick={()=>add(picked,view.links)}>添加所选图片（{picked.length}）</button></div>
  </Modal>;
}
function Timing({value,change}){
  const field=(k,v)=>change({...value,[k]:v});
  const stamp=t=>t?new Date((t+28800)*1000).toISOString().slice(0,16):"";
  const date=(key,label)=><label>{label}<input type="datetime-local" value={stamp(value[key])} onChange={e=>field(key,e.target.value?Date.parse(e.target.value+"+08:00")/1000:0)}/></label>;
  return <details className="ls-timing"><summary>{value.disabled?"已停用":"启用中"} · {value.category||"未分类"} · 投放设置</summary>
    <div className="ls-fields"><label>分类<input maxLength={24} value={value.category||""} onChange={e=>field("category",e.target.value)}/></label>
    <label>排序权重<input type="number" min={1} max={100} value={value.weight||1} onChange={e=>field("weight",Number(e.target.value))}/></label>
    {date("starts","开始时间（北京）")}{date("ends","结束时间（北京）")}
    <label><input type="checkbox" checked={!!value.disabled} onChange={e=>field("disabled",e.target.checked)}/> 暂停投放</label></div>
  </details>
}
export default function LoadingScenes({client}){
  const [bulk,setBulk]=useState(""),[query,search]=useState(""),[page,paginate]=useState(0),[versions,setVersions]=useState([]);
  const [published,setPublished]=useState(null),[doc,setDoc]=useState({}),[links,setLinks]=useState({});
  const [scene,setScene]=useState("global"),[index,slide]=useState(0),[tipIdx,chooseTip]=useState(0);
  const [busy,lock]=useState(""),[message,notify]=useState(""),[modal,open]=useState(""),[custom,name]=useState("");
  const [dirty,change]=useState(false),[conflict,stale]=useState(false);
  const archive=useRef(),picker=useRef(),inFlight=useRef(false);
  const [liveMode,toggleLive]=useState(false);
  const [clock,updateClock]=useState(()=>Math.floor(Date.now()/1000));
  useEffect(()=>{if(!liveMode)return;const t=setInterval(()=>updateClock(Math.floor(Date.now()/1000)),1000);return ()=>clearInterval(t)},[liveMode]);
  const instant=liveMode?clock:null;
  const keys=combine(Object.keys(scenes),Object.keys(doc)),own=doc[scene]||emptyScene(),actual=previewScene(doc,scene,instant);
  const tip=actual.tips[tipIdx%actual.tips.length]||null;
  const selected=actual.images[index%actual.images.length],displayed=actual.mode==="paired"&&tip?.image?tip.image:actual.mode==="category"&&tip?actual.images.find(h=>(actual.art?.[h]?.category||"")===(tip.category||"")):selected;
  const matches=own.tips.map((t,i)=>[t,i]).filter(([t])=>[t.title,...t.lines,t.category].join(" ").toLowerCase().includes(query.toLowerCase().trim()));
  const pages=Math.max(1,Math.ceil(matches.length/8)),activePage=Math.min(page,pages-1),rows=matches.slice(activePage*8,activePage*8+8);
  const parsed=readTips(bulk);
  function history(){
    run("读取历史",async()=>{setVersions((await client.request(endpoint+"?history=1")).data.versions);open("history")});
  }
  function restore(v){
    run("读取旧版",async()=>{
      const {data}=await client.request(endpoint+"?revision="+v);
      setAll(data.scenes);setLinks(data.links);open("");pick("global");notify("第 "+v+" 版已载入草稿，核对后可发布为新版本。");
    });
  }
  const problem=validate(doc);
  const pick=k=>{setScene(k);search("");paginate(0);slide(0);chooseTip(0);notify("")};
  function setAll(next){setDoc(next);change(true);notify("")}
  function update(v){setAll({...doc,[scene]:{...own,...v}})}
  function apply(data){
    setPublished(data);setDoc(data.scenes);setLinks(data.links);change(false);stale(false);slide(0);chooseTip(0);
    if(!Object.hasOwn(scenes,scene)&&!Object.hasOwn(data.scenes,scene))setScene("global");
  }
  async function run(title,job){
    if(inFlight.current)return;
    inFlight.current=true;lock(title);notify("");
    try{await job()}catch(e){notify(e.message||"请求失败，请重试。");if(e.status===409)stale(true)}
    finally{lock("");inFlight.current=false}
  }
  function load(){
    if(dirty&&!window.confirm("重新读取会放弃未发布的修改，继续吗？"))return;
    run("读取中",async()=>apply((await client.request(endpoint)).data));
  }
  useEffect(()=>{load()},[client]);
  useEffect(()=>{
    if(!dirty)return;
    function leave(e){e.preventDefault();e.returnValue=""}
    window.addEventListener("beforeunload",leave);
    return ()=>window.removeEventListener("beforeunload",leave);
  },[dirty]);
  function publish(){
    if(!dirty||problem||conflict)return;
    run("发布中",async()=>{
      const {data}=await client.request(endpoint,{method:"PUT",body:payload(doc,published.revision)});
      apply(data);notify("已发布第 "+data.revision+" 版。新版客户端将在下次刷新时应用。");
    });
  }
  function add(hashes,urls){
    const images=combine(own.images,hashes);update({images});
    setLinks(l=>({...l,...urls}));open("");slide(images.indexOf(hashes[0]));
  }
  function upload(files){
    if(!files.length)return;
    run("批量上传中",async()=>{
      const lib=(await client.request(endpoint+"/library")).data,urls={...lib.links},known=imagesOf(doc);
      const pending=new Map();
      for(let i=0;i<files.length;i++){
        const f=files[i];if(!f.size||f.size>8388608||!["image/jpeg","image/png","image/webp"].includes(f.type))
          throw new Error("第 "+(i+1)+" 个文件格式或大小无效。");
        const h=[...new Uint8Array(await crypto.subtle.digest("SHA-256",await f.arrayBuffer()))].map(b=>b.toString(16).padStart(2,"0")).join("");
        known.add(h);pending.set(h,f);
      }
      if(known.size>512)throw new Error("超过 512 张不同图片。");
      for(const [h,file] of pending){
        if(urls[h])continue;
        const {data}=await client.request(endpoint+"/image",{method:"PUT",body:file,signal:AbortSignal.timeout(60000)});
        if(data.image!==h)throw new Error("上传回读摘要不一致，已停止。");
        urls[h]=data.url;
      }
      add([...pending.keys()],urls);
    });
  }
  function editTip(index,item){
    update({tips:own.tips.map((t,i)=>i===index?item:t)});chooseTip(index);
  }
  function addScene(){
    const k=custom.trim();
    if(!validScene(k)||keys.includes(k)||keys.length>=24)return;
    setAll({...doc,[k]:emptyScene()});pick(k);name("");open("");
  }
  const source=(list)=>sourceOf(doc,scene,list,instant);
  async function importSeed(batch){
    if(!batch.length||dirty||!published||published.revision!==0)return;
    await run("核对并导入中",async()=>{
      const {data,ready}=await readArchive(batch);
      const current=(await client.request(endpoint)).data;
      if(current.revision!==0)throw new Error("已有新版本，请重新读取。");
      const urls={...(await client.request(endpoint+"/library")).data.links};
      for(const [hash,file] of ready){
        if(urls[hash])continue;
        const response=await client.request(endpoint+"/image",{method:"PUT",body:file,signal:AbortSignal.timeout(60000)});
        if(response.data.image!==hash)throw new Error("上传回读摘要不一致，已停止导入。");
        urls[hash]=response.data.url;
      }
      setLinks(urls);setAll(data);pick("global");
      notify("初始内容已读入草稿，发布前可逐场景预览。");
    });
  }
  return <section className="loading-scenes">
    <header className="ls-row">
      <div><h1>加载过场</h1><p>已接入的场景分别继承图片和提示。空投和波次优先沿用副本进入设置，其余沿用通用默认。</p></div>
      <div className="ls-buttons">
        <span>{dirty?"有未发布修改":published?.revision?"已发布 · v"+published.revision:published?"尚未发布":""}</span>
        {published?.revision===0&&<><button disabled={!!busy||dirty||!published.storageReady} onClick={()=>archive.current.click()}>导入初始图文</button>
        <input ref={archive} hidden type="file" multiple accept=".json,.webp,.jpg,.png" onChange={e=>{importSeed([...e.target.files]);e.target.value=""}}/></>}
        <button disabled={!!busy||dirty||!published?.revision} onClick={history}>版本历史</button>
        <button onClick={load} disabled={!!busy} aria-label="重新读取"><RefreshCw/></button>
        <button className="ls-primary" onClick={publish} disabled={!!busy||!dirty||!!problem||conflict}>{busy||"发布全部修改"}</button>
      </div>
    </header>
    {(message||problem)&&<div className="ls-message" role="status">{[problem,message].filter(Boolean).join(" ")}</div>}
    {published&&<p>已发布 {imagesOf(published.scenes).size} 张背景和 {countTips(published.scenes)} 组提示。当前编辑 {imagesOf(doc).size} 张背景和 {countTips(doc)} 组提示。
      {published.revision===0&&!dirty&&" 首次导入请在同一窗口选择两份 JSON 清单及原图。"}
    </p>}
    {published&&<fieldset disabled={!!busy}>
      <nav className="ls-tabs" aria-label="选择过场">{keys.map(k=><button key={k} aria-pressed={k===scene} onClick={()=>pick(k)}>{scenes[k]||k}</button>)}
        <button disabled={keys.length>=24} onClick={()=>open("new")}><Plus/>添加场景</button>
      </nav>
      <div className="ls-layout">
        <div>
          <div className="ls-row ls-heading"><h2>画面预览</h2>{!Object.hasOwn(scenes,scene)&&<button onClick={()=>{const next={...doc};delete next[scene];setAll(next);pick("global")}}>删除场景</button>}
            <div className="ls-buttons">
             {actual.images.length>1&&<><button aria-label="上一张" onClick={()=>slide((index+actual.images.length-1)%actual.images.length)}><ChevronLeft/></button>
               <span>{index%actual.images.length+1} / {actual.images.length}</span><button aria-label="下一张" onClick={()=>slide((index+1)%actual.images.length)}><ChevronRight/></button></>}
            </div></div>
          <label><input type="checkbox" checked={liveMode} onChange={e=>{updateClock(Math.floor(Date.now()/1000));toggleLive(e.target.checked);slide(0);chooseTip(0)}}/> 仅预览当前时间生效的草稿内容</label>
          <Preview url={links[displayed]} tip={tip}/>
          <label className="ls-mode">轮换方式　<select value={own.mode||"random"} onChange={e=>update({mode:e.target.value})}>
            <option value="random">图文独立随机</option><option value="category">同分类随机</option><option value="paired">固定图文配对</option>
          </select></label>
          {selected&&own.images.includes(selected)&&<Timing value={own.art?.[selected]||{}} change={opt=>update({art:{...own.art,[selected]:opt}})}/>}
          <p>背景 · {source("images")}　提示 · {source("tips")}。{displayed&&!links[displayed]?"图片暂不可用，预览显示底色。":liveMode?"正在按当前时间检查草稿的投放范围。":"预览包含未生效的草稿内容，玩家只会看到生效中的内容。"}</p>
          <div className="ls-row ls-heading"><h2>背景图</h2><span>全部场景共用 {imagesOf(doc).size} / 512 张</span></div>
          <div className="ls-strip">
           {own.images.map((h,i)=><div key={h} className={selected===h?"is-current":""}>
             <button aria-label={"预览背景 "+(i+1)} onClick={()=>slide(i)}>{links[h]?<img loading="lazy" src={links[h]} alt="" referrerPolicy="no-referrer"/>:h.slice(0,8)}</button>
             <button className="ls-remove" aria-label={"移除背景 "+(i+1)} onClick={()=>{update({images:own.images.filter(k=>k!==h)});slide(0)}}><X/></button>
           </div>)}
          </div>
          <div className="ls-buttons ls-actions">
            <button className="ls-primary" onClick={()=>open("travel")}><Images/>从世界传送选图</button>
            <button onClick={()=>open("upload")}><ImagePlus/>过场图库</button>
            <button disabled={!published.storageReady} onClick={()=>picker.current.click()}><Upload/>上传新图</button>
            <input hidden ref={picker} multiple type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{upload([...e.target.files]);e.target.value=""}}/>
          </div>
          <p>{!published.storageReady?"图片存储暂不可用。":"支持 JPG、PNG 和 WebP，单张不超过 8 MiB，单边不超过 4096 像素。"}移除只取消引用，保留图库原图。</p>
        </div>
        <div className="ls-side">
          <div className="ls-row ls-heading"><h2>提示文案</h2><span>{own.tips.length} / 2048 组</span></div>
          {!own.tips.length&&<div className="ls-default"><strong>{actual.tips.length?"沿用"+source("tips"):"暂无提示"}</strong><p>添加第一组提示后，这个场景将使用你填写的文案。删除全部提示即可恢复。</p></div>}
          <div className="ls-buttons"><input type="search" value={query} placeholder="搜索标题、正文和分类" onChange={e=>{search(e.target.value);paginate(0)}}/>
          <button onClick={()=>{setBulk("");open("bulk")}}>批量粘贴</button></div>
          {rows.map(([t,i])=><div className="ls-tip" key={i} onFocus={()=>chooseTip(i)}>
            <div className="ls-row"><button aria-pressed={i===tipIdx} onClick={()=>chooseTip(i)}>提示 {i+1}</button>
              <button className="ls-icon" aria-label={"删除提示 "+(i+1)} onClick={()=>{update({tips:own.tips.filter((_,k)=>k!==i)});chooseTip(0)}}><Trash2/></button></div>
            {own.mode==="paired"&&<label>搭配背景<select value={t.image||""} onChange={e=>editTip(i,{...t,image:e.target.value})}><option value="">选择本场景背景</option>{own.images.map((h,k)=><option key={h} value={h}>第 {k+1} 张 · {h.slice(0,8)}</option>)}</select></label>}
            <Timing value={t} change={v=>editTip(i,v)}/>
            <label>标题<input maxLength="18" value={t.title} placeholder="填写标题" onChange={e=>editTip(i,{...t,title:e.target.value})}/></label>
            {[0,1].map(k=><label key={k}>{k?"第二行（选填）":"第一行"}<input maxLength="36" value={t.lines[k]||""} placeholder={k?"选填第二行":"填写第一行"} onChange={e=>{const lines=[...t.lines];lines[k]=e.target.value;editTip(i,{...t,lines})}}/></label>)}
          </div>)}
          {pages>1&&<div className="ls-buttons"><button disabled={!activePage} onClick={()=>paginate(activePage-1)}>上页</button>{activePage+1} / {pages}<button disabled={activePage>=pages-1} onClick={()=>paginate(activePage+1)}>下页</button></div>}
          <button className="ls-add" disabled={own.tips.length>=2048} onClick={()=>{search("");paginate(Math.floor(own.tips.length/8));chooseTip(own.tips.length);update({tips:[...own.tips,{title:"",lines:["",""]}]})}}><Plus/>添加提示</button>
          <p>标题最多 18 字，每行最多 36 字。用 *星号* 标出需要高亮的词。</p>
          {actual.tips.length>1&&<button onClick={()=>chooseTip((tipIdx+1)%actual.tips.length)}>预览下一组提示 <ChevronRight/></button>}
        </div>
      </div>
    </fieldset>}
    {(modal==="travel"||modal==="upload")&&<Library client={client} published={published} initial={modal} doc={doc} links={links} own={own} close={()=>open("")} add={add}/>}
    {modal==="history"&&<Modal title="恢复历史版本" close={()=>open("")}>
      <p>恢复只更新本地草稿，发布会新增一个版本。</p>
      <div className="ls-buttons">{versions.map(v=><button key={v} disabled={!!busy} onClick={()=>restore(v)}>载入第 {v} 版</button>)}</div>
    </Modal>}
    {modal==="bulk"&&<Modal title="批量粘贴提示" close={()=>open("")}>
      <p>每行一条，用竖线或制表符分隔。顺序为标题、第一行、可选第二行、可选分类。可从表格直接粘贴。</p>
      <textarea rows={10} value={bulk} onChange={e=>setBulk(e.target.value)} aria-label="待导入文案"/>
      <p>有效 {parsed.tips.length} 条，需修改 {parsed.errors.length} 行。</p>
      {parsed.errors.slice(0,8).map(m=><p key={m}>{m}</p>)}
      <button className="ls-primary" disabled={!parsed.tips.length||!!parsed.errors.length||own.tips.length+parsed.tips.length>2048} onClick={()=>{update({tips:[...own.tips,...parsed.tips]});search("");paginate(Math.floor(own.tips.length/8));chooseTip(own.tips.length);open("")}}>加入草稿</button>
    </Modal>}
    {modal==="new"&&<Modal title="添加场景" close={()=>open("")}>
      <p>输入调用方使用的场景编号。以小写字母开头，可用小写字母、数字、下划线和短横线，最多 32 位。</p>
      <label>场景编号<input value={custom} maxLength="32" placeholder="例如 dungeon_boss" onChange={e=>name(e.target.value)}/></label>
      <div className="ls-row ls-end"><span>{keys.includes(custom.trim())?"这个场景已存在。":""}</span><button className="ls-primary" onClick={addScene} disabled={!validScene(custom.trim())||keys.includes(custom.trim())}>添加场景</button></div>
    </Modal>}
  </section>;
}
