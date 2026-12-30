import React, {useEffect, useState} from "react";
import {ArrowLeft, Network, RefreshCw} from "lucide-react";
import {Button, Modal} from "./components.jsx";
import {CopyButton} from "./AdminPrimitives.jsx";
import "./player-network.css";

const routes = {direct:"直连", suqian:"宿迁 BGP", ningbo:"宁波 BGP"};
const when = ms => new Date(ms).toLocaleString("zh-CN", {hour12:false});

export function LiveNetwork({sample}) {
  if (!sample) return <span className="pn-muted">—</span>;
  const {Ping, FPS, Route, ISP} = sample;
  return <div className="pn-live">
    <b>{Ping == null ? "—" : Ping+" ms"}</b>
    <span>{FPS == null ? "— FPS" : FPS+" FPS"}</span>
    <small>{[routes[Route], ISP].filter(Boolean).join(" · ") || "线路待确认"}</small>
  </div>;
}

function Address({value, select, label}) {
  return <div className="pn-address">
    <span>{label}</span>
    {value ? <>
      <button type="button" title="查看同 IP 账号" onClick={()=>select(value)}>{value}</button>
      <CopyButton compact label={label} value={value}/>
    </> : <span>{label==="游戏 IP" ? "未获取或未透传" : "未收到"}</span>}
  </div>;
}

export default function PlayerNetwork({client, player, sample, close}) {
  const {id,name} = player;
  const [ip,select] = useState("");
  const [revision,reload] = useState(0);
  const [result,set] = useState(null);
  const [error,fail] = useState("");
  const endpoint = "/api/v1/admin/player-network/"+encodeURIComponent(id);
  useEffect(()=>{
    let active = true;
    const path = ip ? endpoint+"/shared" : endpoint;
    client.request(path, ip ? {method:"POST",body:{address:ip}} : {})
      .then(r=>{if(active)set(r.data)})
      .catch(e=>{if(active)fail(e.message || "读取失败")});
    return ()=>{active=false};
  },[client,endpoint,ip,revision]);
  function load(value) {
    set(null);fail("");select(value);reload(n=>n+1);
  }
  return <Modal title={name+" · 玩家网络"} close={close} className="pn-modal" wide>
    <div className="pn-wrap">
      <div className="pn-head">
        <div><Network size={16}/><code>{id}</code><CopyButton compact label="UUID" value={id}/></div>
        <Button secondary onClick={()=>load(ip)}><RefreshCw size={14}/>刷新记录</Button>
      </div>
      {sample && !ip && <div className="pn-summary">
        {[["游戏延迟",sample.Ping==null?"—":sample.Ping+" ms"],["客户端帧率",sample.FPS==null?"—":sample.FPS+" FPS"],
          ["客户端线路",routes[sample.Route]||"—"],["运营商",sample.ISP||"—"]].map(([k,v])=>
            <div key={k}><span>{k}</span><strong>{v}</strong></div>)}
      </div>}
      {ip ? <>
        <div className="pn-head"><Button secondary onClick={()=>load("")}><ArrowLeft size={14}/>返回登录记录</Button><code>{ip}</code></div>
        <h3>近 30 天使用过同一 IP 的其他账号</h3>
        <p>按登录连接去重，含游戏和 HTTPS 两种来源。家庭、校园或运营商共享出口可能对应多人。</p>
      </> : <>
        <h3>最近登录</h3>
        <p>近 30 天，最多 20 次。点击地址查看同 IP 账号。HTTPS 出口由后台在客户端连接时获取，可能与游戏 IP 不同。</p>
      </>}
      {error ? <p role="alert">{error}</p> : !result ? <p role="status">正在读取…</p> :
       ip ? <>
         {result.items.map(m=><div key={m.uuid} className="pn-match">
           <div><strong>{m.name}</strong><code>{m.uuid}</code></div>
           <div><strong>{m.count} 次</strong><time>{when(m.at)}</time></div>
         </div>)}
         {!result.items.length && <p className="pn-empty">没有其他账号使用过该地址</p>}
         {result.more && <p>仅显示最近的 50 个账号。</p>}
       </> : <>
         {result.map((v,i)=><div className="pn-visit" key={i}>
           <time>{when(v.at)}{v.current && <small>本次连接</small>}</time>
           <div>
             <Address value={v.game} label="游戏 IP" select={load}/>
             <Address value={v.https} label="HTTPS 出口" select={load}/>
           </div>
         </div>)}
         {!result.length && <p className="pn-empty">近 30 天暂无可用的公网地址记录</p>}
       </>}
    </div>
  </Modal>;
}
