// Use actual wheel events to pass the sticky plate forward and backward.
// cadence.cjs covers a repeatable scroll trajectory. This test includes
// the motor, layer changes, first presented pictures and a rapid reversal.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const base=process.env.IX_BASE||'http://127.0.0.1:4320/';
const channel=process.argv.includes('--edge')?'msedge':'chrome';

async function run(b,ms){
  const p=await b.newPage({viewport:{width:1902,height:914}});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(8000);
  await p.goto(base);
  await p.waitForFunction(()=>typeof positions!=='undefined'&&!!positions.lastMode);
  // Begin in the outgoing PVE shot. Do not write the scroll position
  // after the setup. The same number of reverse impulses should return
  // to within one CSS pixel of this point.
  await p.evaluate(()=>scrollTo(0,positions.dock+positions.harbor*.914));
  await p.mouse.move(974,453);
  await p.waitForTimeout(650);
  const count=await p.evaluate(()=>{
    const start=performance.now(),y=scrollY;
    let current=null,done=false,sign=1,backtracks=0,previous=y,paint=0,maxGap=0;
    const edits=[],events=[],discards=[],prior=[0,0,0];
    const now=()=>Math.round(performance.now()-start);
    battleVideos.forEach((v,i)=>{
      const cb=(time,metadata)=>{
        if(done)return;
        if(v===inFront&&!v.paused&&current?.mode===i){
          const at=metadata.mediaTime;
          if(!current.n){
            current.presented=at;
            current.latency=now()-current.switch;
          }else{
            current.gap=Math.max(current.gap,Math.round(time-current.last));
            if(at<current.time-.001)current.loops++;
          }
          if(current.n>0)current.omitted+=Math.max(0,Math.round(60*(at-current.time))-1);
          current.last=time;
          current.time=at;
          current.n++;
        }
        v.requestVideoFrameCallback(cb);
      };
      v.requestVideoFrameCallback(cb);
      for(const action of ['error','waiting','stalled','seeking'])v.addEventListener(action,()=>{
        if(v===inFront)events.push([i,action,now()]);
      });
    });
    function sample(t){
      if(done)return;
      if(paint)maxGap=Math.max(maxGap,t-paint);
      paint=t;
      if((scrollY-previous)*sign<-.5)backtracks++;
      previous=scrollY;
      battleVideos.forEach((v,i)=>{
        const n=v.getVideoPlaybackQuality().droppedVideoFrames;
        if(n>prior[i])discards.push([i,now(),n-prior[i],v===inFront,v.paused,v.seeking]);
        prior[i]=n;
      });
      if(inFront&&current?.mode!==activeMode){
        current={mode:activeMode,switch:now(),n:0,first:inFront.currentTime,rate:inFront.playbackRate,
          decoderReady:inFront.readyState>=2,compact:battleStage.classList.contains('inPlay'),loops:0,gap:0,omitted:0};
        edits.push(current);
      }
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
    window.rec={
      reverse(){sign=-1},
      finish(){
        done=true;
        return {edits:edits.map(({last,time,...x})=>x),events,discards,backtracks,offset:scrollY-y,
          drops:battleVideos.map(v=>v.getVideoPlaybackQuality().droppedVideoFrames),maxGap:Math.round(maxGap)};
      }
    };
    return Math.floor((positions.lastMode-y-24)/120);
  });
  for(const sign of [1,-1]){
    if(sign===-1)await p.evaluate(()=>rec.reverse());
    for(let i=0;i<count;i++){
      await p.mouse.wheel(0,120*sign);
      await p.waitForTimeout(ms);
    }
    await p.waitForFunction(()=>!motor.moving);
    await p.waitForTimeout(230);
  }
  const report=await p.evaluate(()=>rec.finish());
  console.log(JSON.stringify({channel,ms,count,...report}));
  assert.deepEqual(errors,[]);
  assert.deepEqual(report.edits.map(e=>e.mode),[0,1,2,1,0]);
  assert.ok(report.edits.every(e=>e.n>3&&e.rate===1));
  assert.equal(report.backtracks,0);
  assert.ok(Math.abs(report.offset)<1.51);
  assert.ok(!report.events.some(e=>e[1]==='error'||e[1]==='stalled'));
  await p.close();
}
(async()=>{
  const b=await chromium.launch({channel,headless:true,args:['--mute-audio']});
  try{
    for(const gap of [80,208])await run(b,gap);
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
