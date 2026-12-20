import test from 'node:test'
import assert from 'node:assert/strict'
import {summary,callDaily,explain,bytes,backupRecords,canSubmit,partsFor} from './backup-api.js'
const now=Date.parse('2026-12-19T05:00:00Z')
const current=new Date(now).toISOString()
test('missing timestamps and stale heartbeat cannot appear healthy',()=>{
  assert.equal(summary({},now).busy,true)
  const s={configured:true,enabled:true,fullEnabled:true,updated:current}
  assert.equal(summary(s,now).issues.length,2)
  assert.deepEqual(summary({...s,fullEnabled:false,database:current},now).issues,[])
  assert.equal(summary({...s,full:current,database:current},now).issues.length,0)
  assert.equal(summary(s,now+16*60000).busy,true)
  assert.ok(summary({...s,failures:3,low:true,missing:['mysql']},now).issues.length>=5)
  assert.equal(summary({...s,pending:true},now).busy,true)
})
test('requests use the daily endpoint and do not invent success on error',async()=>{
  const client={request:async (url,opt)=>{assert.equal(url,'/api/v1/admin/backups/daily');return {data:opt.body}}}
  assert.equal((await callDaily(client,'full')).action,'full')
  await assert.rejects(callDaily({request(){throw Error('down')}}),/down/)
  assert.match(explain('players_online'),/玩家/)
  assert.equal(bytes(2**40),'1.00 TiB')
})


const point = {batch:'s1', scope:'database', at:current}
const replica = {configured:true, enabled:true, fullEnabled:true, updated:current, points:[point]}
const admin = ['platform.admin']
const withFreshStatus = s=>({...s, updated:new Date().toISOString()})

test('bind verified status to the matching source and time, never to another batch',()=>{
  const status = {...replica, proofs:[{at:current, scope:'database', proof:{kind:'database',stage:'verified',passed:true}}]}
  assert.ok(backupRecords(status)[0].verified)
  assert.ok(!backupRecords({...status,points:[point,{...point,batch:'dup'}]}).some(p=>p.verified))
  assert.ok(!backupRecords({...status,points:[{...point,scope:'full'}]})[0].verified)
  assert.ok(!backupRecords({...status,proofs:[{...status.proofs[0],proof:{stage:'imported',passed:false}}]})[0].verified)
  assert.deepEqual(backupRecords({points:[{scope:'other'},point]}).map(p=>p.batch),['s1'])
})

test('part choices only contain sources present in that kind of backup',()=>{
  const codes = k=>partsFor(k).map(([code])=>code)
  assert.deepEqual(codes('database'),['','mysql','mariadb','sqlite'])
  assert.ok(!codes('world').includes('mysql'))
  for(const k of ['full','fixed','release']){
    assert.ok(codes(k).includes('mek') && codes(k).includes('players') && codes(k).includes('mysql'))
  }
  assert.deepEqual(codes('unknown'),[])
})

test('a stale, expired, mismatched or incomplete extraction request is blocked',()=>{
  const job = {...point,action:'extract',part:'mysql'}
  const s = withFreshStatus(replica)
  assert.ok(canSubmit(s,admin,job))
  assert.ok(canSubmit(s,['backup.manage','backup.rollback'],job))
  assert.ok(!canSubmit(s,['backup.manage'],job))
  assert.ok(!canSubmit(s,['backup.rollback'],job))
  for(const change of [{at:'new'},{scope:'world'},{part:'mek'},{batch:'not-found'},{action:'restore'}]){
    assert.ok(!canSubmit(s,admin,{...job,...change}))
  }
  for(const change of [{pending:true},{maintenance:true},{reopen:'task'},{configured:false},{updated:'2020-04-10'},{points:[]}]){
    assert.ok(!canSubmit({...s,...change},admin,job))
  }
  assert.ok(!canSubmit(s,admin,{...point,action:'unpin'}))
})

test('auto setting changes are guarded and disabled maintenance keeps database backups available',()=>{
  const s = withFreshStatus({...replica,fullEnabled:false})
  assert.ok(canSubmit(s,admin,{action:'disable'}))
  assert.ok(!canSubmit(s,admin,{action:'enable'}))
  for (const action of ['full','world','release','fixed']) assert.ok(!canSubmit(s,admin,{action}))
  assert.ok(canSubmit(s,['backup.manage'],{action:'database'}))
  assert.ok(!canSubmit(s,['backup.read'],{action:'database'}))
})
