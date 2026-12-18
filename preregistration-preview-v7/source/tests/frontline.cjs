// Exercise the live assembly at two speeds, both orientations, and without
// the secondary media. Use the stock browser's real video and layout clocks.
const { chromium }=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.IX_BASE||'http://127.0.0.1:4320/';
async function visit(browser,mobile){
  const wide={width:1480,height:850},small={width:390,height:844};
  const start=mobile?small:wide,flip=mobile?wide:small;
  const p=await browser.newPage({viewport:start,hasTouch:mobile,isMobile:mobile});
  p.setDefaultTimeout(10000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  const awake=async (k,portrait)=>p.waitForFunction(([k,expected])=>
    inFront===battleVideos[k]&&!inFront.paused&&!inFront.seeking&&inFront.currentTime>.08&&
    inFront.videoWidth===expected.width&&inFront.videoHeight===expected.height&&
    inFront.classList.contains('ready')&&inFront.readyState>=3,
    [k,require('./video-size.cjs').size(['contest','dominion','hotspot'][k]+(portrait?'-tall':''))]);
  await p.goto(base+'#frontline');
  await awake(0,mobile);
  await p.waitForFunction(()=>battleStage.classList.contains('inPlay'));
  await p.waitForTimeout(392);
  const compact=await p.evaluate(()=>[
    +getComputedStyle(document.querySelector('.front .modeBeat')).opacity,
    getComputedStyle(document.querySelector('.modeLine')).display]);
  if(mobile)assert.equal(compact[0],1);
  else{assert.equal(compact[0],0);assert.notEqual(compact[1],'none')}
  const t=await p.evaluate(()=>inFront.currentTime);
  await p.setViewportSize(flip);
  await awake(0,!mobile);
  const t2=await p.evaluate(()=>inFront.currentTime);
  assert.ok(t2>=t-.09,'Rotation should preserve time '+t+' -> '+t2);
  await p.setViewportSize(start);
  await awake(0,mobile);
  await p.waitForTimeout(290);
  // The natural cut is driven by the same y coordinate as the dock.
  const shown=await p.evaluate(()=>new Promise(resolve=>{
    let before=0,start=performance.now(),cues=[],seen=[0],drift=[],pending=0;
    const titles=[],reopened=[];
    function step(t){
      const f=Math.max(0,(t-start)/2060);
      if(f<=1)scrollTo(0,mix(positions.league,positions.lastMode,f*.978));
      if(inFront&&activeMode!==before){
        const mode=activeMode;
        before=mode;seen.push(mode);
        titles.push(battleStage.classList.contains('inPlay'));
        cues.push([mode,inFront.currentTime,inFront.playbackRate]);
        pending++;
        inFront.requestVideoFrameCallback((_,m)=>{drift.push([mode,m.mediaTime]);pending--});
      }
      if(activeMode===2&&getComputedStyle(document.querySelector('.modeLine')).display!=='none'&&
         +getComputedStyle(modeTitle).opacity>.001)reopened.push(inFront.currentTime);
      if(f<1||pending&&f<1.7)requestAnimationFrame(step);
      else resolve({cues,seen,drift,titles,reopened});
    }
    requestAnimationFrame(step);
  }));
  assert.deepEqual(shown.seen,[0,1,2]);
  assert.deepEqual(shown.cues.map(x=>x[2]),[1,1]);
  assert.ok(shown.cues[0][1]>=.51&&shown.cues[0][1]<.79,JSON.stringify(shown.cues));
  assert.ok(shown.cues[1][1]>=.86&&shown.cues[1][1]<1.13,JSON.stringify(shown.cues));
  assert.deepEqual(shown.drift.map(row=>row[0]),[1,2]);
  assert.deepEqual(shown.titles,[true,true]);
  assert.deepEqual(shown.reopened,[],'The large title returned during the slide');
  await awake(2,mobile);
  await p.waitForTimeout(305);
  await p.locator('#modes button').nth(1).click();
  await awake(1,mobile);
  assert.ok(await p.evaluate(()=>inFront.currentTime<.52&&!battleStage.classList.contains('inPlay')));
  await p.waitForFunction(()=>inFront.currentTime>1.32);
  await p.locator('#modes button').nth(1).click();
  await p.waitForFunction(()=>inFront.currentTime<.44&&!battleStage.classList.contains('inPlay'));
  // Check the first lead, the airborne lead, the slide, the view from
  // overhead and both sides of the cuts on the actual turntable.
  const deltas=[];
  for(const [i,frames] of [[1,[64,210,357]],[2,[94,191,306]],[0,[42,194,225]]]){
    if(i!==1){
      await p.evaluate(()=>scrollTo(0,positions.league));
      await p.waitForFunction(()=>cuts.lastRack===0);
      await p.locator('#modes button').nth(i).click();
      await awake(i,mobile);
    }
    await p.evaluate(()=>scrollTo(0,mix(positions.lastMode,cuts.models,.412)));
    await p.waitForFunction(()=>Math.abs(cuts.lastRack-.412)<.007);
    for(const frame of frames){
      await p.evaluate(f=>{inFront.pause();inFront.currentTime=(f+.08)/60},frame);
      await p.waitForFunction(f=>!inFront.seeking&&
        ((rigState.stride?.frame===f&&rigState.stride.code===leadActors[activeMode].code)||
          rigState.failed||stand.classList.contains('flat')),frame);
      const diff=await p.evaluate(f=>{
        if(!rigState.stride)return null;
        const {w,height,base,model}=cuts.lineup;
        const {film,negative,vertical}=leadActors[activeMode];
        const vw=inFront.videoWidth,vh=inFront.videoHeight;
        const scale=Math.max(w/vw,height/vh);
        // Normalized lens coordinates depend on aspect ratio, not MP4 width.
        const [x,y]=(vw*negative[1]===vh*negative[0]?vertical:film)[f];
        const pos=getComputedStyle(inFront).objectPosition.split(' ').map(x=>parseFloat(x)*.01);
        const camera=new DOMMatrix(plates.style.transform);
        const pixel=camera.transformPoint({
          x:(w-scale*vw)*pos[0]+x*vw/1e5*scale,
          y:(height-scale*vh)*pos[1]+y*vh/1e5*scale
        });
        const studio=new DOMMatrix(stand.style.transform).transformPoint({
          x:model.l+model.w*.5-base.l,y:model.t+model.h*.32-base.t});
        return Math.hypot(studio.x+base.l-pixel.x,studio.y+base.t-pixel.y);
      },frame);
      if(diff!==null){
        assert.ok(diff<.28,'Projected eye error '+diff+' on '+i+' / '+frame);
        deltas.push(diff);
      }
    }
  }
  if(deltas.length)assert.equal(deltas.length,9);
  console.log('PASS',mobile?'phone':'desktop',JSON.stringify(shown),deltas.length,
    'eye samples, max delta',deltas.length?Math.max(...deltas):'WebGL disabled');
  assert.deepEqual(errors,[]);
  await p.close();
}
// Start on a manually selected film, part of the way into a loop. The
// guided tour should inherit the current frame and continue to the next
// chapter without repeating the selected film or holding a frozen frame.
async function rejoin(b,mobile){
  const viewport=mobile?{width:390,height:844}:{width:1902,height:914};
  const p=await b.newPage({viewport,isMobile:mobile,hasTouch:mobile});
  p.setDefaultTimeout(8000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  const tap=el=>mobile?el.tap():el.click();
  const toggle=()=>tap(p.locator('#oneTake'));
  await p.goto(base+'#frontline');
  await p.waitForFunction(()=>inFront?.currentTime>.15);
  await tap(p.locator('#audio'));
  await tap(p.locator('#modes button').nth(1));
  await p.waitForFunction(()=>chosenByHand&&activeMode===1&&inFront.currentTime>.31);
  // Choose a time outside the introduction to catch accidental resets.
  await p.evaluate(()=>{inFront.currentTime=3.2});
  await p.waitForFunction(()=>inFront.currentTime>3.24&&!inFront.seeking);
  await toggle();
  await p.waitForFunction(()=>tour&&!chosenByHand&&activeMode===1&&!inFront.loop&&
    !inFront.paused&&inFront.currentTime>3.49&&arenaBeds.get(inFront)?.paused===false);
  const frame=await p.evaluate(()=>inFront.currentTime);
  assert.ok(frame<4.62,'Playhead was lost on joining the tour: '+frame);
  await toggle();
  await p.waitForFunction(()=>!tour&&inFront.paused&&[...arenaBeds.values()].every(a=>a.paused));
  const held=await p.evaluate(()=>[inFront.currentTime,scrollY]);
  await p.waitForTimeout(353);
  assert.deepEqual(await p.evaluate(()=>[inFront.currentTime,scrollY]),held);
  await toggle();
  await p.waitForFunction(t=>tour&&activeMode===1&&inFront.currentTime>t+.19&&!inFront.paused,held[0]);
  await p.waitForFunction(()=>activeMode===2&&!inFront.paused&&inFront.currentTime>.17,null,{timeout:4000});
  assert.ok(await p.evaluate(()=>inFront.currentTime<.9&&!inFront.loop&&tour&&!chosenByHand));
  // A wheel/touch scroll releases a manual pause at the old playhead.
  await toggle();
  await p.waitForFunction(()=>!tour&&inFront.paused);
  const at=await p.evaluate(()=>{scrollBy(0,33);return inFront.currentTime});
  await p.waitForFunction(t=>!inFront.paused&&inFront.currentTime>t+.1,at);
  assert.deepEqual(errors,[]);
  console.log('PASS',mobile?'phone':'desktop','manual mode, play/pause/resume, following cut and free scroll');
  await p.close();
}
async function missing(b){
  if(!base.startsWith('http'))return;
  const p=await b.newPage({viewport:{width:360,height:800},isMobile:true,hasTouch:true});
  p.setDefaultTimeout(8000);
  await p.route('**/contest-tall.mp4',r=>r.abort());
  await p.goto(base+'#frontline');
  await p.waitForFunction(width=>inFront?.dataset.useWide&&inFront.videoWidth===width&&inFront.currentTime>.21,
    require('./video-size.cjs').size('contest').width);
  await p.emulateMedia({reducedMotion:'reduce'});
  await p.waitForFunction(()=>!inFront&&battleVideos.every(v=>v.paused));
  assert.equal(await p.locator('.combatShot.chosen img').isVisible(),true);
  await p.close();
  console.log('PASS portrait media fallback, reduced motion');
}
(async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true,args:['--mute-audio']});
  try{for(const m of [false,true]){await visit(browser,m);await rejoin(browser,m)}await missing(browser)}
  finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
