// Local, non-gating browser timing probe. This reports requests and visible
// camera samples, not physical display frame rate. Run with the preview open.
// IX_BASE=http://127.0.0.1:4320/ node source/tests/scrubProfile.cjs [--portrait] [--all]
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=new URL(process.env.IX_BASE||'http://127.0.0.1:4320/');
if(!['127.0.0.1','localhost','[::1]'].includes(base.hostname))throw Error('Use a local server');
const portrait=process.argv.includes('--portrait');
const all=process.argv.includes('--all');
const metric=(s,p)=>s.length?s.slice().sort((a,b)=>a-b)[Math.round(p*(s.length-1))]:0;
async function setup(name){
  const [camera,lo,hi]={
    passage:[bridgeTrack,.031*positions.entry,.726*positions.entry],
    transfer:[carTrack,cuts.car,cuts.pier],
    sluice:[track,positions.dock,positions.league],
    canal:[streamTrack,cuts.river,cuts.landing],
    liftoff:[liftTrack,positions.lift+positions.runway*.074,positions.lift+positions.runway]
  }[name];
  const v=camera.el;
  const run=window.captureIX={camera,lo,hi,native:-1,callback:0};
  function record(t,info){
    run.native=Math.round(info.mediaTime*camera.fps);
    run.callback=v.requestVideoFrameCallback(record);
  }
  run.callback=v.requestVideoFrameCallback(record);
  scrollTo(0,mix(lo,hi,.063));
}
async function scrub(){
  const {camera,lo,hi}=captureIX;
  const source=camera.source,frames=[];
  const sweep=(a,b,ms)=>new Promise(resolve=>{
    let start=null;
    function drive(t){
      start??=t;
      const u=clamp((t-start)/ms);
      if(a!==b)scrollTo(0,mix(lo,hi,mix(a,b,smooth(u))));
      const windowed=camera.screen;
      const target=Math.round(camera.pending*camera.density);
      const onScreen=windowed?.mode==='canvas'?windowed.present:captureIX.native;
      frames.push([t,target,onScreen,windowed?.cache.size||0,windowed?.mode==='canvas']);
      if(u<1)requestAnimationFrame(drive);else resolve();
    }
    requestAnimationFrame(drive);
  });
  const ms=(hi-lo)*.52;
  await sweep(.063,.87,Math.max(571,ms));
  await sweep(.87,.87,250);
  await sweep(.87,.184,Math.max(517,ms*.78));
  await sweep(.184,.184,476);
  camera.el.cancelVideoFrameCallback(captureIX.callback);
  delete window.captureIX;
  return {frames,source,fps:camera.fps};
}
function describe(result,requested){
  const {frames,source,fps}=result;
  let changed=0,shown=0,matched=0,peak=0,cache=0,wrong=0;
  const delays=[],ticks=[];
  for(let i=1;i<frames.length;i++){
    const [now,target,actual,count,live]=frames[i],[then,prior,last]=frames[i-1];
    if(live)cache++;
    peak=Math.max(peak,count);
    ticks.push(Math.round(now-then));
    if(actual>=0&&last>=0&&actual!==last)shown++;
    if(target===prior)continue;
    changed++;
    if(target===actual)matched++;
    if(actual>=0&&last>=0&&Math.sign(target-prior)*(actual-last)<0)wrong++;
    if(actual>=0)delays.push(Math.abs(target-actual));
  }
  const last=frames.at(-1);
  assert.ok(peak<=10&&changed>0,'Invalid probe data');
  return {
    media:source.split('/').pop(),mode:requested,readaheadUsed:cache>0,
    targets:changed,presentations:shown,immediateMatch:matched,wrongWay:wrong,maxInCache:peak,
    gap95Frames:metric(delays,.95),maxGapFrames:metric(delays,1),
    rafInterval95ms:metric(ticks,.95),longIntervals:ticks.filter(x=>x>=50).length,settled:Math.abs(last[1]-last[2])<1,fps
  };
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  try{
    const output=[];
    for(const mode of ['native','default']){
      const u=new URL(base);
      if(mode==='native')u.searchParams.set('native','');else u.searchParams.delete('native');
      const p=await browser.newPage(portrait?{viewport:{width:393,height:851},deviceScaleFactor:2,isMobile:true,hasTouch:true}:
        {viewport:{width:1440,height:820}});
      const issues=[];
      p.on('pageerror',err=>issues.push(err.message));
      await p.goto(u.href);
      await p.waitForFunction(()=>document.readyState==='complete'&&!!positions.runway);
      for(const name of all?['passage','transfer','sluice','canal','liftoff']:['passage','sluice']){
        await p.evaluate(setup,name);
        await p.waitForFunction(()=>captureIX.camera.screen?.mode==='canvas'||captureIX.camera.el.readyState>=2&&!captureIX.camera.el.seeking);
        await p.waitForTimeout(1090);
        const report=describe(await p.evaluate(scrub),mode);
        output.push(report);
        console.log(JSON.stringify(report));
      }
      assert.deepEqual(issues,[]);
      await p.close();
    }
    console.log('Viewport',portrait?'393x851 @2x':'1440x820 @1x','Chrome',browser.version());
    console.table(output.map(({media,mode,readaheadUsed,targets,presentations,immediateMatch,gap95Frames,maxGapFrames,rafInterval95ms,settled})=>
      ({media,mode,readaheadUsed,targets,presentations,immediateMatch,gap95Frames,maxGapFrames,rafInterval95ms,settled})));
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
