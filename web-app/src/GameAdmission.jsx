import React,{useEffect,useRef,useState} from "react";
import {Button,Field,PageHead,Modal,Badge} from "./components.jsx";
import {RefreshCw,Settings2,UserPlus} from "lucide-react";
import "./game-admission.css";
import RouteMonitor from "./RouteMonitor.jsx";
import PlayerNetwork, {LiveNetwork} from "./PlayerNetwork.jsx";

const endpoint="/api/v1/admin/game-admission";
const names={amiya:"阿米娅",login:"战区",mek:"科研",odyssey:"Odyssey"};
const phases={ONLINE:"在线",WAITING:"排队中",OFFERED:"已放行",JOINING:"正在进服",GRACE:"掉线保位中"};
const modes={open:"开放",paused:"暂停进入",return:"只许返回",closed:"未开放"};
const limits=[
 ["Total","全服人数上限",1,2000],["Warzone","战区人数上限",1,2000],["Research","科研人数上限",1,2000],
 ["Rate","每秒最多放行人数",1,100],["Parallel","同时加载人数上限",1,200],
 ["Offer","到号后连接时限",10],["Skip","排队失联跳过时间",8],["KeepQueue","排队断线保序时间",9],
 ["Reconnect","异常掉线保位时间",1],["Unknown","原因不明时保位时间",1],
 ["Transfer","跨服名额预占时间",16],["Reopen","维护后重连保序时间",1]
];
const scope={Total:"全服",Warzone:"战区",Research:"科研"};
const actions={rules:"调整放行策略",grant:"添加豁免",revoke:"撤销豁免",clean:"清理失效记录"};
const time=v=>v?new Date(v).toLocaleString("zh-CN",{hour12:false}):"—";
const duration=ms=>{const s=Math.max(0,Math.floor(ms/1000));return [Math.floor(s/60),s%60].map(v=>String(v).padStart(2,"0")).join(":")};
const spans=g=>Object.keys(scope).filter(k=>g[k]).map(k=>scope[k]).join("、");
function Grid({columns,children,empty}){return <div className="game-table"><table><thead><tr>{columns.map(c=><th key={c}>{c}</th>)}</tr></thead><tbody>
 {children?.length?children:<tr><td colSpan={columns.length}>{empty}</td></tr>}
 </tbody></table></div>}
export default function GameAdmission({client}){
 const accessModes={whitelist:"白名单审核",registered:"官网注册即可进服"};
 const [view,setView]=useState(null),[err,error]=useState(""),[edit,editing]=useState(null),[busy,setBusy]=useState(false);
 const [query,search]=useState(""),[page,show]=useState("排队详情"),[note,feedback]=useState("");
 const [network,inspect]=useState(null);
 const generation=useRef(0),polling=useRef(false);
 async function load(){
   if(polling.current)return;
   polling.current=true;
   const ticket=++generation.current;
   try{const r=await client.request(endpoint);if(ticket===generation.current){setView(r.data);error("")}}
   catch(e){if(ticket===generation.current)error(e.message)}
   finally{polling.current=false}
 }
 useEffect(()=>{load();const t=setInterval(()=>{if(!document.hidden)load()},3000);return()=>{generation.current++;clearInterval(t)}},[client]);
 const now=Date.now(), rules=view?.Policy;
 function open(action,ID=""){
   editing({Action:action,Revision:view.Revision,ID,Reason:"",Rules:rules,Grant:{Total:true,Warzone:true,Research:true,Name:"",Until:0}});
   feedback("");
 }
 async function save(){
   if(busy)return;
   setBusy(true);feedback("");
   try{
    const {lookup,verified,until,...data}=edit;
    if(data.Action==="rules"){
        if(data.Rules.Skip>=data.Rules.KeepQueue)throw Error("失联跳过时间必须短于排队断线保序时间。");
        const changes=limits.filter(([k])=>rules[k]!==data.Rules[k]).map(([k,label])=>label+" "+rules[k]+" → "+data.Rules[k]);
        for(const [k,n] of Object.entries(names))if(rules.Modes[k]!==data.Rules.Modes[k])changes.push(n+" "+modes[data.Rules.Modes[k]]);
        if(data.Rules.AccessMode!==rules.AccessMode)changes.push("进服条件 "+accessModes[rules.AccessMode]+" → "+accessModes[data.Rules.AccessMode]);
        if(data.Rules.Paused!==rules.Paused)changes.push(data.Rules.Paused?"暂停放行":"恢复放行");
        data.Reason=changes.join("，");
        if(!changes.length)throw Error("尚未修改设置。");
    }
    if(data.Action==="grant"){
        if(!verified||!data.ID)throw Error("请先核对游戏身份。");
        if(!spans(data.Grant))throw Error("请选择豁免范围。");
        data.Grant={...data.Grant,Until:until?new Date(until).getTime():0};
        if(until&&!(data.Grant.Until>now))throw Error("到期时间必须晚于当前时间。");
    }
    generation.current++;
    const r=await client.request(endpoint,{method:"POST",body:data});
    generation.current++;setView(r.data);editing(null);feedback("设置已保存");error("");
   }catch(e){feedback(e.message)}finally{setBusy(false)}
 }
 async function resolve(){
   setBusy(true);feedback("");
   try{const {data}=await client.request("/api/v1/admin/whitelist/resolve?gameId="+encodeURIComponent((edit.lookup||"").trim()));
     editing({...edit,verified:true,ID:data.uuid,Grant:{...edit.Grant,Name:data.name}});
   }catch(e){feedback(e.message)}finally{setBusy(false)}
 }
 const waiting=view?.Players?.filter(p=>p.Phase==="WAITING")||[];
 const rows=(page==="排队详情"?waiting:view?.Players||[]).map((p,i)=>({...p,rank:i+1}))
       .filter(p=>(p.Name+" "+p.ID).toLowerCase().includes(query.trim().toLowerCase()));
 const selected=edit&&edit.Action==="rules";
 return <section className="game-admission">
   <PageHead eyebrow="游戏服务" title="进服与排队" subtitle="每 3 秒刷新。跨服沿用全服名额，保位与待入服计入占用。">
     <Button secondary onClick={load}><RefreshCw size={15}/>刷新</Button>
     <Button disabled={!view} onClick={()=>open("rules")}><Settings2 size={16}/>容量与放行</Button>
   </PageHead>
   {(err||note&&!edit)&&<p role="status" className="ga-notice">{err||note}</p>}
   {view&&<>
    <div className="ga-metrics">{[["实际在线",view.Online],["普通名额",view.Used+" / "+rules.Total],["豁免在线",view.Bypass],["已放行待入服",view.Loading],["掉线保位",view.Grace],["排队人数",view.Waiting],["最久等待",waiting.length?duration(now-waiting[0].Since):"—"]].map(([k,v])=><div key={k}><span>{k}</span><strong>{v}</strong></div>)}</div>
    <div className="ga-head"><h2>节点</h2><Badge tone={view.Fresh&&!rules.Paused?"sage":"amber"}>{view.Maint?"维护保护":!view.Fresh?"网关未连接":rules.Paused?"已暂停放行":"正常放行"}</Badge>
      <Badge tone="sage">进服条件 · {accessModes[rules.AccessMode]||"白名单审核"}</Badge>
      <span>网关心跳　{time(view.LastSync)}</span></div>
    <Grid columns={["节点","运行状态","实际在线","普通名额","跨服预占","对局保位","豁免在线","节点心跳"]}>
    {Object.entries(names).map(([id,label])=>{const n=view.Nodes[id],max=id==="login"?rules.Warzone:id==="mek"?rules.Research:0;
     return <tr key={id}><td><b>{label}</b></td><td>{rules.Modes[id]!=="open"?modes[rules.Modes[id]]:n.Status==="OPEN"?max&&n.Used>=max?"已满":"运行中":"暂不可用"}</td>
     <td>{n.Online}</td><td>{n.Used}{max?" / "+max:""}</td><td>{n.Reserved}</td><td>{n.Grace}</td><td>{n.Bypass}</td><td>{time(n.Pulse)}</td></tr>})}
    </Grid>
    <div className="ga-head">{["排队详情","全部会话","线路监控","人数豁免","变更记录"].map(p=><Button secondary={page!==p} key={p} onClick={()=>show(p)}>{p}</Button>)}
     {page==="人数豁免"?<Button secondary onClick={()=>open("grant")}><UserPlus size={16}/>添加豁免</Button>:page!=="变更记录"&&page!=="线路监控"&&<input aria-label="搜索玩家" placeholder="玩家名或 UUID" value={query} onChange={e=>search(e.target.value)}/>}</div>
    {page==="线路监控"?<RouteMonitor view={view} unavailable={!!err}/>:
     page==="人数豁免"?<Grid columns={["游戏身份","豁免范围","有效期","原因","操作"]} empty="暂无豁免记录">{Object.entries(view.Grants).map(([id,g])=>
      <tr key={id}><td>{g.Name}<small>{id}</small></td><td>{spans(g)}</td><td>{g.Until?(g.Until<now?"已到期 · ":"")+time(g.Until):"长期有效"}</td><td>{g.Reason}</td><td><Button secondary onClick={()=>open("revoke",id)}>撤销豁免</Button></td></tr>)}</Grid>:
     page==="变更记录"?<Grid columns={["时间","变更人","操作","对象","详情"]} empty="暂无变更记录">{view.Audit?.map((e,i)=><tr key={i}><td>{time(e.At)}</td><td>{e.Actor}</td><td>{actions[e.Action]}</td><td>{e.Subject||"全服"}</td><td>{e.Reason}</td></tr>)}</Grid>:
     page==="全部会话"?<Grid columns={["玩家","状态","所在节点","网络与帧率","最后联络","操作"]} empty={query?"未找到匹配玩家":"当前没有记录"}>{rows.map(p=>
       <tr key={p.ID}><td><b>{p.Name}</b><small>{p.ID}</small></td>
       <td>{p.Phase==="WAITING"&&now-p.Seen>rules.Skip*1000?"暂时失联":phases[p.Phase]}
         {p.Phase==="WAITING"&&<small>已等待 {duration(now-p.Since)}</small>}
         {p.Phase!=="ONLINE"&&p.OfferedAt>0&&<small>获得名额 {time(p.OfferedAt)}</small>}</td>
       <td>{names[p.Node]||"—"}{p.Target&&<small>前往 {names[p.Target]||p.Target}</small>}</td>
       <td><LiveNetwork sample={view.Network?.[p.ID]}/></td>
       <td>{time(p.Seen)}{p.Phase!=="ONLINE"&&<small>有效期 {time(p.Until||p.KeepUntil)}</small>}</td>
       <td><Button secondary onClick={()=>inspect({id:p.ID,name:p.Name})}>查看网络</Button>
         {p.Phase==="WAITING"&&now>Math.max(p.Seen+rules.KeepQueue*1000,p.KeepUntil)&&<Button secondary onClick={()=>open("clean",p.ID)}>清理失效记录</Button>}</td></tr>)}</Grid>:
     <Grid columns={["顺位","玩家","状态","所在节点","目的地","已等待","获得名额","最后联络","有效期","操作"]} empty={query?"未找到匹配玩家":"当前没有记录"}>{rows.map(p=>
      <tr key={p.ID}><td>{page==="排队详情"?p.rank:"—"}</td><td>{p.Name}<small>{p.ID}</small></td>
      <td>{p.Phase==="WAITING"&&now-p.Seen>rules.Skip*1000?"暂时失联":phases[p.Phase]}</td><td>{names[p.Node]||"—"}</td><td>{names[p.Target]||"—"}</td>
      <td>{p.Phase==="WAITING"?duration(now-p.Since):"—"}</td><td>{time(p.OfferedAt)}</td><td>{time(p.Seen)}</td><td>{p.Phase==="ONLINE"?"—":time(p.Until||p.KeepUntil)}</td>
      <td>{p.Phase==="WAITING"&&now>Math.max(p.Seen+rules.KeepQueue*1000,p.KeepUntil)&&<Button secondary onClick={()=>open("clean",p.ID)}>清理失效记录</Button>}</td></tr>)}</Grid>}
   </>}
   {network&&<PlayerNetwork player={network} client={client} sample={view?.Network?.[network.id]} close={()=>inspect(null)}/>}
   {edit&&<Modal wide={selected} title={selected?"容量与放行":actions[edit.Action]} close={()=>{if(!busy){editing(null);feedback("")}}}>
    <form className="ga-form" onSubmit={e=>{e.preventDefault();save()}}>
     {selected?<>
      {rules.AccessMode&&<Field label="进服条件" hint={edit.Rules.AccessMode==="registered"?"仅允许与有效官网账号匹配的正版玩家进入。白名单和历史撤销均不参与判断，独立封禁仍有效。":"仅允许持有有效白名单的正版玩家进入。官网注册不会自动获得白名单。"}>
        <select disabled={busy} value={edit.Rules.AccessMode} onChange={e=>editing({...edit,Rules:{...edit.Rules,AccessMode:e.target.value}})}>
          {Object.entries(accessModes).map(([key,text])=><option key={key} value={key}>{text}</option>)}
        </select>
      </Field>}
      {edit.Rules.AccessMode!==rules.AccessMode&&<p role="status">保存后立即复核排队及待入服玩家，已在线玩家不受影响。白名单记录将保留。</p>}
      <label><input type="checkbox" checked={edit.Rules.Paused} onChange={e=>editing({...edit,Rules:{...edit.Rules,Paused:e.target.checked}})}/> 暂停放行新玩家，保留排队顺位</label>
      <div className="ga-fields">{limits.map(([key,label,min,max])=>
         <Field key={key} label={label+(max?"":"（秒）")} type="number" min={min} max={max||1800} required value={edit.Rules[key]||""} onChange={e=>editing({...edit,Rules:{...edit.Rules,[key]:Number(e.target.value)}})}/>)}</div>
      <div className="ga-fields">{Object.entries(names).map(([id,name])=><Field key={id} label={name}><select value={edit.Rules.Modes[id]} onChange={e=>editing({...edit,Rules:{...edit.Rules,Modes:{...edit.Rules.Modes,[id]:e.target.value}}})}>{Object.entries(modes).map(([k,text])=><option key={k} value={k}>{text}</option>)}</select></Field>)}</div>
      <p>降低上限不会移出现有玩家。开放节点仍需通过现场维护、数据恢复和就绪检查。</p>
     </>:edit.Action==="grant"?<>
       <Field label="正版游戏名" value={edit.lookup||""} disabled={busy} onChange={e=>editing({...edit,lookup:e.target.value,ID:"",verified:false})}/>
       <Button secondary disabled={busy} onClick={resolve}>核对游戏身份</Button>
       {edit.verified&&<p>{edit.Grant.Name}　{edit.ID}</p>}
       <div className="ga-head">{Object.entries(scope).map(([k,n])=><label key={k}><input type="checkbox" checked={edit.Grant[k]} onChange={e=>editing({...edit,Grant:{...edit.Grant,[k]:e.target.checked}})}/> {n}人数豁免</label>)}</div>
       <Field label="到期时间（留空则长期有效）" type="datetime-local" value={edit.until||""} onChange={e=>editing({...edit,until:e.target.value})}/>
       <p>按游戏 UUID 生效。已有授权将被替换。通行许可、维护和对局规则仍然生效。</p>
     </>:<p>确认{actions[edit.Action]}？　{view.Grants[edit.ID]?.Name||edit.ID}</p>}
     {!selected&&<Field label="变更原因" required maxLength={96} value={edit.Reason} onChange={e=>editing({...edit,Reason:e.target.value})}/>}
     {note&&<p role="alert">{note}</p>}
     <div className="ga-head"><Button secondary disabled={busy} onClick={()=>{editing(null);feedback("")}}>取消</Button>
       <Button type="submit" disabled={busy||edit.Action==="grant"&&!edit.verified}>{selected?"保存设置":"确认"}</Button></div>
    </form>
   </Modal>}
 </section>
}
