const {chromium}=require('playwright'), assert=require('node:assert/strict');
const origin=process.env.IX_BASE||'http://127.0.0.1:4320/';
const mobile=process.env.IX_TOUCH==='yes',errors=[];
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 try{
  const page=await b.newPage(mobile?{viewport:{width:393,height:851},deviceScaleFactor:2,isMobile:true,hasTouch:true}:{viewport:{width:1536,height:864}});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())});
  page.setDefaultTimeout(6300);
  await require('./visual-session.cjs')(page);
  const click=async s=>{
    const control=page.locator(s).first();
    if(!mobile)return control.click();
    await control.waitFor({state:'visible'});
    const r=await control.boundingBox(),x=r.x+.5*r.width,y=r.y+.5*r.height;
    assert.ok(await page.evaluate(([sel,x,y])=>document.querySelector(sel).contains(document.elementFromPoint(x,y)),[s,x,y]),'Hit target '+s);
    await page.touchscreen.tap(x,y);
  };
  const wait=t=>page.waitForTimeout(t);
  await page.goto(origin);await wait(2030);
  const go=async id=>{await page.evaluate(k=>scrollTo(0,document.getElementById(k).offsetTop),id);await wait(800)};
  await click('#audio');
  const stats=async (selector,trigger,point,checkCancel=false)=>{
    await page.evaluate(sel=>{
      const v=document.querySelector(sel);
      const run=window.scores={seeks:0,decoded:0,played:0,backsteps:0,skipped:0,hangs:0,lastY:scrollY};
      let last=performance.now(), prev=-1;
      run.drift=0;
      v.addEventListener('seeking',()=>{run.seeks++});
      v.addEventListener('playing',()=>{
        run.played++;
        prev=-1;
        last=performance.now();
      });
      function trace(stamp,meta){
        if(v.paused){v.requestVideoFrameCallback(trace);return}
        if(ride?.track===liftTrack&&soundOn&&!audio.paused&&meta.mediaTime>4&&meta.mediaTime<29.5)
          run.drift=Math.max(run.drift,Math.abs(audio.currentTime-82.35-v.currentTime));
        if(Math.abs(meta.mediaTime-prev)>.082&&prev>0)run.skipped++;
        if(stamp-last>136&&run.decoded>1)run.hangs++;
        if(scrollY<run.lastY-3)run.backsteps++;
        run.lastY=scrollY;
        last=stamp;prev=meta.mediaTime;
        run.decoded++;
        v.requestVideoFrameCallback(trace);
      }
      v.requestVideoFrameCallback(trace);
    },selector);
    await click(trigger);
    await page.waitForFunction(()=>typeof ride!=='undefined'&&ride?.fx&&!ride.fx.paused&&!ride.track.el.paused);
    await wait(686);
    if(checkCancel){
      await click(trigger);await wait(275);
      const y=await page.evaluate(()=>window.scrollY);
      await wait(420);
      assert.ok(await page.evaluate(y=>!ride&&Math.abs(y-scrollY)<3,y),'stop via '+trigger);
      await click(trigger);await wait(470);
    }
    if(point==='#frontline'){
      await page.waitForFunction(()=>tour&&!ride&&scrollY>=positions.league-1,null,{timeout:19600});
      await click('#oneTake');
    }
    await page.waitForFunction(()=>!ride&&!tour&&scrollAnim===0,null,{timeout:selector==='.launchFilm video'?39000:19600});
    await wait(250);
    const details=await page.evaluate(([sel,point])=>{
      const v=document.querySelector(sel),target=document.querySelector(point);
      const q=v.getVideoPlaybackQuality();
      return {...window.scores,total:q.totalVideoFrames,drops:q.droppedVideoFrames,t:v.currentTime,paused:v.paused,
        reached:Math.round(point==='#launch'?target.getBoundingClientRect().bottom-document.querySelector('.launchWindow').offsetHeight:target.getBoundingClientRect().top)};
    },[selector,point]);
    console.log(selector,JSON.stringify(details));
    assert.ok(details.played>0);
    if(point==='#launch'){
      assert.ok(details.t>29.9&&details.decoded>900,'Both halves of the launch must play after resume');
      assert.ok(details.drift<.45,'Launch score sync '+details.drift);
    }
    assert.ok(Math.abs(details.reached)<3);
    assert.ok(details.paused);
    assert.ok(await page.evaluate(()=>Object.values(stems).every(s=>s.paused)));
  };
  await stats('.passageFilm','.explore','#milestones');
  await go('expedition');
  await stats('.fieldFrame video','#oneTake','#frontline');
  await go('expedition');await click('#oneTake');await wait(1658);
  await click('#oneTake');await wait(456);
  assert.ok(await page.evaluate(()=>!ride&&document.querySelector('#oneTake').getAttribute('aria-pressed')==='false'));
  const rect=await page.locator('.route').boundingBox();
  await page.mouse.move(rect.x+rect.width*.01,rect.y+5);
  await page.mouse.down();await page.mouse.move(rect.x+rect.width*.87,rect.y+5,{steps:15});await page.mouse.up();await wait(686);
  assert.equal(await page.innerText('#missionTitle'),'镇闸机');
  await click('.route button:nth-child(2)');await wait(1430);
  assert.equal(await page.innerText('#missionTitle'),'集水泵房');
  await go('launch');
  await stats('.launchFilm video','#oneTake','#launch',true);
  assert.match(await page.innerText('#returnToPad'),/返回发射台/);
  await click('#returnToPad');await wait(1412);assert.ok(await page.evaluate(()=>Math.abs(document.querySelector('#launch').getBoundingClientRect().top)<3));
  assert.deepEqual(errors,[]);
  console.log('PASS camera playback, interruption, synchronized effects, drag, return to pad, touch =',mobile);
 }finally{await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
