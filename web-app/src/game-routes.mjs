export const routes = Object.freeze({
  direct: "直连",
  suqian: "BGP-1 · 宿迁 Super-01",
  ningbo: "BGP-2 · 宁波 Super-01",
  suqian03: "BGP-3 · 宿迁 Super-03",
  baoshan: "BGP-4 · 宝山-01",
});

export function routeSummary(view, isp = "") {
  const rows = new Map(Object.entries({...routes, unknown:"线路待确认"})
    .map(([key,name]) => [key,{key,name,online:0,values:[]}]));
  let online = 0, measured = 0;
  for (const player of view.Players || []) {
    if (player.Phase !== "ONLINE") continue;
    const sample = view.Network?.[player.ID];
    if (isp && (sample?.ISP || "未知") !== isp) continue;
    const row = rows.get(sample?.Route) ?? rows.get("unknown");
    online++;
    row.online++;
    if (Number.isInteger(sample?.Ping) && sample.Ping >= 0 && sample.Ping <= 60000) {
      measured++;
      row.values.push(sample.Ping);
    }
  }
  const summary = Array.from(rows.values(), ({key,name,online:count,values}) => {
    values.sort((a,b)=>a-b);
    const n = values.length, mid = Math.floor(n/2);
    return {key,name,count,n,
      median:n ? (values[mid]+values[Math.floor((n-1)/2)])/2 : null,
      p95:n ? values[Math.ceil(n*.95)-1] : null,
      high:values.filter(ms=>ms>=100).length,
      share:online ? count/online : 0};
  });
  return {online, measured, rows:summary.filter(r=>r.key!=="unknown" || r.count)};
}
