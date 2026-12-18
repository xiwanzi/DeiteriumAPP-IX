// Optional timing diagnostic for a first trip through the full site in a
// clean Chrome profile. Use a local IX_BASE. No login or reservation actions.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const url=new URL(process.env.IX_BASE||'http://127.0.0.1:4320/');
if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw Error('Local server required');
const touch=process.argv.includes('--touch'),wide=process.argv.includes('--wide');
const frame=touch?{width:393,height:851}:wide?{width:1920,height:1080}:{width:1440,height:820};
function profile(){
  const list=[],long=[],labels=[],stops=[],missed={};
  const stamp=performance.now();
  let last=stamp,top=0,dir=1,active=true;
  const watch=new PerformanceObserver(group=>{
    for(const e of group.getEntries()){
      long.push([Math.round(e.startTime-stamp),Math.round(e.duration),Math.round(e.blockingDuration??0),
        e.scripts?.map(s=>s.sourceFunctionName||s.invoker)?.slice(0,4).join(',')||'-']);
    }
  });
  if(PerformanceObserver.supportedEntryTypes.includes('long-animation-frame'))watch.observe({type:'long-animation-frame'});
  else watch.observe({type:'longtask'});
  const sample=t=>{
    if(!active)return;
    const pos=scrollY,key=prevNav?.hash||'';
    const cam=cacheTrack?.screen;
    if(t>last)list.push([Math.round(t-stamp),+(t-last).toFixed(2),Math.round(pos),key,dir]);
    if(key!==labels.at(-1)?.[0])labels.push([key,Math.round(t-stamp),Math.round(pos)]);
    if(dir*(pos-top)<-1)stops.push([Math.round(t-stamp),Math.round(top),Math.round(pos),key,dir]);
    last=t;top=pos;
    if(cam?.mode==='canvas'){
      const name=cacheTrack.source.split('/').pop();
      const data=missed[name]??={checks:0,mismatch:0,gap:0};
      data.checks++;
      data.mismatch+=Math.abs(cam.current-cam.present)>0;
      data.gap=Math.max(data.gap,Math.abs(cam.current-cam.present));
    }
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
  window.wheelScan={
    back(){dir=-1;top=scrollY},
    stop(){
      active=false;watch.disconnect();
      const sorted=list.map(a=>a[1]).sort((a,b)=>a-b);
      const metric=p=>sorted[Math.round(p*(sorted.length-1))];
      const peaks={};
      for(const [,gap,,key] of list)peaks[key]=Math.max(peaks[key]||0,gap);
      const worst=list.filter(s=>s[1]>=33).sort((a,b)=>b[1]-a[1]);
      return {elapsed:Math.round(performance.now()-stamp),visits:labels.map(a=>a[0]),samples:list.length,
        interval50:metric(.5),interval95:metric(.95),interval99:metric(.99),slow:worst.length,
        slow50:sorted.filter(d=>d>=50).length,peaks,worst:worst.slice(0,6),long:long.slice(0,8),
        opposite:stops.length,turns:stops.slice(0,5),missed};
    }
  };
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  const visits=process.argv.includes('--repeat')?2:1;
  try{
    for(let i=1;i<=visits;i++)await inspect(browser,i);
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

async function inspect(browser,visit){
    const p=await browser.newPage({viewport:frame,hasTouch:touch,isMobile:touch,deviceScaleFactor:touch?2:1});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(6750);
    await p.goto(url.href);
    await p.waitForFunction(()=>document.readyState==='complete'&&!!positions.runway);
    const max=await p.evaluate(()=>window.document.documentElement.scrollHeight-innerHeight);
    await p.mouse.move(91,Math.round(frame.height*.56));
    const wait=ms=>p.waitForTimeout(ms);
    await wait(1010);
    await p.evaluate(profile);
    const input=touch?await p.context().newCDPSession(p):null;
    async function glide(sign){
      const finger=(type,y)=>input.send('Input.dispatchTouchEvent',{type,
        touchPoints:y==null?[]:[{x:11,y,id:1,radiusX:2,radiusY:2,force:.5}]});
      const cycles=sign===1?23:15;
      let begin=sign===1?750:101;
      for(let i=0;i<85;i++){
        if(i&&i%2===0&&await p.evaluate(([dir,bottom])=>dir>0?scrollY>=bottom-1:scrollY<1,[sign,max]))break;
        await finger('touchStart',begin);
        for(let j=1;j<=cycles;j++){
          const x=j/cycles;
          await finger('touchMove',begin-sign*620*(x*x*(3-2*x)));
        }
        await finger('touchEnd');
        await wait(151);
      }
    }
    for(const sign of [1,-1]){
      if(sign<0)await p.evaluate(()=>wheelScan.back());
      if(touch)await glide(sign);
      else{
        const amount=sign===1?120:-240;
        for(let n=0;n<Math.ceil(max/Math.abs(amount))+1;n++){
          await p.mouse.wheel(0,amount);
          await wait(sign>0?57:74);
        }
      }
      await p.waitForFunction(()=>!motor.moving);
      await wait(680);
      const at=await p.evaluate(()=>scrollY);
      console.log('End',sign,at,'/',max);
      assert.ok(Math.abs(at-(sign===1?max:0))<=2);
    }
    const result=await p.evaluate(()=>wheelScan.stop());
    console.log('Chrome',browser.version(),frame,touch?'touch':'wheel','visit',visit);
    console.log(JSON.stringify(result));
    assert.deepEqual(errors,[]);
    assert.ok(result.visits.length>10);
    console.log('PASS navigation from landing to footer and back');
    await p.close();
}
