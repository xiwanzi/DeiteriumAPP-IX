// Inspect both sides of each cut at a stop, on reversal and when scrolling straight through.
const {chromium}=require('playwright'),path=require('path'),fs=require('fs');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process'),{once}=require('node:events');
const root=path.resolve(__dirname,'../..');
const output=process.env.IX_FRAMES;
async function test(browser,base,width,height){
  const phone=width<760;
  const p=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,isMobile:phone,hasTouch:phone});
  const errors=[];
  p.on('pageerror',err=>{console.log(err.message);errors.push(err.message)});
  await p.goto(base);
  await p.waitForFunction(()=>typeof positions!=='undefined'&&positions.lastMode);
  const stops={
    hero:[0,.08,.36,.55,.622,.646,.665,.678,.692,.709,.73,.78,.85,1],
    pve:[0,.329,.64,.80,.933,.951,.958,.965,.972,.979,.986,.993,.999],
    pvp:[.02,.241,.428,.565,.735,.935],rack:[.08,.205,.31,.375,.417,.46,.532,.675,.84,1],
    flight:[35,58,95,123,145,185,219,239,255,298,329,349,366,402,443,466,492,522,549,570,595,617,635,656,677,701,719],footer:[1],
    reverse:[.98,.969,.96,.951,.932]
  };
  for(const [group,values] of Object.entries(stops)){
    if(process.env.IX_SCENES&&!process.env.IX_SCENES.split(',').includes(group))continue;
    for(const [i,n] of values.entries()){
      await p.evaluate(([group,n])=>{
        const {entry,dock,harbor,league,lastMode,models,lift,runway}=positions;
        scrollTo(0,({hero:n*entry,pve:dock+harbor*n,pvp:mix(league,lastMode,n),
          rack:mix(lastMode,models,n),flight:lift+runway*(.074+.926*inverseSmooth(clamp((n-35)/684))),
          footer:document.body.scrollHeight,reverse:dock+harbor*n})[group]);
      },[group,n]);
      await p.waitForTimeout(!i?506:group==='pvp'?536:241);
      if(group==='pvp'||group==='pve'&&n>=.957||group==='reverse'&&n>.957){
        const v=await p.evaluate(()=>[activeMode,battleStage.getBoundingClientRect().top,getComputedStyle(front).clipPath,battleStage.getBoundingClientRect().bottom,innerHeight]);
        assert.equal(v[2],'none');assert.ok(v[1]<=2&&v[3]>=v[4]-2,group+' '+n+' '+v);
        if(group==='pvp')assert.equal(v[0],n<.34?0:n<.665?1:2);
      }
      if(group==='hero'&&n===1){
        const ready=await p.evaluate(()=>getComputedStyle(clockSheet).clipPath==='none'&&
          !clockSheet.inert&&timeUnits.every(u=>Number(getComputedStyle(u).opacity)===1));
        assert.ok(ready,'Countdown must be fully visible');
      }
      if(group==='flight'&&n===719)await p.waitForFunction(()=>liftTrack.pending>718);
      if(output)await p.screenshot({path:path.join(output,width+'-'+group+i+'.jpg'),type:'jpeg',quality:92});
    }
    console.log('PASS',width,group);
  }
  assert.deepEqual(errors,[]);
  await p.close();
}
(async()=>{
  const server=process.env.IX_BASE?null:spawn(process.execPath,['serve.mjs','0'],{cwd:root,windowsHide:true,stdio:['ignore','pipe','inherit']});
  let browser;
  try{
    const url=process.env.IX_BASE||(await once(server.stdout,'data'))[0].toString().trim();
    browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
    if(output)fs.mkdirSync(output,{recursive:true});
    for(const res of (process.env.IX_SIZES||'1902x914 390x844').split(' '))await test(browser,url,...res.split('x').map(Number));
  }finally{await browser?.close();server?.kill()}
})().catch(err=>{console.error(err);process.exitCode=1});