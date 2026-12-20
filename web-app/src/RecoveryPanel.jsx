import React, {useState} from 'react'
import {ArrowRight, CircleCheck, CircleAlert, Clock3, Factory, Globe2, Home, Layers3,
  LockKeyhole, MapPin, RotateCcw, ShieldCheck} from 'lucide-react'
import BackupDialog from './BackupDialog.jsx'
import {date, destinations, explain, recoveryBlock, recoverySource, scopes} from './backup-api.js'

const icons={amiya:Home,mek:Factory,odyssey:MapPin,login:Globe2,cluster:Layers3}
const steps={
  checking:'检查权限和恢复条件',read:'从机械盘取回并校验',transfer:'传输并检查目标文件',
  protect:'停止目标服并保护当前数据',apply:'正在写回',start:'开服并核对状态',
  release:'解除维护',revert:'正在退回操作前状态',reverted:'已退回，未完成回档',
  failed:'回档未完成',review:'需要人工核对，禁止重复执行',done:'恢复完成，已重新开放'
}
const mapItems=['只停选中的服，其他服继续运行','只替换地图和维度','保留当前玩家存档、进度和共享数据库']
const clusterItems=['关闭四服入口，暂时停止业务服务','恢复四服世界、玩家文件、游戏四库、Login 两库和指定业务表',
  '只支持兼容版本，保留账号凭据、管理权限和当前程序，配置按清单恢复']

function impact(target) {
  if (target==='cluster') return clusterItems
  return target==='login' ? [...mapItems,'同时恢复同一时间点的 Login 两个 SQLite 库'] : mapItems
}

export function RecoveryResult({record}) {
  if(!record) return null
  const {state,step,part,batch,operator,error,updated,reason,id}=record
  const Icon=state==='done'?CircleCheck:state==='running'?Clock3:CircleAlert
  return <div className={'bk-result '+state} role="status">
    <Icon size={19}/>
    <div><b>{destinations[part]} · {steps[step]||'等待确认'}</b>
      <p>{date(updated)}　{operator}　{reason}</p>
      {error && <p>{explain(error)}</p>}
      <details><summary>任务详情</summary><p>任务 <code>{id}</code></p><p>备份 <code>{batch}</code></p></details>
    </div>
  </div>
}

function ConfirmRecovery({state,allowed,selection,busy,onClose,onSubmit}) {
  const [reason,setReason]=useState('')
  const [typed,setTyped]=useState('')
  const {point,target}=selection
  const block=recoveryBlock(state,allowed,target,point)
  const word=target.toUpperCase()
  const valid=!block && typed.trim()===word && [...reason.trim()].length>=2
  return <BackupDialog title={'确认回档 · '+destinations[target]} onClose={onClose} busy={busy}>
    <div className="bk-schedule">
      <b>恢复时间</b><span>{date(point.at)} · 北京时间</span>
      <b>选中副本</b><code>{point.batch}</code>
    </div>
    <p className="bk-reason">{impact(target).join('。')}。这个时间点之后的相关变化将被覆盖。</p>
    <label>操作原因<input value={reason} maxLength={160} onChange={e=>setReason(e.target.value)}
      placeholder="简述原因，至少两个字" disabled={busy}/></label>
    <label>输入 {word} 确认目标<input aria-label="输入目标确认" autoComplete="off" value={typed}
      placeholder={word} onChange={e=>setTyped(e.target.value)} disabled={busy}/></label>
    {block && <p role="alert">{block}</p>}
    <div className="bk-actions">
      <button disabled={busy} onClick={onClose}>取消</button>
      <button className="bk-destructive" disabled={busy||!valid}
        onClick={()=>onSubmit({point,part:target,batch:point.batch,revision:point.revision,
          reason:reason.trim(),confirm:word,operationId:'job_'+crypto.randomUUID().replaceAll('-','')})}>
        {busy?'正在提交…':target==='cluster'?'确认整服回档':'确认地图回档'}
      </button>
    </div>
  </BackupDialog>
}

export default function RecoveryPanel({cluster,records,state,allowed,busy,onSubmit}) {
  const [node,choose]=useState('')
  const [source,setSource]=useState(null)
  const [confirmation,ask]=useState(null)
  const target=cluster?'cluster':node
  const candidates=records.filter(p=>recoverySource(p,target))
  const current=source && candidates.find(p=>p.batch===source.batch && p.revision===source.revision)
  const block=recoveryBlock(state,allowed,target,current)
  return <div className="bk-history bk-rollback">
    <div className="bk-select-recovery">
      <h3>{cluster?<Layers3 size={18}/>:<Globe2 size={18}/>}{cluster?'整服回档':'选择要回档的地图'}</h3>
      {cluster ? <p>使用同一批次的完整备份或发版前副本。四个子服都需要空服，业务后台可能短暂断开。</p> :
        <div className="bk-targets">
          {Object.keys(icons).filter(k=>k!=='cluster').map(key=>{
            const Icon=icons[key]
            const enabled=state.restoreTargets?.includes(key)
            return <button key={key} aria-pressed={node===key} aria-label={destinations[key]}
              onClick={()=>{choose(key);setSource(null)}}>
              <Icon size={19}/><span>{destinations[key]}<small>{enabled?'支持地图回档':'暂未开放'}</small></span>
            </button>
          })}
        </div>}
      <label>备份时间 · 北京时间
        <select aria-label="回档时间" value={current?.batch||''} disabled={!target||!candidates.length}
          onChange={e=>setSource(candidates.find(p=>p.batch===e.target.value)||null)}>
          <option value="">{!target?'先选择目标地图':!candidates.length?'暂无匹配副本':'选择要回到的时间点'}</option>
          {candidates.map(p=><option key={p.batch} value={p.batch}>{date(p.at)} · {scopes[p.scope]} · {p.batch}</option>)}
        </select>
      </label>
      {source&&!current && <p role="alert">刚才选中的备份已变化，请重新选择。</p>}
      <div className="bk-destination"><ShieldCheck size={18}/><div>
        <b>先核验副本，再停服</b>
        <p>只在目标服无人时执行。先保留当前数据，恢复后确认启动成功再开放。中途出错会尝试退回，状态不明时保留维护锁。</p>
      </div></div>
    </div>
    <div className="bk-detail">
      <h3><RotateCcw size={18}/> 本次影响</h3>
      <div className="bk-summary"><span>{destinations[target]||'尚未选择地图'}</span>
        <p>{current ? date(current.at)+' · '+scopes[current.scope] : '尚未选择备份时间'}</p>
      </div>
      <ul>{impact(target).map(item=><li key={item}>{item}</li>)}</ul>
      {block && <p className="bk-reason"><LockKeyhole size={14}/> {block}</p>}
      <button className="d9primary" disabled={busy||!!block}
        onClick={()=>ask({point:current,target})}>核对并回档 <ArrowRight size={15}/></button>
    </div>
    {confirmation && <ConfirmRecovery state={state} selection={confirmation} allowed={allowed} busy={busy}
      onClose={()=>ask(null)} onSubmit={async job=>{await onSubmit(job);ask(null)}}/>}
  </div>
}
