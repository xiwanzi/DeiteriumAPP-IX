// Verify that changing orientation or motion preferences preserves the shot.
// No real device settings are changed. The browser context is disposable.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.IX_BASE||'http://127.0.0.1:4320/';
const vertical={width:393,height:851}, horizontal={width:851,height:393};
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  try{
    const p=await browser.newPage({viewport:vertical,deviceScaleFactor:2,hasTouch:true,isMobile:true});
    const failures=[];
    await require('./visual-session.cjs')(p);
    p.on('pageerror',e=>failures.push(e.message));
    p.on('response',r=>{if(r.status()>=400)failures.push(r.status()+' '+r.url())});
    p.setDefaultTimeout(7800);
    await p.goto(base);
    await p.waitForFunction(()=>document.readyState==='complete'&&routeMap?.stops?.length&&cuts.tall);
    const pause=ms=>p.waitForTimeout(ms);
    const set=async size=>{
      await p.setViewportSize(size);
      await p.waitForFunction(w=>routeMap.w===w&&cuts.tall===(w<500),size.width);
      await pause(227);
    };
    const position=(name,move=false)=>p.evaluate(([name,move])=>{
      const [a,b]={
        bridge:[0,positions.entry],lift:[cuts.car,cuts.pier],
        field:[positions.dock,positions.league],models:[positions.models,cuts.river],
        river:[cuts.river,cuts.landing],app:[positions.companion,positions.companion+positions.appHeight-positions.phones],
        pocket:[positions.media-cuts.h,positions.media],orbit:[positions.lift,positions.lift+positions.runway]
      }[name];
      if(move)scrollTo(0,mix(a,b,.45));
      return (scrollY-a)/(b-a);
    },[name,move]);
    await pause(400);
    for(const name of ['bridge','lift','field','models','river','app','pocket','orbit']){
      await position(name,true);await pause(233);
      const before=await position(name);
      await set(horizontal);
      const after=await position(name);
      const waitShot=async portrait=>{
        const source={lift:['transfer','lift-tall'],river:['canal','canal-tall'],orbit:['liftoff','liftoff-tall']}[name]?.[Number(portrait)];
        if(!source)return;
        await p.waitForFunction(({name,portrait,source,width,height})=>{
          const shot={lift:carTrack,river:streamTrack,orbit:liftTrack}[name];
          if(shot.failed||!shot.source.endsWith(source+'.mp4'))return false;
          if(name==='river'&&cuts.portraitWater!==portrait||name==='orbit'&&cuts.portraitFlight!==portrait)return false;
          if(shot.screen?.mode==='canvas')return shot.screen.layer.width===width&&shot.screen.layer.height===height;
          return shot.el.readyState>=2&&shot.el.currentSrc.endsWith(source+'.mp4')&&
            shot.el.videoWidth===width&&shot.el.videoHeight===height;
        },{name,portrait,source,...require('./video-size.cjs').size(source)});
      };
      await waitShot(false);
      assert.ok(Math.abs(before-after)<.004,name+' rotate '+before+' '+after);
      await set(vertical);
      await waitShot(true);
      assert.ok(Math.abs(before-await position(name))<.004,name+' rotate back');
      assert.ok(await p.evaluate(()=>document.querySelectorAll('canvas.instant').length<=1));
    }
    console.log('PASS 8 orientation round trips, landscape and portrait lift, canal and orbital sources');
    for(const k of [3,5,2,0]){
      await p.evaluate(i=>{scrollTo(0,positions.media);selectFilm(i)},k);
      await pause(160);
      await p.evaluate(()=>scrollTo(0,positions.media-.47*cuts.h));
      await p.waitForFunction(i=>!pocket.hidden&&previewStill.src.endsWith(films[i][0]+'.webp')&&
        previewStill.complete&&previewStill.naturalWidth>0,k);
      await p.evaluate(()=>scrollTo(0,positions.media-.12*cuts.h));
      await pause(86);
      const delta=await p.evaluate(i=>{
        const a=pocketDisplay.getBoundingClientRect(),b=entries[i].firstElementChild.getBoundingClientRect();
        return Math.max(...['top','left','height','width'].map(d=>Math.abs(a[d]-b[d])));
      },k);
      assert.ok(delta<2,'Card alignment '+delta);
    }
    await p.evaluate(()=>scrollTo(0,positions.media));
    await p.waitForFunction(()=>pocket.hidden&&!screening.inert&&!app.inert);
    console.log('PASS active poster and phone match in both directions');
    const count=await p.evaluate(()=>routeMap.stops.length);
    let checked=0;
    for(let i=0;i<count-1;i++){
      const marker=await p.evaluate(k=>{
        const a=routeMap.stops;
        if(a[k+1]-a[k]<1)return -1;
        scrollTo(0,mix(a[k],a[k+1],.45));return scrollY;
      },i);
      if(marker<0)continue;
      await pause(95);
      await p.emulateMedia({reducedMotion:'reduce'});
      await p.waitForFunction(()=>routeMap.still&&!tour&&!ride&&!cacheTrack);
      await pause(68);
      await p.emulateMedia({reducedMotion:'no-preference'});
      await p.waitForFunction(()=>!routeMap.still&&!skippedShot);
      await pause(75);
      const y=await p.evaluate(()=>scrollY);
      assert.ok(Math.abs(y-marker)<1.6,'Preference change in interval '+i+' '+marker+' -> '+y);
      checked++;
    }
    console.log('PASS reduced motion round trips at '+checked+' positions');
    // The automatic tour continues in the same scene after rotation.
    await p.evaluate(()=>{scrollTo(0,cuts.car+5);startTour()});
    await p.waitForFunction(()=>ride?.track===carTrack&&carFilm.currentTime>.21&&!carFilm.paused);
    const at=await position('lift');
    await set(horizontal);
    await p.waitForFunction(()=>tour&&ride?.track===carTrack&&!carFilm.paused&&carFilm.currentSrc.endsWith('transfer.mp4'));
    await pause(170);
    assert.ok(await position('lift')>at,'Progress after rotating the lift');
    await p.touchscreen.tap(50,230);
    await p.waitForFunction(()=>!tour&&!ride&&!resumeAfterSize);
    await set(vertical);
    assert.ok(await p.evaluate(()=>!tour&&!ride&&!resumeAfterSize),'Do not override manual control');
    console.log('PASS tour rotation and manual interruption');
    // Observe successful cue requests in a muted browser even when the
    // operating system is using headphones. The page remains opt-in.
    await p.evaluate(()=>{
      window.joins=[];
      const original=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(...args){
        if(this.src.includes('/join-'))window.joins.push(this.src.match(/join-([a-z]+)\.mp3/)[1]);
        return original.apply(this,args);
      };
    });
    const cross=()=>p.evaluate(async()=>{
      const once=()=>new Promise(r=>requestAnimationFrame(r));
      for(const [,y] of cutTimes){
        scrollTo(0,y-10);await once();await once();await once();
        scrollTo(0,y+14);await once();await once();await once();
        scrollTo(0,y-6);await once();await once();
        scrollTo(0,y+14);await once();await once();
      }
      return [...window.joins];
    });
    const list=['fold','shutter','pool','light','lens'];
    assert.deepEqual(await cross(),[]);
    await p.locator('#audio').tap();
    await p.waitForFunction(()=>soundOn&&!audio.paused);
    assert.deepEqual(await cross(),list);
    await p.locator('#audio').tap();
    await p.waitForFunction(()=>!soundOn&&audio.paused);
    assert.ok(await p.evaluate(()=>[...accents.values()].every(a=>a.el.paused)&&Object.values(sounds).every(a=>a.paused)));
    assert.deepEqual(await cross(),list);
    assert.deepEqual(failures,[]);
    console.log('PASS silent start, five single sound cues, immediate silence on mute');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
