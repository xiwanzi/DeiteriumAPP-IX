import React from 'react'
import {createRoot} from 'react-dom/client'
import BackupManagement from '../src/BackupManagement.jsx'
import '../src/admin-redesign.css'
import '../src/backup-admin.css'

const theme = document.getElementById('theme')
theme.onclick = ()=>{
  const dark = document.documentElement.dataset.theme !== 'dark'
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  theme.textContent = dark ? '浅色模式' : '深色模式'
}
const params = new URLSearchParams(location.search)
const demo=document.getElementById('simulate')
demo.textContent = params.has('restore') ? '返回只读预览' : '模拟背包恢复'
demo.onclick=()=>{
  if (params.has('restore')) params.delete('restore')
  else params.set('restore','1')
  location.search=params.toString()
}
const now = Date.now()
const iso = x=>new Date(x).toISOString()
const day = iso(now + 8*3600000).slice(0,10)
const six = Date.parse(day+'T06:00:00+08:00')
const fullTime = now >= six ? six : six-86400000
const latest = Math.floor((now-900000)/3600000)*3600000+900000
const points = Array.from({length:12},(_,i)=>({
  batch:'db-'+i, scope:'database',at:iso(latest-3600000*i)
})).filter(p=>Date.parse(p.at)!==fullTime+900000)
points.push({batch:'worlds',scope:'world',at:iso(latest-5100000)},
  {batch:'daily',scope:'full',at:iso(fullTime)},
  {batch:'version',scope:'release',at:iso(latest-9600000)},
  {batch:'manual',scope:'fixed',at:iso(latest-13400000),pinned:true})
points.forEach((p,i)=>p.revision=(i+1).toString(16).padStart(64,'0'))
const state = window.demoState = {
  restoreTargets:params.has('locked')?[]:['amiya','mek','odyssey','login','cluster'],
  enabled:true, configured:true, fullEnabled:true, updated:iso(now),
  free:3703*2**30,used:18.65*2**30,database:iso(Math.max(Date.parse(points[0].at),fullTime)),full:iso(fullTime),
  next:iso(latest+3600000),points,lastImported:iso(now-1200000),
  proofs:[{...points[1],proof:{stage:'verified',passed:true,kind:'database'}}]
}
if (params.has('limited')) state.fullEnabled=false
window.sent = []
let audits = []
const client = {async request(path, options={}){
  if (options.method==='POST') window.sent.push([path,options.body])
  if(path.includes('/players/snapshots')) return {data:{canRestore:params.has('restore'),players:[
    {playerUuid:'11111111-1111-4111-8111-111111111111',playerName:'Mira_Test',online:true,currentServer:'Amiya',
      snapshots:[
        {snapshotId:'demo-1',createdAt:iso(now),sourceServer:'amiya',triggerReason:'death'},
        {snapshotId:'demo-2',createdAt:iso(now-3600000),sourceServer:'amiya',triggerReason:'pre_rollback'}
      ]}
  ]}}
  if(path.includes('/audits')) return {data:{playerAudits:audits}}
  if(path.includes('inspect-in-game')) return {data:{pushed:true,slots:Array.from({length:68},(_,i)=>({
    0:'minecraft:diamond_sword',1:'minecraft:bow',3:'minecraft:bread',8:'#external',
    10:'minecraft:torch',36:'minecraft:iron_boots',37:'minecraft:iron_leggings',
    38:'minecraft:iron_chestplate',39:'minecraft:iron_helmet',40:'minecraft:shield',46:'minecraft:emerald'
  }[i]||''))}}
  if(path.includes('/players/restore')){
    const result = {...options.body,operatorName:'QA',stage:'SYNC_COMMITTED',createdAt:iso(now),
      finishedAt:iso(now),preSnapshotId:'demo-2',skippedBackpackItems:1}
    audits.unshift(result)
    return {data:result}
  }
  if(path.endsWith('/daily/restore')) {
    const {operationId:id,part,batch,reason}=options.body
    if(options.idempotencyKey!==id) throw Error('Missing job ID')
    state.pending=true
    state.recovery={id,part,batch,reason,operator:'QA',updated:iso(Date.now()),state:'running',step:'read'}
    const tick=(step,ms)=>setTimeout(()=>{
      state.recovery.step=step
      state.updated=state.recovery.updated=iso(Date.now())
      if(step==='done'){state.pending=false;state.ack=id;state.recovery.state='done'}
    },ms)
    tick('transfer',2000);tick('apply',4000);tick('start',7000);tick('done',9000)
    return {data:{id}}
  }
  if(options.method==='POST'){
    const {action,batch} = options.body
    if (action==='disable'||action==='enable') state.enabled=action==='enable'
    else if (action==='extract') state.lastExtracted=iso(Date.now())
    else if (action==='unpin') state.points.find(p=>p.batch===batch).pinned=false
    else state.points.unshift({batch:'example-'+Date.now(),at:iso(Date.now()),scope:action,pinned:action==='fixed',revision:'f'.repeat(64)})
    state.ack='demo-'+window.sent.length
    state.updated=iso(Date.now())
    return {data:{id:state.ack}}
  }
  return {data:structuredClone(state)}
}}
const user = {permissions:[params.has('readonly')?'backup.read':'platform.admin'],gameId:'QA'}
createRoot(document.getElementById('root')).render(<BackupManagement client={client} user={user}/>)
