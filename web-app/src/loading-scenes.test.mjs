import test from "node:test";
import assert from "node:assert/strict";
import {resolve,validate,payload,combine,imagesOf,emptyScene,validScene} from "./loading-scenes.js";
const tip={title:"战斗准备",lines:["带好*武器*",""]},global={images:["a","b"],tips:[tip]};
test("future routes and each field independently inherit global",()=>{
 const doc={global,resource_enter:{images:["c"],tips:[]},pve_return:{images:[],tips:[{title:"结束",lines:["已结算"]}]}};
 assert.deepEqual(resolve(doc,"future_battle"),global);
 assert.deepEqual(resolve(doc,"resource_enter").tips,[tip]);
 assert.deepEqual(resolve(doc,"pve_return").images,global.images);
 assert.deepEqual(resolve({},"global"),emptyScene());
 assert.equal(validate(doc),"");
});
test("reusing identical art does not use another slot",()=>{
 const doc={global,custom:{images:combine(["a"],["b","a"]),tips:[]}};
 assert.equal(imagesOf(doc).size,2);assert.equal(validate(doc),"");
 doc.custom.images.push(...Array.from({length:511},(_,i)=>String(i)));
 assert.ok(validate(doc));
});
test("draft is clean of links and empty optional lines",()=>{
 assert.deepEqual(payload({global,resource_enter:emptyScene()},9),{revision:9,scenes:{global:{images:["a","b"],tips:[{title:"战斗准备",lines:["带好*武器*"]}]}}});
 assert.ok(validate({pve_enter:{images:[],tips:[{title:"提示",lines:["*忘记配对"]}]}}));
 assert.equal(validScene("pve_02"),true);assert.equal(validScene("constructor"),false);
});

import {readTips} from "./loading-scenes.js";
test("130 bulk rows, error line and schedule rules",()=>{
 const bulk=Array.from({length:130},(_,i)=>"标题"+i+"|内容||现世").join("\n");
 assert.equal(readTips(bulk).tips.length,130);
 assert.match(readTips(bulk+"\n错行").errors[0],/131/);
 const paired={mode:"paired",images:["a"],tips:[{title:"甲",lines:["乙"],image:"a",weight:3,category:"城镇"}]};
 assert.equal(validate({global:paired}),"");
 assert.equal(payload({global:paired},9).scenes.global.tips[0].image,"a");
 assert.ok(validate({global:{...paired,images:[]}}));
 assert.ok(validate({global:{...paired,art:{a:{starts:100,ends:10}}}}));
});

import {previewScene,sourceOf} from "./loading-scenes.js";
test("preview follows client schedule, category, inheritance and fixed pairs",()=>{
 const doc={global:{images:["x"],tips:[{title:"t",lines:["y"],image:"x"}],mode:"paired"},pve_enter:{images:[],tips:[{title:"own",lines:["ok"],starts:8,ends:12}]}}
 assert.equal(previewScene(doc,"pve_zone",7).mode,"paired");
 assert.deepEqual(previewScene(doc,"pve_zone",8).images,[]);
 assert.equal(sourceOf(doc,"pve_zone","tips",9),"PVE · 进入");

 assert.equal(sourceOf(doc,"pve_zone","images",9),"未配置");
 assert.equal(previewScene(doc,"pve_zone",12).tips[0].image,"x");
 doc.global.art={x:{disabled:true}};
 assert.deepEqual(previewScene(doc,"global",12).tips,[]);
 assert.deepEqual(previewScene(doc,"global",12).images,[]);
});
