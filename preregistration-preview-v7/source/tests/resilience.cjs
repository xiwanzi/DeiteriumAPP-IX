// Simulate a failed request, a blocked media play, a failed scene and a
// browser without WebCodecs. All failures occur in an isolated context.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.IX_BASE||'http://127.0.0.1:4320/';
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  try{
    const p=await browser.newPage({viewport:{width:1400,height:841}});
    p.setDefaultTimeout(6500);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.addInitScript(()=>{
      Reflect.deleteProperty(window,'VideoDecoder');
      const play=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(...args){
        if(this.classList.contains('cover')&&this.closest('.launchFilm')){
          window.noPlay=true;
          return Promise.reject(new DOMException('Test: autoplay unavailable','NotAllowedError'));
        }
        return play.apply(this,args);
      };
    });
    await p.route(/\/assets\/(?:passage|sluice|liftoff)\.mp4(?:\?.*)?$/,route=>{
      const src=route.request().url();
      if(src.endsWith('liftoff.mp4'))return route.continue();
      return route.abort('failed');
    });
    await p.goto(base);
    await p.waitForFunction(()=>document.readyState==='complete'&&!!positions.runway);
    await p.evaluate(()=>scrollTo(0,positions.entry*.21));
    await p.waitForFunction(()=>bridgeTrack.failed);
    assert.ok(await p.evaluate(()=>!canQueue&&getComputedStyle(hero).visibility!=='hidden'));
    await p.evaluate(()=>scrollTo(0,positions.dock+positions.harbor*.34));
    await p.waitForFunction(()=>track.failed&&frameStill.src.endsWith('pump.webp'));
    await p.evaluate(()=>scrollTo(0,positions.dock+positions.harbor*.764));
    await p.waitForFunction(()=>frameStill.src.endsWith('warden.webp')&&frameStill.naturalWidth>0);
    assert.ok(await p.evaluate(()=>!track.el.classList.contains('ready')));
    assert.equal(await p.locator('dialog[open],[data-film],#quietFilm,video[controls]').count(),0);
    await p.emulateMedia({reducedMotion:'reduce'});
    await p.waitForSelector('html.quiet');
    assert.equal(await p.locator('[data-film],#quietFilm,video[controls]').count(),0);
    await p.emulateMedia({reducedMotion:'no-preference'});
    await p.waitForFunction(()=>!reduce.matches);
    const duration=await p.evaluate(()=>{
      scrollTo(0,positions.lift+positions.runway*.79);
      const initial=span((scrollY-positions.lift)/positions.runway,.074,1);
      const remaining=(1-initial)*launchLength/24;
      window.runTrace={remaining,initial,drift:0,ticks:0};
      startTour();
      const inspect=()=>{
        if(!tour)return;
        const q=tour.steps[tour.id];
        if(window.noPlay&&!ride&&q.track===liftTrack&&tour.clock>20){
          const now=span((scrollY-positions.lift)/positions.runway,.074,1);
          const drift=Math.abs((now-initial)*launchLength/24-tour.clock*.001);
          runTrace.drift=Math.max(runTrace.drift,drift);
          runTrace.ticks++;
        }
        requestAnimationFrame(inspect);
      };
      requestAnimationFrame(inspect);
      return remaining;
    });
    await p.waitForFunction(()=>!!window.noPlay&&!tour&&!ride,null,{timeout:Math.ceil(duration*1000)+2700});
    const trace=await p.evaluate(()=>runTrace);
    assert.ok(trace.ticks>10&&trace.drift<.10,'Fallback follows original camera timing '+JSON.stringify(trace));
    console.log('Stepped flight',trace);
    const final=await p.evaluate(()=>[scrollY,positions.lift+positions.runway]);
    assert.ok(Math.abs(final[0]-final[1])<=1,'Autoplay fallback lands on the orbit shot');
    assert.deepEqual(errors,[]);
    console.log('PASS static scene fallback, no fallback video buttons and uninterrupted tour without autoplay or WebCodecs');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
