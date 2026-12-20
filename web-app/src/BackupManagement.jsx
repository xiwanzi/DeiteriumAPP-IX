import React, {useCallback, useEffect, useRef, useState} from 'react'
import {
  AlertTriangle, Archive, ArchiveRestore, Backpack, CalendarClock, Check, ChevronDown,
  ChevronLeft, ChevronRight, CircleCheck, Clock3, Database, FolderOpen, Globe2,
  HardDrive, History, Info, Layers3, Pin, Plus, RefreshCw, ShieldCheck
} from 'lucide-react'
import PlayerSnapshots from './PlayerSnapshots.jsx'
import BackupDialog from './BackupDialog.jsx'
import RecoveryPanel, {RecoveryResult} from './RecoveryPanel.jsx'
import {
  scopes, explain, date, bytes, summary, callDaily,
  partsFor, backupRecords, canSubmit, confirmedDatabase, recoveryBlock, submitRecovery
} from './backup-api.js'

const kinds = {
  database: [Database, '游戏四库、业务库和 Login 两库'],
  world: [Globe2, '四服地图、玩家快照和版本资源'],
  full: [Layers3, '数据库、世界、玩家文件和版本资源'],
  release: [Archive, '发版前的完整副本，保留最近 3 版'],
  fixed: [Pin, '完整副本，保留至手动解除']
}
const pageSize = 6

export function BackupNotice({client}) {
  const [notice, setNotice] = useState('')
  useEffect(()=>{
    let live = true
    callDaily(client).then(state=>{
      if (live && state.configured) setNotice(summary(state).issues.join(' · '))
    }).catch(()=>{})
    return ()=>{live = false}
  }, [client])
  return notice ? <a className="bk-overview-link" href="/admin?section=backups">备份需要处理　{notice}　查看</a> : null
}

function KindIcon({kind}) {
  const Icon = kinds[kind][0]
  return <span className={'bk-kind '+kind}><Icon size={17}/></span>
}

function Metrics({state:s}) {
  const latest = s.proofs?.find(p=>confirmedDatabase(p.proof))
  const items = [
    [Database,'最近数据库备份',date(s.database),s.enabled ? '下次 '+date(s.next) : '自动备份已暂停'],
    [Layers3,'最近整服备份',date(s.full),s.fullEnabled ? (s.enabled ? '每天 06:00 维护' : '维护已暂停') : '整服未启用'],
    [ShieldCheck,'已验证的数据库',date(latest?.at),latest ? '已在隔离库导入核对' : '尚无导入验证记录'],
    [HardDrive,'仓库占用',bytes(s.used),'磁盘可用 '+bytes(s.free)]
  ]
  return <div className="bk-metrics">
    {items.map(([Icon,key,value,hint])=><div key={key}>
      <div><Icon size={16}/>{key}</div><strong>{value}</strong><small>{hint}</small>
    </div>)}
  </div>
}

function Detail({point, manage, readBack, blocked, onAsk, lock}) {
  const [part, setPart] = useState('')
  const options = partsFor(point.scope)
  const label = options.find(([code])=>code === part)?.[1]
  const target = {batch:point.batch, at:point.at, scope:point.scope}
  return <div className="bk-detail">
    <h3><ArchiveRestore size={18}/> 取回副本</h3>
    <div className="bk-summary">
      <span>{date(point.at)} · {scopes[point.scope]}</span>
      <p>{kinds[point.scope][1]}</p>
    </div>
    <label>取回内容
      <select value={part} aria-label="取回内容" onChange={e=>{lock(point.batch); setPart(e.target.value)}}>
        {options.map(([code,name])=><option value={code} key={code}>{name}</option>)}
      </select>
    </label>
    <div className="bk-destination"><FolderOpen size={17}/><div><b>备份机 · 隔离目录</b>
      <p>仅取回文件，正式服保持运行，现有数据不变。</p></div></div>
    {!readBack && <p className="bk-reason">取回副本需要备份管理和回档权限。</p>}
    <button className="d9primary" disabled={blocked || !readBack || !label}
      onClick={()=>onAsk({...target, action:'extract', part, label})}>取回到隔离目录</button>
    {point.pinned && point.scope==='fixed' && <button disabled={!manage || blocked}
      onClick={()=>onAsk({...target, action:'unpin'})}>解除固定保留</button>}
    <details><summary><Info size={14}/> 取回与回档的区别<ChevronDown size={14}/></summary>
      <p>取回只复制文件。要替换正式数据，请从上方选择玩家背包、地图回档或整服回档。数据库单独取回后需要人工核对。</p>
      <p>批次 <code>{point.batch}</code></p>
    </details>
  </div>
}

function HistoryPanel({records, ...detailProps}) {
  const [filter, setFilter] = useState('')
  const [selection, select] = useState('')
  const history = useRef(null)
  function chooseRow(batch) {
    select(batch)
    const panel = history.current
    if (panel && panel.clientWidth < 736) {
      requestAnimationFrame(()=>panel.querySelector('.bk-detail')?.scrollIntoView({block:'nearest'}))
    }
  }
  const filtered = records.filter(p=>!filter || p.scope === filter)
  const current = selection ? filtered.find(p=>p.batch === selection) : filtered[0]
  const index = current ? filtered.indexOf(current) : 0
  const page = Math.floor(index/pageSize)
  const pages = Math.ceil(filtered.length/pageSize)
  return <div className="bk-history" ref={history}>
    <div className="bk-history-main">
      <div className="bk-row bk-history-head">
        <h3>可用副本 <small>{filtered.length} 份</small></h3>
        <select aria-label="筛选备份类型" value={filter} onChange={e=>{setFilter(e.target.value); select('')}}>
          <option value="">全部类型</option>
          {Object.entries(scopes).map(([kind,label])=><option key={kind} value={kind}>{label}</option>)}
        </select>
      </div>
      <div className="bk-cols bk-labels"><span>备份时间</span><span>类型</span><span>状态</span></div>
      {filtered.slice(page*pageSize,(page+1)*pageSize).map(p=>
        <button key={p.batch} className="bk-cols bk-record" aria-pressed={p.batch===current?.batch}
          onClick={()=>chooseRow(p.batch)}>
          <span className="bk-time">{date(p.at)}</span>
          <span><KindIcon kind={p.scope}/>{scopes[p.scope]}{p.pinned && <Pin size={13} aria-label="已固定"/>}</span>
          {p.verified ? <span className="bk-verified"><ShieldCheck size={15}/>数据库已验证</span>
            : <span className="bk-ok"><CircleCheck size={14}/>已入仓</span>}
          <ChevronRight size={15}/>
        </button>)}
      {!filtered.length && <div className="bk-empty">暂时没有符合条件的备份</div>}
      {pages>1 && <div className="bk-pages">
        <small>第 {page+1} / {pages} 页</small>
        <button aria-label="上一页" disabled={!page} onClick={()=>select(filtered[(page-1)*pageSize].batch)}><ChevronLeft size={16}/></button>
        <button aria-label="下一页" disabled={page+1===pages} onClick={()=>select(filtered[(page+1)*pageSize].batch)}><ChevronRight size={16}/></button>
      </div>}
    </div>
    {current ? <Detail key={current.batch} point={current} lock={select} {...detailProps}/> :
      <div className="bk-empty">{selection ? '选中的副本已过期，请重新选择。' : '选中备份后可查看取回范围'}</div>}
  </div>
}

function ActionDialog({request, state, permissions, onClose, submit, working, error}) {
  const [kind, choose] = useState('database')
  const [pinned, pin] = useState(false)
  const create = request.action === 'create'
  const plan = request.action === 'schedule'
  const job = create ? {action:pinned ? 'fixed' : kind} :
    plan ? {action:request.enabled ? 'disable' : 'enable'} : request
  const {action} = job
  const title = create ? '立即备份' : plan ? '自动备份' :
    action==='unpin' ? '解除固定保留' : '确认取回副本'
  const button = create ? (kind==='database' ? '开始备份' : '确认空服停机备份') :
    plan ? (request.enabled ? '暂停自动备份' : '开启自动备份') :
    action==='unpin' ? '确认解除' : '确认取回'
  const allowed = !error && canSubmit(state, permissions, job)
  return <BackupDialog title={title} onClose={onClose} busy={working}>
    {create && <>
      <div className="bk-kinds">
        {['database','world','full','release'].map(k=>
          <button key={k} aria-pressed={kind===k} disabled={working || (k!=='database' && !state.fullEnabled)}
            onClick={()=>{choose(k);pin(false)}}>
            <KindIcon kind={k}/>
            <span><b>{scopes[k]}</b><small>{kinds[k][1]}</small></span>
            {kind===k && <Check size={17}/>}
          </button>)}
      </div>
      {kind==='full' && <label className="bk-pin"><input type="checkbox" checked={pinned} disabled={working} onChange={e=>pin(e.target.checked)}/> 固定保留，直到手动解除</label>}
      <p className="bk-hint">{kind==='database' ? '可以在线采集，无需玩家退出。' :
        '仅空服时执行。有玩家在线将跳过。本次会保存并暂时关闭运行中的子服，采集后自动开服。'}</p>
    </>}
    {plan && <>
      <div className="bk-schedule">
        <b>数据库</b><span>每小时第 15 分钟，保留 48 个小时点和 7 个日点</span>
        <b>整服</b><span>{state.fullEnabled ? '每天 05:00 起公告，06:00 维护，保留 7 个日点和 4 个周点' : '整服维护未启用'}</span>
        <b>发版前</b><span>手动创建，保留最近 3 版</span>
        <b>最近取回</b><span>{date(state.lastExtracted)}</span>
        <b>最近导入</b><span>{date(state.lastImported)}</span>
      </div>
      <p className="bk-hint">{request.enabled?'暂停后将停止定时备份和自动维护，已有副本保留。':'开启后将按以上计划自动执行。'}</p>
    </>}
    {!create && !plan && <>
      <div className="bk-schedule">
        <b>备份时间</b><span>{date(job.at)} · 北京时间</span>
        <b>副本类型</b><span>{scopes[job.scope]}</span>
        {action==='extract' && <><b>取回内容</b><span>{job.label}</span></>}
        <b>批次</b><code>{job.batch}</code>
      </div>
      <p className="bk-hint">{action==='extract' ?
        '文件只写入备份机的隔离目录。不会停服，也不会改动玩家数据。' :
        '解除后将按普通保留策略自动过期。'}</p>
    </>}
    {(!allowed || error) && <p role="alert">{error || '权限、备份状态或可用副本已变化。请关闭窗口并重新核对。'}</p>}
    <div className="bk-actions">
      <button onClick={onClose} disabled={working}>取消</button>
      <button className={action==='disable'||action==='unpin'?'bk-danger':'d9primary'}
        onClick={()=>submit(job)} disabled={working || !allowed}>{working?'正在提交…':button}</button>
    </div>
  </BackupDialog>
}

export default function BackupManagement({client,user}) {
  const [state,setState] = useState(null)
  const [error,setError] = useState('')
  const [notice,notify] = useState('')
  const [working,setWorking] = useState(false)
  const lastSent = useRef(null)
  const [loading,setLoading] = useState(false)
  const [request,ask] = useState(null)
  const [tab,change] = useState('history')
  const [tracking,track] = useState('')
  const read = useRef(0)
  const posting = useRef(false)
  const permissions = user?.permissions || []
  const admin = permissions.includes('platform.admin')
  const manage = admin || permissions.includes('backup.manage')
  const readBack = manage && (admin || permissions.includes('backup.rollback'))
  const s = state || {}
  const {offline,issues,busy} = summary(s)
  const waiting=!!tracking && s.recovery?.id!==tracking
  const fast=waiting || s.pending || s.recovery?.state==='running' || !!s.runningAction
  const blocked = busy || working || !!error || waiting
  const records = backupRecords(s)
  const refresh = useCallback(async()=>{
    const id = ++read.current
    setLoading(true)
    try {
      const latest = await callDaily(client)
      if (id===read.current) {
        setState(latest)
        setError('')
        if (latest.recovery?.id) {
          track(id=>id===latest.recovery.id?'':id)
        }
        if (lastSent.current && latest.ack === lastSent.current) {
          notify(latest.lastError ? '备份机已处理请求，请核对异常信息。' : '备份机已处理请求，状态已刷新。')
          lastSent.current = null
        }
      }
    } catch {
      if (id===read.current) setError('读取状态失败，已暂时停用操作。请检查权限和连接后刷新。')
    } finally {
      if (id===read.current) setLoading(false)
    }
  },[client])
  useEffect(()=>{
    refresh()
    const timer = setInterval(()=>{
      if (!document.hidden && !posting.current) refresh()
    },fast?5000:30000)
    return ()=>{clearInterval(timer);read.current++}
  },[refresh,!!fast])
  async function recover(job) {
    if (posting.current || blocked || recoveryBlock(s,readBack,job.part,job.point)) return
    posting.current = true
    setWorking(true)
    lastSent.current=null
    notify('')
    track(job.operationId)
    try {
      await submitRecovery(client,job)
    } catch(e) {
      if (e?.status>=400 && e.status<500) {
        track('')
        notify(e.message || '后台拒绝了此次回档。')
      } else {
        notify('暂未收到回执，请先核对原任务。不会自动重新提交。')
      }
    } finally {
      await refresh()
      posting.current=false
      setWorking(false)
    }
  }
  async function run(job) {
    if (posting.current || error || !canSubmit(s,permissions,job)) return
    posting.current = true
    setWorking(true)
    notify('')
    try {
      const queued = await callDaily(client,job.action,job.batch,job.part)
      lastSent.current = queued?.id
      notify('请求已登记，等待备份机处理。请以刷新后的记录为准。')
    } catch(e) {
      notify(e?.message || '未能确认提交结果，请刷新核对后再操作。')
    } finally {
      ask(null)
      await refresh()
      posting.current = false
      setWorking(false)
    }
  }
  const attention = !!error || issues.length>0 || !!s.lastError || s.recovery?.state==='review'
  const label = error?'读取失败':!state?'读取中':offline?'状态待确认':s.reopen?'开服待确认':
    s.recovery?.state==='running'?'回档处理中':s.maintenance?'正在维护':s.runningAction?'备份任务执行中':s.pending?'等待处理':attention?'需要检查':s.enabled?'自动备份已启用':'自动备份已暂停'
  return <div className="d9backup">
    <div className="bk-row bk-heading">
      <div><div className="bk-title"><h2>备份与恢复</h2>
        <span className={'bk-led '+(attention?'warn':!s.enabled || busy?'neutral':'')}>{label}</span>
      </div>
      <p>北京时间 <span>·</span> 最近联系 {date(s.updated)}</p></div>
      <div className="bk-actions">
        <button aria-label="刷新" title="刷新" disabled={working || loading} className="bk-icon" onClick={()=>{notify('');refresh()}}><RefreshCw size={16}/></button>
        <button disabled={!state} onClick={()=>ask({action:'schedule',enabled:s.enabled})}><CalendarClock size={16}/>自动备份</button>
        <button disabled={blocked || !manage} className="d9primary" onClick={()=>ask({action:'create'})}><Plus size={17}/>立即备份</button>
      </div>
    </div>
    {error && <div className="bk-banner" role="alert"><AlertTriangle size={17}/>{error}</div>}
    {state && !error && (!!issues.length||!!s.lastError) && <div className="bk-banner" role="alert">
      <AlertTriangle size={17}/>{[...issues,s.lastError && explain(s.lastError)].filter(Boolean).join('　')}
    </div>}
    {notice && <div className="bk-banner info" role="status"><Info size={16}/>{notice}
      <button onClick={()=>{lastSent.current=null;notify('')}}>知道了</button></div>}
    {waiting && <div className="bk-banner info" role="status">等待回档回执，请勿重复提交。<code>{tracking}</code></div>}
    {!waiting && <RecoveryResult record={s.recovery}/>}
    {!state && !error && <p role="status">正在读取备份记录…</p>}
    {state && <>
      {tab==='history' && <Metrics state={s}/>}
      <div className="bk-row bk-navbar">
        <div className="bk-tabs">
          <button aria-pressed={tab==='history'} onClick={()=>change('history')}><History size={17}/>备份记录</button>
          <button aria-pressed={tab==='player'} onClick={()=>change('player')}><Backpack size={17}/>玩家背包</button>
          <button aria-pressed={tab==='world'} onClick={()=>change('world')}><Globe2 size={17}/>地图回档</button>
          <button aria-pressed={tab==='cluster'} onClick={()=>change('cluster')}><Layers3 size={17}/>整服回档</button>
        </div>
        <small><Clock3 size={13}/> 每 {fast?5:30} 秒刷新状态</small>
      </div>
      <div hidden={tab!=='history'}>
        <HistoryPanel records={records} manage={manage} readBack={readBack} blocked={blocked} onAsk={ask}/>
      </div>
      {(tab==='world'||tab==='cluster') && <RecoveryPanel key={tab} cluster={tab==='cluster'}
        records={records} state={s} allowed={readBack} busy={working||!!error||waiting} onSubmit={recover}/>}
      <div hidden={tab!=='player'}>
        <PlayerSnapshots client={client} user={user} manage={manage} canReadBack={readBack && !blocked}/>
      </div>
    </>}
    {request && <ActionDialog request={request} state={s} permissions={permissions} working={working}
      onClose={()=>ask(null)} submit={run} error={error}/>}
  </div>
}
