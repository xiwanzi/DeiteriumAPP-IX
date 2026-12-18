// One opaque plate must survive a cold jump or a reversal inside a dissolve.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const base=process.env.IX_BASE||'http://127.0.0.1:4320/';
async function check(browser,mobile){
  const page=await browser.newPage(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{viewport:{width:1902,height:914}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base);
  await page.waitForFunction(()=>typeof positions!=='undefined'&&positions.lastMode);
  const data=await page.evaluate(async()=>{
    const next=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    async function wait(check){
      const stop=performance.now()+3600;
      do{
        await next();
        if(check())return;
      }while(performance.now()<stop);
      throw Error('Missed edit '+activeMode+' at '+scrollY);
    }
    const seek=t=>scrollTo(0,mix(positions.league,positions.lastMode,t));
    function layers(){
      return battleClips.map(el=>{
        const style=getComputedStyle(el);
        return style.visibility==='visible'?Number(style.opacity):0;
      });
    }
    const direct=[];
    for(const [t,i] of [[.84,2],[.49,1],[.16,0]]){
      scrollTo(0,positions.dock);
      await wait(()=>inFront===null);
      seek(t);
      await wait(()=>inFront===battleVideos[i]);
      direct.push([i,layers()[i],battleClips.some(el=>el.classList.contains('tail'))]);
    }
    await Promise.all(battleClips.map(el=>el.querySelector('img').decode()));
    const gaps=[],edits=[],conflicts=[];
    let frames=0;
    function sample(){
      const a=layers();
      frames++;
      if(!a.includes(1))gaps.push([activeMode,...a]);
      if(battleVideos.filter(v=>!v.paused).length>2)conflicts.push([activeMode,...a]);
    }
    for(const t of [.44,.72,.56,.15,.39,.18,.91,.5,.8,.34+.01,.32,.75]){
      const target=t<.34?0:t<.665?1:2;
      seek(t);
      await wait(()=>{sample();return inFront===battleVideos[target]});
      edits.push(activeMode);
      for(let k=0;k<2;k++){await next();sample()}
    }
    // The compact heading has a 110 ms delay and a 320 ms fade.
    const deadline=performance.now()+520;
    do{await next();sample()}while(performance.now()<deadline);
    const settled=battleClips.every((el,i)=>!el.classList.contains('tail')&&
      el.classList.contains('chosen')===(i===activeMode)&&
      (i===activeMode||battleVideos[i].paused));
    const mini=document.querySelector('.modeLine');
    const compact=battleStage.classList.contains('inPlay')&&getComputedStyle(mini).display!=='none';
    const title=getComputedStyle(modeTitle),line=getComputedStyle(mini);
    return {direct,frames,gaps,edits,conflicts,settled,compact,
      heading:compact?mini.querySelector('b').textContent:document.querySelector('#modeTitle').textContent,
      visibility:[Number(title.opacity),line.display==='none'?0:Number(line.opacity)]};
  });
  assert.deepEqual(data.direct,[[2,1,false],[1,1,false],[0,1,false]]);
  assert.deepEqual(data.gaps,[]);
  assert.deepEqual(data.conflicts,[]);
  assert.deepEqual(data.edits,[1,2,1,0,1,0,2,1,2,1,0,2]);
  assert.ok(data.settled);
  assert.equal(data.heading,'热点争夺');
  assert.deepEqual(data.visibility,data.compact?[0,1]:[1,0]);
  // No uncovered frame when the film is replaced by a static poster.
  const still=()=>page.waitForFunction(()=>{
    const img=battleClips[activeMode].querySelector('img');
    return getComputedStyle(img).visibility==='visible'&&img.naturalWidth>0;
  });
  const live=()=>page.waitForFunction(()=>inFront?.classList.contains('ready')&&
    getComputedStyle(battleClips[activeMode].querySelector('img')).visibility==='hidden'&&
    getComputedStyle(inFront).opacity==='1');
  await live();
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(()=>reduce.matches&&!inFront);
  await still();
  await page.emulateMedia({reducedMotion:'no-preference'});
  await live();
  const fail=()=>page.evaluate(()=>{inFront.src='data:video/mp4;base64,AA=='});
  await fail();
  if(mobile){
    // Both negatives must fail before a phone has to resort to the still.
    await page.waitForFunction(width=>inFront?.dataset.useWide&&inFront.dataset.view==='wide'&&
      inFront.videoWidth===width&&inFront.currentTime>.08,require('./video-size.cjs').size('contest').width);
    await live();
    await fail();
  }
  await page.waitForFunction(()=>inFront?.error&&!inFront.classList.contains('ready'));
  await still();
  assert.deepEqual(errors,[]);
  console.log('PASS full coverage at 3 direct entries, 12 reversals, '+data.frames+' samples, static and failed media',mobile?'touch':'desktop');
  await page.close();
}

// Observe actual draws, including ones when the actor is off screen. The
// wardrobe may prepare one still for an incoming actor but must never animate
// continuously in the background. The low data path retains its fallback.
async function preflight(browser,mobile,save){
  const page=await browser.newPage(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{viewport:{width:1902,height:914}});
  page.setDefaultTimeout(7900);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  if(save)await page.addInitScript(()=>Object.defineProperty(navigator,'connection',{value:{saveData:true}}));
  await page.goto(base);
  await page.waitForFunction(()=>typeof positions!=='undefined'&&positions.lastMode);
  await page.evaluate(()=>{
    const build=rigRenderer;
    window.drawLog=[];
    rigRenderer=async canvas=>{
      const result=await build(canvas),draw=result.draw;
      result.draw=options=>{draw(options);if(!rigState.intersecting&&!rigState.full)drawLog.push(rigState.loaded)};
      return result;
    };
    scrollTo(0,mix(positions.league,positions.lastMode,.967));
  });
  await page.waitForFunction(()=>rigState.loaded==='11'||stand.classList.contains('flat'));
  const active=await page.evaluate(()=>!!rigState.loaded);
  if(active){
    if(!save)await page.waitForFunction(()=>stand.classList.contains('modeled'));
    await page.waitForTimeout(216);
    const r=await page.evaluate(()=>[rigState.intersecting,drawLog.filter(code=>code==='11').length]);
    assert.deepEqual(r,[false,save?0:1]);
    await page.evaluate(()=>scrollTo(0,mix(positions.lastMode,cuts.models,.52)));
    await page.waitForFunction(()=>rigState.intersecting&&stand.classList.contains('modeled')&&rigState.stride);
  }
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS actor preflight',mobile?'touch':'desktop',save?'data saving':'normal',active?'WebGL':'static');
}
(async()=>{
  const b=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  try{
    for(const mobile of [false,true]){
      await check(b,mobile);
      for(const save of [false,true])await preflight(b,mobile,save);
    }
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
