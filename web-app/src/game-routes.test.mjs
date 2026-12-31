import {test} from "node:test";
import assert from "node:assert/strict";
import {routeSummary} from "./game-routes.mjs";

test("keep five routes even without any samples",()=>{
  const {rows,online} = routeSummary({});
  assert.equal(rows.length,5);
  assert.equal(online,0);
  assert.ok(rows.every(r=>r.p95===null && r.median===null && r.share===0));
});

test("separate relays and missing labels, exclude waiting, stale pings and detached samples",()=>{
  const view = {Players:["a","b","c","d","e","f"].map(ID=>({ID,Phase:ID==="f"?"WAITING":"ONLINE"})),
    Network:{a:{Route:"suqian03",Ping:0,ISP:"移动"},b:{Route:"suqian03",Ping:100,ISP:"电信"},
      c:{Route:"baoshan"},d:{Route:"future",Ping:15},f:{Route:"direct",Ping:1},g:{Ping:4}}};
  const {rows,online,measured} = routeSummary(view);
  assert.equal(online,5);
  assert.equal(measured,3);
  assert.equal(rows[1].count,0);
  assert.deepEqual(rows[3],{key:"suqian03",name:"BGP-3 · 宿迁 Super-03",count:2,n:2,
    median:50,p95:100,high:1,share:0.4});
  assert.equal(rows[4].count,1);
  assert.equal(rows[4].n,0);
  assert.equal(rows[5].count,2);
  assert.equal(routeSummary(view,"移动").rows[3].median,0);
  assert.equal(routeSummary(view,"未知").online,3);
});

test("P95 uses nearest rank",()=>{
  const Players = Array.from({length:20},(_,i)=>({ID:i,Phase:"ONLINE"}));
  const Network = Object.fromEntries(Players.map(({ID})=>[ID,{Route:"direct",Ping:20-ID}]));
  assert.equal(routeSummary({Players,Network}).rows[0].p95,19);
});
