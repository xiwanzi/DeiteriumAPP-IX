// Check the live cut from all three modes into the 3-D turntable.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const url=process.env.IX_BASE||'http://127.0.0.1:4320/';
const mobile=process.env.IX_TOUCH==='yes';
const errors=[];
function watch(){
  if(!rigState.loaded)return false;
  const renderer=rigState.renderer,render=renderer.draw;
  renderer.draw=data=>{
    render(data);
    window.drawn=data.shot?{...data.shot}:null;
  };
  return true;
}
function frames(){
  const v=battleVideos[activeMode],id=leadActors[activeMode].code;
  const native=typeof v.requestVideoFrameCallback==='function';
  const state={id,source:native?'video':'clock',presented:0,matched:0,worst:0,artist:outfits[actorIndex][0]};
  return new Promise(resolve=>{
    let closed=false;
    function done(){
      if(closed)return;
      closed=true;
      state.error=figure.getContext('webgl2')?.getError();
      resolve(state);
    }
    let last=-1;
    const watch=()=>native?v.requestVideoFrameCallback(see):requestAnimationFrame(see);
    function see(t,meta){
      if(closed)return;
      const {film:{length:n},fps}=leadActors[activeMode];
      const expected=(native?Math.round(meta.mediaTime*fps):Math.floor(v.currentTime*fps+.0005))%n;
      if(!native&&expected===last){watch();return}
      last=expected;
      const record=()=>{
        const dif=window.drawn?.code===id?Math.abs(drawn.frame-expected):n/2;
        state.presented++;
        if(!dif)state.matched++;
        state.worst=Math.max(state.worst,Math.min(dif,n-dif));
        if(state.presented>=18)done();
        else watch();
      };
      if(native)requestAnimationFrame(record);else record();
    }
    watch();
    setTimeout(done,2950);
  });
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  try{
    const p=await browser.newPage(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2}:
      {viewport:{width:1440,height:820}});
    p.setDefaultTimeout(8900);
    p.on('pageerror',e=>errors.push(e.message));
    await p.goto(url);
    const seek=q=>p.evaluate(f=>scrollTo(0,(f===0?positions.league:mix(positions.lastMode,cuts.models,f))),q);
    await p.waitForFunction(()=>positions.league);
    await seek(0);
    await p.waitForFunction(()=>rigState.loaded||stand.classList.contains('flat'));
    if(!await p.evaluate(watch)){
      console.log('Static fallback on this device. No WebGL frames to measure.');
      await seek(.435);await p.waitForTimeout(240);
      assert.equal(await p.locator('.flat .poseFallback').isVisible(),true);
      return;
    }
    // The eight cards enter in reading order. A reverse scrub restores the
    // same opacities without replaying transitions or waiting on timers.
    async function exposure(f){
      await seek(f);
      await p.waitForFunction(n=>Math.abs(cuts.lastRack-n)<.009,f);
      return p.evaluate(()=>({
        rings:document.querySelectorAll('.studioStand .arcFloor ellipse').length,
        opacity:Number(getComputedStyle(stand.querySelector('.arcFloor')).opacity),
        cards:[...rack.children].map(el=>Number(getComputedStyle(el).opacity))
      }));
    }
    for(let i=0;i<3;i++){
      await seek(0);
      await p.waitForTimeout(185);
      const mode=p.locator('#modes button').nth(i);
      if(mobile)await mode.tap();else await mode.click();
      await p.waitForFunction(k=>activeMode===k&&rigState.loaded===leadActors[k].code&&
        battleVideos[k].readyState>=2&&!battleVideos[k].paused,i);
      await p.waitForTimeout(375);
      await seek(mobile?.464:.431);
      await p.waitForFunction(()=>window.drawn?.code===leadActors[activeMode].code);
      const report=await p.evaluate(frames);
      console.log(mobile?'Phone':'Desktop',JSON.stringify(report));
      assert.equal(report.id,report.artist);
      assert.equal(report.error,0);
      assert.ok(report.presented>0);
      assert.equal(await p.evaluate(()=>drawn.relax),0);
      await seek(.668);
      await p.waitForFunction(()=>window.drawn?.relax>0&&drawn.relax<1);
      await p.waitForFunction(()=>battleVideos[activeMode].paused&&!nextExposure);
      const landing=await p.evaluate(()=>drawn.frame);
      await p.waitForTimeout(210);
      assert.equal(await p.evaluate(()=>drawn.frame),landing);
      const start=await exposure(.591),rise=await exposure(.725),lit=await exposure(.978);
      assert.equal(start.rings,2);
      assert.ok(start.cards.every(v=>!v)&&!start.opacity);
      assert.ok(rise.cards[0]>0&&rise.cards[7]===0);
      assert.ok(lit.cards.length===8&&lit.cards.every(v=>v>.52)&&lit.opacity===1);
      assert.deepEqual(await exposure(.725),rise);
      assert.deepEqual(await exposure(.591),start);
      console.log('PASS reversible portrait entrance and studio rings');
      await seek(1);
      await p.waitForFunction(()=>!rigState.stride&&!window.drawn&&!nextExposure);
      assert.equal(await p.evaluate(()=>figure.getContext('webgl2').getError()),0);
      await seek(.416);
      await p.waitForFunction(()=>!battleVideos[activeMode].paused&&window.drawn?.code===leadActors[activeMode].code&&drawn.relax===0);
      // Freeze on a deliberately different pose from the opening poster and
      // cross to the studio before any further video presentation can occur.
      const fixed=[78,233,145][i];
      await p.evaluate(n=>{
        const v=battleVideos[activeMode];
        v.pause();v.currentTime=(n+.125)/leadActors[activeMode].fps;
      },fixed);
      await p.waitForFunction(n=>!battleVideos[activeMode].seeking&&window.drawn?.frame===n,fixed);
      assert.deepEqual(await p.evaluate(()=>[getComputedStyle(battleVideos[activeMode]).opacity,
        getComputedStyle(document.querySelector('.modeContent')).opacity,drawn.settle]),['1','0',[0,0,0]]);
      await seek(.555);
      await p.waitForFunction(()=>window.drawn?.settle?.[2]>0);
      const [upper,elbow,wrist]=await p.evaluate(()=>drawn.settle);
      assert.ok(upper>elbow&&elbow>wrist&&wrist>0&&upper<1);
      await seek(.381);
      await p.waitForFunction(()=>inFront&&!inFront.paused&&!inFront.loop);
      await p.evaluate(()=>{inFront.currentTime=inFront.duration-.19});
      await p.waitForFunction(()=>inFront.ended&&window.drawn?.frame===leadActors[activeMode].film.length-1);
      await seek(.63);
      await p.waitForFunction(()=>window.drawn?.relax>.1);
      assert.ok(await p.evaluate(()=>drawn.frame===leadActors[activeMode].film.length-1));
      await seek(0);
      await p.waitForFunction(()=>inFront&&inFront.loop&&!inFront.paused&&inFront.currentTime<1.2);
    }
    await seek(1);
    await p.waitForFunction(()=>!rigState.stride&&!window.drawn);
    await p.evaluate(()=>wear(6,true));
    await p.waitForFunction(()=>rigState.loaded==='22');
    await seek(.42);
    await p.waitForTimeout(367);
    assert.deepEqual(await p.evaluate(()=>[rigState.loaded,!!rigState.stride]),['22',false]);
    assert.deepEqual(errors,[]);
    console.log('PASS projected poses, held film frames, staggered release, reverse and player selection');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
