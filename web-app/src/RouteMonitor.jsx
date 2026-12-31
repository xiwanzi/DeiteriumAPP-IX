import React, {useState} from "react";
import {routeSummary} from "./game-routes.mjs";

const ms = value => value == null ? "—" : value+" ms";

export default function RouteMonitor({view, unavailable}) {
  const [isp,filter] = useState("");
  if (unavailable || !view.Fresh) return <p className="ga-notice">实时数据暂不可用，等待网关同步。</p>;
  const {online,measured,rows} = routeSummary(view,isp);
  const providers = ["电信","联通","移动","教育网","多网","未知"];
  return <section className="ga-route" aria-label="线路监控">
    <div className="ga-head">
      <h2>在线线路分布</h2>
      <span>在线 {online} 人 · 有延迟样本 {measured} 人</span>
      <select aria-label="按运营商筛选" value={isp} onChange={e=>filter(e.target.value)}>
        <option value="">全部运营商</option>
        {providers.map(name=><option key={name}>{name}</option>)}
      </select>
    </div>
    <div className="game-table"><table>
      <thead><tr>{["接入线路","在线人数","在线占比","有效样本","延迟中位数","P95 延迟","≥ 100 ms"].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.map(r=><tr key={r.key}>
        <td><b>{r.name}</b></td><td>{r.count}</td>
        <td><div className="ga-share"><progress aria-label={r.name+"在线占比"} value={r.share} max="1"/>
          {online ? (r.share*100).toFixed(1)+"%" : "—"}</div></td>
        <td>{r.n}</td><td>{ms(r.median)}</td><td className={r.p95>=100?"ga-route-high":undefined}>{ms(r.p95)}</td>
        <td className={r.high?"ga-route-high":undefined}>{r.n ? r.high+" 人" : "—"}</td>
      </tr>)}</tbody>
    </table></div>
    <p>每名在线玩家只计最近 25 秒内的最新游戏延迟。线路由客户端上报，未上报的单列。暂无样本时无法判断线路质量。</p>
  </section>;
}
