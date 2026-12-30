import React,{useState} from 'react'
import {Backpack, LockKeyhole} from 'lucide-react'
import BackupDialog from './BackupDialog.jsx'
import {date} from './backup-api.js'

const stages = {SYNC_COMMITTED:'已确认保存',QUEUED_FOR_NEXT_LOGIN:'等待下次登录',
  AWAITING_SYNC_PROOF:'等待跨服存档确认',FAILED:'恢复失败',RESULT_UNKNOWN:'等待核实'}
const triggers={death:'死亡前',quit:'退出时',periodic:'定期',pre_rollback:'恢复前保护'}
const ranges=[['普通背包',0,36],['装备',36,40],['副手',40,41],['末影箱',41,95]]
const label=id=>id==='#external'?'跳过':id.replace(/^minecraft:/,'').replaceAll('_',' ')
const groups = id => ranges.find(([,a,b])=>id>=a&&id<b)
const slotName = i => groups(i)[0]+' '+(i-groups(i)[1]+1)
const base='/api/v1/admin/backups/'

export default function PlayerSnapshots({user,client,manage,canReadBack}) {
  const [compact,setCompact]=useState(false)
  const [confirming,confirm]=useState(false)
  const [query,setQuery]=useState('')
  const [gm,setGm]=useState(user?.gameId||'')
  const [data,setData]=useState({})
  const [selected,select]=useState('')
  const [snapId,choose]=useState('')
  const [preview,setPreview]=useState(null)
  const [busy,working]=useState(false)
  const [tip,say]=useState('')
  const [undo,setUndo]=useState(false)
  const [uncertain,hold]=useState(false)
  const player=data.players?.find(p=>p.playerUuid===selected)||data.players?.[0]
  const snaps=player?.snapshots||[]
  const snap=snaps.find(s=>s.snapshotId===snapId)||snaps[0]
  const logs=(data.logs||[]).filter(l=>l.playerUuid===player?.playerUuid && l.mode!=='GM_IN_GAME_INSPECT')
  const slots=preview?.slots||[]
  const reset=(id='',revert=false)=>{confirm(false);choose(id);setPreview(null);setUndo(revert);say('')}
  async function call(url,body) {
    const res=await client.request(base+url,body?{method:'POST',body,idempotencyKey:body.operationId}: {})
    return res?.data??res
  }
  async function search(event) {
    event.preventDefault()
    if(!query.trim()||busy)return
    reset();select('');working(true)
    try {
      const q=encodeURIComponent(query.trim())
      const list=await call('players/snapshots?domain=survival&q='+q)
      const audits=await call('audits?type=player&q='+encodeURIComponent(list.players?.[0]?.playerName||query.trim()))
      setData({...list,logs:audits.playerAudits||[]})
      if(!list.players?.length)say('生存域中没有匹配的有效快照。')
      if(uncertain && audits.playerAudits?.some(l=>l.operationId===uncertain && l.finishedAt))hold(false)
    } catch(e){setData({});say(e.message||'读取失败，请重试。')}
    finally{working(false)}
  }
  async function changePlayer(id) {
    const next=data.players.find(p=>p.playerUuid===id)
    if(!next||busy)return
    select(id);reset();working(true)
    setData(old=>({...old,logs:[]}))
    try {
      const audits=await call('audits?type=player&q='+encodeURIComponent(next.playerName))
      setData(old=>({...old,logs:audits.playerAudits||[]}))
      if(uncertain&&audits.playerAudits?.some(l=>l.operationId===uncertain&&l.finishedAt))hold(false)
    } catch {say('操作记录读取失败，请重新搜索。')}
    finally{working(false)}
  }
  async function inspect() {
    working(true);say('');setPreview(null)
    try {
      const r=await call('players/inspect-in-game',{gmGameId:gm.trim(),snapshotId:snap.snapshotId})
      if(!r.pushed){say('请登录有权限的生存服管理员角色后重试。只读查看命令 '+(r.command||''));return}
      if(![68,95].includes(r.slots?.length)){say('已在游戏内打开预览。当前节点未返回槽位，暂不开放网页确认。');return}
      setPreview(r)
    } catch(e){say(e.message||'预览失败')}
    finally{working(false)}
  }
  async function restore(){
    if (!confirming || busy || !preview || !canReadBack || !data.canRestore || player.pendingRestore || uncertain) return
    confirm(false)
    const operationId=crypto.randomUUID()
    working(true);hold(operationId)
    try {
      const op=await call('players/restore',{operationId,incidentId:'GM-'+operationId,playerUuid:player.playerUuid,domain:'survival',sourceSnapshotId:snap.snapshotId,reason:undo?'管理员确认撤销背包恢复':'管理员核对只读预览后确认恢复'})
      setData(old=>({...old,logs:[op,...old.logs]}))
      if(op.finishedAt)hold(false)
      say(op.stage==='SYNC_COMMITTED'?'存档已确认。恢复前快照可供撤销。':op.stage==='QUEUED_FOR_NEXT_LOGIN'?'已排队，等待下次进入生存服。':'未确认保存，请查操作记录。')
    } catch {say('结果未确认，请重新搜索核对操作记录，切勿重复提交。')}
    finally{working(false);setPreview(null)}
  }
  return <div className="invPanel">
    <div className="bk-player-head">
      <h3><Backpack size={18}/>查找背包快照</h3>
      <p>Amiya 和 Odyssey 共用生存背包。可预览普通背包、装备、副手和末影箱。精妙背包等外部槽位会保留，经验、余额和交易不变。</p>
    </div>
    <form className="d9actions" onSubmit={search}>
      <input aria-label="玩家名或 UUID" placeholder="玩家名或 UUID" value={query} maxLength={64} onChange={e=>setQuery(e.target.value)}/>
      <button className="d9primary" disabled={busy||!query.trim()}>搜索玩家</button>
    </form>

    {player&&<><div className="d9actions">
      <select aria-label="选择玩家" disabled={busy} value={player.playerUuid} onChange={e=>changePlayer(e.target.value)}>
        {data.players.map(p=><option key={p.playerUuid} value={p.playerUuid}>{p.playerName} · {p.online?p.currentServer:'离线'}</option>)}
      </select>
      <select aria-label="历史背包" disabled={busy} value={snap?.snapshotId||''} onChange={e=>reset(e.target.value)}>
        {snaps.map(p=><option key={p.snapshotId} value={p.snapshotId}>{date(p.createdAt)} · {triggers[p.triggerReason]||p.triggerReason} · {p.sourceServer}</option>)}
      </select>
      <input aria-label="在线管理员角色" placeholder="在线管理员角色" value={gm} disabled={busy} onChange={e=>{setGm(e.target.value);setPreview(null)}}/>
      <button onClick={inspect} disabled={!manage||!gm.trim()||!snap||busy}>预览背包</button>
    </div>
    {!data.canRestore && <p className="bk-reason"><LockKeyhole size={13}/> 当前仅开放只读预览，生存服背包回档尚未启用。</p>}
    {[68,95].includes(slots.length)&&<div className={'d9inventory'+(compact?' compact':'')}>
      <div className="d9row">
        <h3>背包预览 <small>{slots.filter(Boolean).length} / {slots.length} 格有内容</small></h3>
        <label className="bk-pin"><input type="checkbox" checked={compact} onChange={e=>setCompact(e.target.checked)}/>隐藏空格</label>
      </div>
      {ranges.map(([name,a,b])=><div key={name}><b>{name}</b>
        {compact && !slots.slice(a,b).some(Boolean) && <small>　空</small>}<div className="invGrid">{slots.slice(a,b).map((id,j)=>
        <span key={j} data-slot={j+1} className={id==='#external'?'external':id?'filled':''} title={slotName(a+j)+' '+id}>{id?label(id):j+1}</span>)}</div></div>)}
      <p>物品详情和数量请在游戏内只读窗口核对。快照中跳过的外部槽位　{slots.map((s,i)=>s==='#external'?slotName(i):'').filter(Boolean).join('、')||'无'}。当前外部槽位也会保留。</p>
      <button className="d9primary" disabled={!canReadBack||!data.canRestore||busy||!!player.pendingRestore||!!uncertain} onClick={()=>confirm(true)}>{undo?'确认撤销':'确认恢复'}</button>
    </div>}
    {data.canRestore && <p>{player.pendingRestore?'已有待处理恢复，请勿重复提交。':uncertain?'上次操作结果待确认，请重新搜索核对。':!canReadBack?'请核对回档权限和备份任务状态。':'恢复前会自动保存当前背包，可通过操作记录撤销。'}</p>}
    {confirming && <BackupDialog title={undo?'撤销背包恢复':'确认恢复背包'} onClose={()=>confirm(false)} busy={busy}>
      <div className="bk-schedule">
        <b>玩家</b><span>{player.playerName}</span>
        <b>目标时间</b><span>{date(snap.createdAt)} · 北京时间</span>
        <b>执行时机</b><span>{player.online?'在当前生存服执行':'下次进入生存服时执行'}</span>
      </div>
      <p className="bk-hint">将先保存当前背包，再替换普通背包、装备、副手和末影箱。保留外部槽位、经验、余额和交易。请核实游戏内物品和数量。</p>
      <div className="bk-actions"><button onClick={()=>confirm(false)}>取消</button>
        <button className="d9primary" disabled={!canReadBack||busy||!!uncertain} onClick={restore}>{undo?'执行撤销':'执行恢复'}</button></div>
    </BackupDialog>}
    {logs.slice(0,5).map((op,i)=><div className="d9row" key={op.operationId}><small>{date(op.createdAt)} · {op.operatorName} · {stages[op.stage]||'等待核对'} · 跳过 {op.skippedBackpackItems||0} 格</small>
      {i===0&&op.stage==='SYNC_COMMITTED'&&op.preSnapshotId&&<button disabled={busy||!snaps.some(s=>s.snapshotId===op.preSnapshotId)} onClick={()=>reset(op.preSnapshotId,true)}>选择恢复前快照撤销</button>}</div>)}
    </>}
    {tip&&<p role="status">{tip}</p>}
  </div>
}
