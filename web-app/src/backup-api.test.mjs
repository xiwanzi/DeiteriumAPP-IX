import test from 'node:test'
import assert from 'node:assert/strict'
import {summary,callDaily,explain,bytes} from './backup-api.js'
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
