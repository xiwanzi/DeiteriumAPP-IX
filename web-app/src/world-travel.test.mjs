import test from "node:test";
import assert from "node:assert/strict";
import {ordered, caption, matches, plan, publish, labels, validDraft} from "./world-travel.js";

const point = {name:"旧港",id:"port",state:"HIDDEN",image:"hash",group:"PUBLIC",author:"",subtitle:"",revision:2,order:1};
const user = {...point, id:"garden",state:"CLOSED",group:"PLAYER",author:"青屿"};
const missing = {...point, id:"dock", image:""};
test("bulk draft validation enforces the same requirements as the form",()=>{
  assert.equal(validDraft({...user,author:"   "},true),false);
  assert.equal(validDraft({...user,order:""},true),false);
  assert.equal(validDraft({...user,order:"2.5"},true),false);
  assert.equal(validDraft({...missing,state:"OPEN"},true),false);
  assert.equal(validDraft({...user,state:"OPEN"},false),false);
  assert.equal(validDraft({...user,order:0},true),true);
});
test("travel search combines text, source, image status and availability",()=>{
  assert.equal(matches(user,"PAUSED"," 青屿 ","PLAYER"), true);
  assert.equal(matches(user,"PAUSED","GARDEN","PUBLIC"),false);
  assert.equal(matches(user,"PAUSED","GARDEN",""),true);
  assert.equal(matches(missing,"HIDDEN","",""),false);
  assert.equal(matches(missing,"MISSING","",""),true);
  assert.equal(matches(point,"HIDDEN","公共",""),true);
});
test("captions support an override and stable display order",()=>{
  assert.equal(caption(user),"建造者 · 青屿");
  assert.equal(caption({...point,subtitle:"  东门  "}),"东门");
  assert.deepEqual(ordered([point,user,{...missing,order:0}]).map(p=>p.id),["dock","garden","port"]);
});
test("bulk updates skip missing photos, old revisions, unchanged and drafted records",()=>{
  const items=[point,user,missing,{...point,id:"old"},{...point,id:"ok",state:"OPEN"},{...point,id:"other"}];
  const selected=new Map(items.slice(0,5).map(p=>[p.id,2]));
  selected.set("old",1);
  const {rows,skipped}=plan(items,selected,new Map([[user.id,user]]),"OPEN");
  assert.deepEqual(rows,[{...point,state:"OPEN"}]);
  assert.deepEqual(skipped.map(p=>p.id),["garden","dock","old","ok"]);
  assert.equal(point.state,"HIDDEN");
});
test("partial failure reports the failed id, retaining version checks and excluding pose and photo fields",async()=>{
  const seen=[];
  const result=await publish([user,point],async(id,body)=>{
    seen.push(body);
    if(id===user.id)throw Error("version conflict");
  });
  assert.equal(seen.length,2);
  assert.deepEqual(seen[1],labels(point));
  assert.equal(seen[1].revision,2);
  assert.equal("image" in seen[1],false);
  assert.deepEqual(result.saved,["port"]);
  assert.equal(result.failed[0].id,"garden");
});

test("resource artwork uploads raw bytes with CSRF and resets independently of landmarks", async()=>{
  const {DeuteriumClient}=await import("./api.js");
  const calls=[];
  const client=new DeuteriumClient({fetchImpl:async(path,opts)=>{
    calls.push({path,opts});
    return new Response(JSON.stringify({data:{user:{userId:"u"},csrfToken:"test-csrf"}}),{headers:{"Content-Type":"application/json"}});
  }});
  await client.restore();
  const blob=new Blob(["image bytes"],{type:"image/webp"});
  const path="/api/v1/admin/travel/system/resource/image?revision=";
  await client.request(path+"0",{method:"PUT",body:blob});
  assert.equal(calls.at(-1).opts.body,blob);
  assert.equal(calls.at(-1).opts.headers["Content-Type"],"image/webp");
  assert.equal(calls.at(-1).opts.headers["X-CSRF-Token"],"test-csrf");
  await client.request(path+"1",{method:"DELETE"});
  assert.equal(calls.at(-1).opts.body,undefined);
  assert.equal(calls.at(-1).opts.headers["X-CSRF-Token"],"test-csrf");
});

test("a lost response matches the committed image by hash without sending a second PUT",async()=>{
  const {saveTravelImage}=await import("./world-travel.js");
  const file=new Blob(["abc"],{type:"image/png"}), calls=[];
  const client={request:async(path,opts)=>{
    calls.push([path,opts]);
    if(opts)throw Error("lost reply");
    return {data:{items:[{...point,revision:3,image:"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"}]}};
  }};
  const result=await saveTravelImage(client,"/travel",point,file);
  assert.equal(result.revision,3);
  assert.equal(calls.length,2);
  assert.equal(calls[0][0],"/travel/port/image?revision=2");
  assert.equal(calls[0][1].body,file);
  assert.equal(calls[1][1],undefined);
});
test("another photo or a failed refresh cannot be mistaken for our upload",async()=>{
  const {saveTravelImage}=await import("./world-travel.js");
  const file=new Blob(["xyz"],{type:"image/webp"});
  for(const items of [[],[{...point,revision:3,image:"other"}],[point],null]){
    const client={request:async(path,opts)=>{
      if(opts)throw Error("lost reply");
      if(!items)throw Error("offline");
      return {data:{items}};
    }};
    await assert.rejects(saveTravelImage(client,"/travel",point,file),/lost reply/);
  }
});
