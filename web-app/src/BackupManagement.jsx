import PlayerSnapshots from './PlayerSnapshots.jsx'
import React, {useCallback, useEffect, useState} from 'react'
import {Archive, ArchiveRestore, Clock3, Database, FolderClock, RefreshCw} from 'lucide-react'
import {scopes, modes, explain, date, bytes, summary, callDaily} from './backup-api.js'

export function BackupNotice({client}) {
  const [notice,setNotice]=useState('')
  useEffect(()=>{
    let live=true
    callDaily(client).then(state=>{
      if(live && state.configured) setNotice(summary(state).issues.join(' · '))
    }).catch(()=>{})
    return ()=>{live=false}
  },[client])
  return notice ? <a className="d9status warn" href="/admin?section=backups">备份需要处理　{notice}　查看</a> : null
}

export default function BackupManagement({client,user}) {
  const [s,set]=useState({})
  const [error,showError]=useState('')
  const [notice,notify]=useState('')
  const [working,setWorking]=useState(false)
  const [scope,select]=useState('database')
  const [mode,setMode]=useState('database')
  const [part,choose]=useState('')
  const [batch,pick]=useState('')
  const [pin,setPin]=useState(false)
  const permissions=user?.permissions||[]
  const admin=permissions.includes('platform.admin')
  const manage=admin||permissions.includes('backup.manage')
  const canReadBack=admin||permissions.includes('backup.rollback')
  const {offline,issues,busy}=summary(s)
  const disabled=busy||working||!manage
  useEffect(()=>{if(!s.fullEnabled){select('database');setPin(false)}},[s.fullEnabled])
  const refresh=useCallback(async()=>{
    try {set(await callDaily(client));showError('')}
    catch {set({});showError('备份状态读取失败，请检查权限和服务连接。')}
  },[client])
  useEffect(()=>{refresh()},[refresh])
  const run=async(action,confirmText,source)=>{
    if (disabled || (confirmText && !window.confirm(confirmText))) return
    setWorking(true);notify('');showError('')
    try {
      await callDaily(client,action,source,action==='extract'?part:undefined)
      notify('请求已登记，备份机将在下一次检查时处理。')
      await refresh()
    } catch(e) {showError(e?.message||'提交失败，请刷新核对。')}
    finally {setWorking(false)}
  }
  const points=(s.points||[]).filter(p=>mode==='release' ? p.scope==='release' :
    ['full','release','fixed'].includes(p.scope) || p.scope===mode)
  const current=points.find(p=>p.batch===batch)||points[0]
  const proofs=(s.proofs||[]).filter(p=>p.proof?.stage==='verified' && p.proof?.passed===true && p.proof?.kind===mode)
  const label=offline?'未连接':s.maintenance?'维护窗口中':s.pending?'等待执行':s.enabled?'自动备份已启用':'自动备份已暂停'
  return <div className="d9backup">
    <div className="d9row"><div><h2>备份与恢复</h2><p>北京时间 · 最近联系 {date(s.updated)}</p></div>
      <button onClick={refresh} disabled={working}><RefreshCw size={15}/> 刷新</button></div>
    <div role="status" className={'d9status '+(issues.length?'warn':'')}>
      <b>{label}</b><span>{issues.join('　') || (s.pending?'任务正在排队':'备份机已连接')}</span>
    </div>
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    <section>
      <div className="d9row"><h3><Clock3/> 自动备份</h3>
        <button disabled={disabled} onClick={()=>run(s.enabled?'disable':'enable',s.enabled?'暂停后将不再自动生成新备份，已有副本仍保留。':'')}>{s.enabled?'暂停自动备份':'开启自动备份'}</button>
      </div>
      <dl>{[['数据库最近成功',date(s.database)],['完整备份最近成功',s.fullEnabled?date(s.full):'整服未启用'],
        ['数据库业务已验证',date(s.proofs?.find(x=>x.proof?.stage==='verified' && x.proof?.passed && x.proof?.kind==='database')?.at)],
        ['下次数据库计划',s.enabled?date(s.next):'—'],['备份仓库占用',bytes(s.used)],['磁盘可用',bytes(s.free)]]
        .map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p>{s.fullEnabled?'每日 06:00～06:30 例行维护，完成后提前开放。':'固定维护与整服采集未启用。'}　最近取回 {date(s.lastExtracted)} · 最近导入 {date(s.lastImported)}</p>
      <p>最近异常　{explain(s.lastError)}</p>
    </section>
    <section><h3><Archive/> 立即备份</h3>
      <div className="d9choices">{['database','world','full'].map((key,i)=>{
        const Icon=[Database,FolderClock,Archive][i]
        return <button disabled={key!=='database'&&!s.fullEnabled} key={key} aria-pressed={scope===key} onClick={()=>{select(key);setPin(false)}}><Icon size={17}/>{scopes[key]}</button>
      })}</div>
      <p>{scope==='database'?'在线采集游戏四库、业务库和 Login 两份数据。':'只能在空服时保存并短暂停服。有玩家在线将跳过，未运行的子服不会启动。'}</p>
      <div className="d9row"><div>{scope==='full' && <label><input type="checkbox" checked={pin} onChange={e=>setPin(e.target.checked)}/> 固定保留至手动解除</label>}</div>
      <div className="d9actions">{scope==='full' && !pin && <button disabled={disabled} onClick={()=>run('release','确认在空服时创建发版前完整备份？')}>发版前备份</button>}
      <button className="d9primary" disabled={disabled} onClick={()=>run(pin?'fixed':scope,scope==='database'?'':'确认空服后短暂停服采集，结束后自动恢复？')}>开始备份</button></div></div>
    </section>
    <section><h3><ArchiveRestore/> 恢复数据</h3>
      <div className="d9actions"><select aria-label="恢复范围" value={mode} onChange={e=>{setMode(e.target.value);pick('');choose('')}}>
        {Object.entries(modes).map(([k,v])=><option key={k} value={k}>{v[0]}</option>)}</select>
      {['world','database'].includes(mode) && <select aria-label="取回内容" value={part} onChange={e=>choose(e.target.value)}>
        <option value="">整份副本</option>
        {Object.entries(mode==='world'?{login:'Login 大厅与地图',amiya:'Amiya 主世界',odyssey:'Odyssey 副本',mek:'MEK 工业'}:{mysql:'游戏四库',mariadb:'业务数据库',sqlite:'Login 两库'}).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select>}
      {mode!=='player'&&<select aria-label="备份时间" value={current?.batch||''} onChange={e=>pick(e.target.value)}>
        {!current && <option value="">暂无可取回的副本</option>}
        {points.map(p=><option key={p.batch} value={p.batch}>{date(p.at)} · {scopes[p.scope]}{p.pinned?' · 固定':''}</option>)}
      </select>}</div>
      {mode==='player'?<PlayerSnapshots client={client} user={user} manage={manage} canReadBack={canReadBack}/>:<>
      <p>{modes[mode][1]}</p>
      <p>最近验证可恢复时间　{proofs.length?date(proofs[0].at):'未验证'}。线上执行未开放。</p>
      <div className="d9actions">
        <button disabled>线上恢复不可用</button>
        <button disabled={disabled||!current||!canReadBack||mode==='player'} onClick={()=>run('extract','将所选内容取回到备份机隔离目录，不覆盖正式数据。',current.batch)}>取回副本到隔离目录</button>
        {current?.pinned && <button disabled={disabled} onClick={()=>run('unpin','解除固定后将按保留策略自动过期。',current.batch)}>解除固定</button>}
      </div></>}
    </section>
  </div>
}
