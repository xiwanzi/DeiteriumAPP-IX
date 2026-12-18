// Observe native presentation while passing the three edits and the live wardrobe blend.
// --gate includes the continuous scroll out of the sluice. The default jumps
// from inside the gate to the first full exposure for a repeatable cold start.
// Optional --edge exercises the installed Microsoft Edge in an isolated profile.
// Run serially. rVFC cadence is browser presentation, not panel scan-out.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const url=process.env.IX_BASE||'http://127.0.0.1:4320/';
const channel=process.argv.includes('--edge')?'msedge':'chrome';
async function take(browser,width,height,ms){
 const p=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,isMobile:width<640,hasTouch:width<640});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.goto(url);
 await p.waitForFunction(()=>typeof positions!=='undefined'&&positions.lastMode);
 await p.evaluate(()=>scrollTo(0,positions.dock+positions.harbor*.889));
 await p.waitForTimeout(1000);
 const v=await p.evaluate(async ({ms,entry})=>{
   let start=performance.now(),last=start,screen=[],events=[],cost=[],frames=[[],[],[]],switches=[],blocked=[],changes=[];
   const quant=(a,q)=>Math.round(a.slice().sort((x,y)=>x-y)[Math.floor(q*(a.length-1))]*10)/10;
   let changesLast='';
   const logs=['playing','waiting','stalled','seeking','ended','pause'];
   battleVideos.forEach((v,i)=>{
     const record=(now,{mediaTime,presentedFrames})=>{
       if(!v.paused)frames[i].push([now,mediaTime,presentedFrames]);
       v.requestVideoFrameCallback(record);
     };
     v.requestVideoFrameCallback(record);
     for(const t of logs)v.addEventListener(t,()=>events.push([Math.round(performance.now()-start),i,t]),{passive:true});
   });
   const lt=new PerformanceObserver(l=>cost.push(...l.getEntries().map(e=>[Math.round(e.startTime-start),Math.round(e.duration)])));
   lt.observe({type:'longtask'});
   let before=-1;
   await new Promise(resolve=>requestAnimationFrame(function pass(now){
     const elapsed=now-start,logic=elapsed-entry;
     if(last>start)screen.push(now-last);
     last=now;
     const {league,lastMode,models}=positions;
     const state=[activeMode,rigState.loaded,rigState.intersecting,castPage.classList.contains('developing'),stand.classList.contains('modeled'),rack?.childElementCount].join('/');
     if(state!==changesLast){changesLast=state;changes.push([Math.round(elapsed),state])}
     if(screen.at(-1)>30)blocked.push([Math.round(elapsed),Math.round(screen.at(-1)),Math.round((scrollY-lastMode)/(models-lastMode)*1000)]);
     if(logic<0) scrollTo(0,mix(positions.dock+positions.harbor*.889,league,elapsed/entry));
     else if(logic<ms*3) scrollTo(0,mix(league,lastMode,logic/(ms*3)));
     else scrollTo(0,mix(lastMode,models,Math.min(1,(logic-ms*3)/2400)));
     if(activeMode!==before){before=activeMode;switches.push([Math.round(elapsed),before])}
     if(logic>=ms*3+2520)return resolve();
     requestAnimationFrame(pass);
   }));
   lt.disconnect();
   const stats=frames.map((r,i)=>{
     const q=battleVideos[i].getVideoPlaybackQuality();
     const gaps=r.slice(1).map(([n],j)=>n-r[j][0]);
     const worstAt=gaps.indexOf(Math.max(...gaps))+1;
     return {tWorst:Math.round(r[worstAt][0]-start),mode:i,decoded:q.totalVideoFrames,drops:q.droppedVideoFrames,visible:r.length,
       fps:+(1000*(r.length-1)/(r.at(-1)[0]-r[0][0])).toFixed(2),p50:quant(gaps,.5),p95:quant(gaps,.95),p99:quant(gaps,.99),worst:quant(gaps,1),
       first:Math.round(r[0][0]-start)-switches.find(s=>s[1]===i)[0]};
   });
   return {width:innerWidth,entry,rAF:[quant(screen,.5),quant(screen,.95),quant(screen,1)],stats,switches,events,longTasks:cost,blocked,changes};
 },{ms,entry:process.argv.includes('--gate')?1600:0});
 console.log(JSON.stringify({channel,version:browser.version(),height,ms,...v}));
 assert.deepEqual(errors,[]);
 assert.deepEqual(v.stats.map(s=>s.mode),[0,1,2]);
 for(const s of v.stats)assert.ok(s.visible>ms/100);
 await p.close();
}
(async()=>{
 const browser=await chromium.launch({channel,headless:true,args:['--mute-audio']});
 try{
  for(const size of (process.env.IX_SIZES||'1902x914').split(' '))await take(browser,...size.split('x').map(Number),Number(process.env.IX_SECONDS||6.7)*1000);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});