export const scopes = {
  database: '数据库', world: '游戏世界', full: '完整备份',
  release: '发版前备份', fixed: '手动固定'
}
const messages = {
  maintenance_not_armed:'今日维护预检未通过，跳过停服',maintenance_reserved:'固定维护时段内不接受手动停服',
  notice_missing:'倒计时不完整，已中止停服',first_notice_missed:'错过 05:00 公告，今日不执行固定维护',
  gateway_not_acknowledged:'网关未确认，请检查登录和跨服限制',save_unconfirmed:'玩家存档未确认，禁止采集为完整档',
  source_presence_requires_review:'导出前后业务数据有变化，需重新核验',
  request_expired:'请求过期，请在确认后重新提交',
  players_online:'仍有玩家在线，等待下个空服窗口',live_sessions:'仍有活跃会话，稍后重试',
  connections:'仍有玩家连接',low_space:'磁盘空间不足，请检查备份机',
  incomplete_sources:'部分内容采集失败，上次完整备份仍保留',
  failed_gate:'未能确认维护窗口，未停服',stop_disabled:'已禁用自动停服',
  watchdog_missing:'游戏机自恢复任务未就绪',restart_pending:'请检查子服启动状态',
  control_unreachable:'无法联系控制端',all_sources_failed:'没有成功采集的数据源',
  sqlite_integrity:'Login 数据库校验未通过',content_mismatch:'文件摘要不一致，禁止回档',
  failed_resume:'请立即检查子服是否已恢复运行',failed_pause:'未进入空服窗口',
  no_complete_source:'所选备份已过期，重新选择时间',new_target_required:'已存在取回目录，请先检查上次结果'
}
export function explain(code) {
  return messages[code] || (code ? '任务未通过，请在备份机检查日志（'+code+'）' : '暂无失败记录')
}
export function bytes(n) {
  if (!Number.isFinite(n)) return '—'
  if (n < 2**30) return (n/2**20).toFixed(1)+' MiB'
  return n >= 2**40 ? (n/2**40).toFixed(2)+' TiB' : (n/2**30).toFixed(2)+' GiB'
}
export function date(v) {
  if (!v || !Number.isFinite(Date.parse(v))) return '暂无记录'
  return new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(v))
}
export function summary(s, now=Date.now()) {
  const age=v=>v && Number.isFinite(Date.parse(v)) ? now-Date.parse(v) : Infinity
  const offline=!s.configured || age(s.updated)>900000 || age(s.updated)<-60000
  const issues=[]
  if (offline) issues.push(!s.configured ? '备份服务尚未接入' : '状态已过期，请核实备份机是否仍在运行。长任务结束前可能暂时没有新状态。')
  if (s.low) issues.push('剩余容量不足')
  if (s.failures>=3) issues.push('已连续失败 '+s.failures+' 次')
  if (s.enabled && age(s.database)>7200000) issues.push('超过两小时无数据库完整记录')
  if (s.enabled && s.fullEnabled && age(s.full)>36*3600000) issues.push('缺少近期整服副本')
  if (s.missing?.length) issues.push('缺少 '+s.missing.map(k=>({mysql:'游戏库',mariadb:'业务库',sqlite:'Login 数据',players:'玩家文件',resources:'版本资源','linux-files':'业务文件'}[k]||k)).join('、'))
  if(s.reopen) issues.push('子服尚未就绪，请检查自动恢复')
  return {offline,issues,busy:offline || !!s.pending || !!s.maintenance || !!s.reopen}
}
export async function callDaily(client, action, batch, part) {
  const response=await client.request('/api/v1/admin/backups/daily',action ? {method:'POST',body:{action,batch,part}} : {})
  return response?.data ?? response
}

const databases = [
  ['mysql', '游戏四库'], ['mariadb', '业务数据库'], ['sqlite', 'Login 两库']
]
const maps = [
  ['amiya', 'Amiya 主世界'], ['mek', 'MEK 工业世界'],
  ['odyssey', 'Odyssey 副本'], ['login', 'Login 大厅与地图']
]
const players = ['players', '玩家快照与待办文件']
const fullScopes = ['full','fixed','release']

// The daily endpoint accepts one source per extraction, or the entire batch.
export function partsFor(scope) {
  const all = ['', '整份副本']
  if (scope === 'database') return [all, ...databases]
  if (scope === 'world') return [all, ...maps, players]
  return fullScopes.includes(scope) ? [all, ...maps, ...databases, players] : []
}

export function confirmedDatabase(proof) {
  return proof?.stage === 'verified' && proof.kind === 'database' && proof.passed === true
}

export function backupRecords(state) {
  const points = (state.points ?? []).filter(p=>p?.batch && Number.isFinite(Date.parse(p.at)) && partsFor(p.scope).length)
  // Older status payloads have no snapshot ID on proofs. Never guess across ambiguous times.
  return points.map(p=>{
    const same = x=>x.scope === p.scope && Date.parse(x.at) === Date.parse(p.at)
    const verified = points.filter(same).length === 1 &&
      state.proofs?.some(x=>same(x) && confirmedDatabase(x.proof)) === true
    return {...p, verified}
  }).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))
}

export function canSubmit(state, permissions, job) {
  if (!job || summary(state).busy) return false
  const admin = permissions.includes('platform.admin')
  if (!admin && !permissions.includes('backup.manage')) return false
  const {action, batch, part} = job
  if (action === 'extract' || action === 'unpin') {
    const source = state.points?.find(p=>p.batch === batch)
    if (!source || source.at !== job.at || source.scope !== job.scope) return false
    if (action === 'unpin') return source.scope === 'fixed' && !!source.pinned
    return (admin || permissions.includes('backup.rollback')) &&
      partsFor(source.scope).some(([code])=>code === part)
  }
  if (action === 'disable') return state.enabled === true
  if (action === 'enable') return state.enabled === false
  return action === 'database' || (state.fullEnabled === true && ['world',...fullScopes].includes(action))
}
