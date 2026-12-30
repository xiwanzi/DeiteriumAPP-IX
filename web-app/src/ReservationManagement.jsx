import React, { useCallback, useEffect, useRef, useState } from "react";
import { CalendarCheck, RefreshCw, Users, ShieldCheck, Send } from "lucide-react";
import { Button, PageHead, Modal } from "./components.jsx";
import "./reservation-admin.css";

const labels = {
  SCHEDULED:"已排期", RUNNING:"结算中", CATCH_UP:"到场期结束，核对回执", TIME_CONFLICT:"时间冲突，暂停发奖", RULE_CONFLICT:"规则冲突，暂停发奖",
  PENDING:"待发", LEASED:"投递中", MAILED:"已寄出", DONE:"已到账", RETRY:"待重试", REVIEW:"待核对", MAPPING:"待确认奖品",
  credit:"信用点",limited:"限定补给券",pioneer:"拓荒者",printstream_skin:"彗星印花集",weapon_xp_card_rare:"高级武器经验卡",weapon_xp_card_advanced:"中级武器经验卡",pass_ration:"进阶通行证"
};
const endpoint = "/api/v1/admin/reservation";
const phases = { draft: "未开放", open: "预约中", paused: "已暂停", frozen: "已锁定" };
const date = (stamp) => new Date(stamp).toLocaleString("zh-CN", {
  timeZone: "Asia/Shanghai", month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",
});

export default function ReservationManagement({ client }) {
  const [data,setData]=useState(null);
  const [error,setError]=useState("");
  const [query,setQuery]=useState("");
  const [filter,setFilter]=useState({q:"",page:1});
  const [confirm,setConfirm]=useState(null);
  const [busy,setBusy]=useState(false);
  const serial=useRef(0);
  const boostRequest=useRef(null);
  const submitting=useRef(false);
  const read=useCallback(async()=>{
    const current=++serial.current;
    try{
      const result=await client.request(endpoint+"?"+new URLSearchParams(filter));
      if(current!==serial.current)return;
      setData(result.data);setError("");
    }catch(e){
      if(current===serial.current){setError(e.message);setData(null)}
    }
  },[client,filter]);
  useEffect(()=>{
    read();
    const tick=()=>{if(!document.hidden)read()};
    const id=setInterval(tick,15000);
    document.addEventListener("visibilitychange",tick);
    return ()=>{serial.current++;clearInterval(id);document.removeEventListener("visibilitychange",tick)};
  },[read]);
  async function toggle(){
    if(busy||!confirm||submitting.current)return;
    submitting.current=true;
    setBusy(true);
    try{
      const requestId=confirm==="boost10"?(boostRequest.current??=crypto.randomUUID()):crypto.randomUUID();
      await client.request(endpoint+"/"+confirm,{method:"POST",body:{requestId}});
      if(confirm==="boost10")boostRequest.current=null;
      await read();
    }catch(e){
      await read();setError(e.message);
    }finally{submitting.current=false;setBusy(false);setConfirm(null)}
  }
  const open=data?.phase==="open";
  const locked=data?.phase==="frozen";
  const action=open?"暂停预约":data?.phase==="paused"?"恢复预约":"开放预约";
  const milestones=data?.rules.milestones||[];
  const next=milestones.find(x=>x.at>data.count);
  const pages=Math.max(1,Math.ceil((data?.matches||0)/25));
  return <section className="ix-reservations">
    <PageHead eyebrow="OPEN BETA" title="公测预约"
      subtitle={data?phases[data.phase]+" · 北京时间 "+date(data.cutoff)+" 截止 · 每 15 秒更新":"活动进度与玩家记录"}>
      <Button secondary onClick={read}><RefreshCw size={16}/>刷新</Button>
      {data&&!locked&&<Button secondary={open} disabled={busy} onClick={()=>setConfirm(open?"pause":"open")}>{action}</Button>}
    </PageHead>
    {error&&<p role="alert">{error}</p>}
    {!data&&!error&&<p>正在同步活动数据…</p>}
    {data&&<>
      <div className="ix-stats">
        {[[CalendarCheck,"真实有效预约",data.actual,locked?"名单已锁定":"按游戏档案去重"],
          [CalendarCheck,"官方增加",data.official,"计入里程碑"],
          [CalendarCheck,"里程碑总数",data.count,"真实有效预约与官方增加合计"],
          [ShieldCheck,"已验证账号",data.verified,"在有效预约中"],
          [Users,"小队总数",data.squads,data.full+" 支满员"],
          [Send,"通过链接入队",data.accepted,"累计入队次数，含已退队记录"]
        ].map(([Icon,name,n,detail])=><div key={name}><span><Icon size={17}/> {name}</span><strong>{n.toLocaleString()}</strong><small>{detail}</small></div>)}
      </div>
      <section className="ix-record">
        <header><h2>全服里程碑</h2><span>{!next?"全部达成":locked?"已截止":"距 "+next.at+" 人还差 "+(next.at-data.count)+" 人"}</span></header>
        {open&&<Button secondary disabled={busy} onClick={()=>setConfirm("boost10")}>官方增加 +10</Button>}
        <div className="ix-levels">{milestones.map(item=><div key={item.at} data-hit={item.at<=data.count}>
          <b>{item.at} 人</b><span>{item.reward}</span><small>{item.at<=data.count?"已达成":"未达成"}</small>
        </div>)}</div>
        <details><summary>查看小队奖励及结算说明</summary>
          <ul>{data.rules.squad.map(item=><li key={item.reward}>{item.at} 人 · {item.reward}</li>)}</ul>
          <p>全服奖励按冻结时的展示人数逐档结算。开服后 30 天内实际进服并完成验证的队员按到场人数逐档获奖，晚到成员补齐前档。</p>
          {data.settlement&&<>
            <p>{data.settlement.paused?"发奖已暂停":labels[data.settlement.status]} · 开服 {date(data.settlement.opensAt)} · 到场截止 {date(data.settlement.closesAt)} · 已到场 {data.settlement.arrived} 人</p>
            <p>下次结算核对 {date(data.settlement.nextCheck)} {data.settlement.lastCheck&&" · 最近检查 "+date(data.settlement.lastCheck)}</p>
            <p>{Object.entries(data.settlement.counts).map(([state,n])=>(labels[state]||state)+" "+n+" 笔").join(" · ")}</p>
          </>}
        </details>
      </section>
      <section className="ix-record">
        <header><h2>预约名单 <small>{data.matches} 人</small></h2>
          <form onSubmit={e=>{e.preventDefault();setFilter({q:query.trim(),page:1})}}>
            <input type="search" placeholder="游戏 ID 或队长" aria-label="游戏 ID 或队长" maxLength={16} value={query} onChange={e=>setQuery(e.target.value)}/>
            <Button type="submit" secondary>查询</Button>
          </form>
        </header>
        <div className="ix-table"><table>
        <thead><tr>{["游戏 ID","预约时间（北京）","账号状态","队长","小队席位"].map(x=><th key={x}>{x}</th>)}</tr></thead>
        <tbody>{data.players.map(p=><tr key={p.gameId+p.bookedAt}>
          <td>{p.gameId}</td><td>{date(p.bookedAt)}</td><td>{!p.valid?"档案异常":p.arrived?"已验证并到场":p.verified?"已验证":"待进服验证"}
            {p.rewards?.length>0&&<details>
              <summary>奖励明细（{p.rewards.length}）</summary>
              {p.rewards.map(r=><p key={r.orderId}>{r.source==="squad"?"小队":"里程碑"} {r.tier} 人 · {labels[r.item]||r.item} × {r.quantity} · {labels[r.state]||r.state}<br/>
                {r.orderId} · 已尝试 {r.attempts} 次 {r.detail} {r.retryAt&&" · 下次核对 "+date(r.retryAt)}</p>)}
            </details>}
          </td>
          <td>{p.leader?<button className="text-button" onClick={()=>{setQuery(p.leader);setFilter({q:p.leader,page:1})}}>{p.leader}</button>:"—"}</td>
          <td>{p.size?(p.seat===1?"队长":"队员")+" · "+p.size+"/4":"未组队"}</td>
        </tr>)}</tbody></table></div>
        {!data.players.length&&<p>{filter.q?"未找到对应的玩家或小队。":"尚无预约记录。"}</p>}
        <footer><Button secondary disabled={filter.page<=1} onClick={()=>setFilter({...filter,page:filter.page-1})}>上一页</Button>
          {filter.page} / {pages}
          <Button secondary disabled={filter.page>=pages} onClick={()=>setFilter({...filter,page:filter.page+1})}>下一页</Button></footer>
      </section>
    </>}
    {confirm&&<Modal title={confirm==="boost10"?"增加 10 点里程碑进度？":confirm==="open"?"开放公测预约？":"暂停公测预约？"} close={()=>!busy&&setConfirm(null)}>
      <p>{confirm==="boost10"?"此操作计入官方增加，并同步更新玩家端里程碑。":confirm==="open"?"开放后，登录官网的玩家可以立即预约、发起邀请并组队。":"暂停后，玩家可以查看已有记录，暂时不能提交预约或修改小队。原定截止时间不变。"}</p>
      <Button onClick={toggle} disabled={busy}>{busy?"正在提交…":"确认"}</Button>
    </Modal>}
  </section>;
}
