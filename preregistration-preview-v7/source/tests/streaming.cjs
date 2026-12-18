// Exercise byte-range decoding and the two handoffs that a normal video test
// misses: switching to playback on a scrubbed frame, and losing the worker.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const url=new URL(process.env.IX_BASE||'http://127.0.0.1:4320/');
if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw Error('Local test only');
(async()=>{
  const b=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  try{
    const p=await b.newPage({viewport:{width:1440,height:820}});
    const errors=[],reads=[];
    p.setDefaultTimeout(8500);
    p.on('pageerror',e=>errors.push(e.message));
    p.context().on('response',r=>{
      if(!/\/(passage|sluice)\.mp4$/.test(r.url()))return;
      const fields=r.headers();
      reads.push({file:r.url().split('/').pop(),mode:r.request().resourceType(),
        status:r.status(),n:Number(fields['content-length']),size:Number(fields['content-range']?.split('/')[1])});
    });
    const at=x=>p.evaluate(n=>scrollTo(0,positions.dock+positions.harbor*n),x);
    // The canvas can still match the previous pending frame immediately
    // after scrollTo(). Wait for the actual destination before reversing.
    const steady=()=>p.waitForFunction(()=>track.screen?.mode==='canvas'&&
      track.screen.present===Math.round(filmPosition((scrollY-positions.dock)/positions.harbor)*track.density)&&
      track.screen.present===Math.round(track.pending*track.density)&&!ride&&!motor.moving&&!held);
    await p.goto(url.href);
    await p.waitForFunction(()=>document.readyState==='complete'&&!!positions.runway);
    await p.waitForTimeout(720);
    assert.equal(reads.length,0,'A visitor who stays on the opening must not download the passage');
    if(!await p.evaluate(()=>canQueue)){
      await at(.381);
      await p.waitForFunction(()=>!track.screen&&track.el.readyState>=2&&track.el.classList.contains('ready'));
      console.log('PASS no predecoder available, native camera is ready');
      return;
    }
    await p.evaluate(()=>scrollTo(0,positions.entry*.17));
    await p.waitForFunction(()=>bridgeTrack.screen?.mode==='canvas');
    await at(.381);
    await steady();
    await p.waitForTimeout(580);
    await steady();
    const budget=[];
    for(const file of ['passage.mp4','sluice.mp4']){
      const requests=reads.filter(x=>x.file===file);
      assert.ok(requests.length>=2&&requests.every(x=>x.mode==='fetch'&&x.status===206&&x.size>x.n),JSON.stringify(requests));
      const bytes=requests.reduce((n,q)=>n+q.n,0);
      assert.ok(bytes<requests[0].size/2,'Read too much for a single exposure '+file);
      budget.push(file+' '+bytes+' / '+requests[0].size);
    }
    assert.ok(await p.evaluate(()=>!track.el.hasAttribute('src')&&!bridgeTrack.el.hasAttribute('src')));
    console.log('PASS partial reads only',budget.join(', '));
    // Reverse over already decoded pages without another round trip. Include
    // all four windows of a delivery GOP and jumps across a page boundary.
    // The original 49 MB movie exceeds the worker's 10 MiB cache on a
    // quarter-scene round trip. Keep that case inside the same byte budget.
    const size=reads.find(x=>x.file==='sluice.mp4').size;
    const path=size>10*1024*1024?[.381,.395,.405,.415,.428,.443,.454,.469,.48]:
      [.381,.395,.428,.465,.501,.534,.573,.618,.633];
    for(const x of path.slice(1)){
      await at(x);await steady();
    }
    await p.waitForTimeout(250);
    const peak=reads.length;
    for(const x of path.slice(0,-1).reverse()){
      await at(x);await steady();
    }
    await p.waitForTimeout(240);
    assert.equal(reads.length,peak,'Recent compressed pages were downloaded again');
    console.log('PASS reverse scrub within compressed history, no duplicate requests');
    const start=await p.evaluate(()=>{
      window.transitionIX=[];
      const record=()=>{
        const v=track.el;
        transitionIX.push([scrollY,!!held||v.readyState>=2&&v.classList.contains('ready')]);
        if(ride&&transitionIX.length<1200)requestAnimationFrame(record);
      };
      const info=[scrollY,track.screen.shown/24];
      tourControl.click();record();
      return info;
    });
    await p.waitForFunction(t=>ride?.track===track&&!held&&!track.el.paused&&track.el.currentTime>t+.16,start[1]);
    assert.ok(await p.evaluate(y=>transitionIX.every(([at,visible])=>visible&&at>=y-1),start[0]),'Playback lost the parked frame');
    await p.mouse.wheel(0,121);
    await steady();
    await at(.217);
    await p.waitForTimeout(491);
    await steady();
    assert.ok(await p.evaluate(()=>document.querySelectorAll('canvas.instant').length===1&&track.screen.cache.size<=10));
    console.log('PASS initial play from a parked frame and manual interruption');
    // Simulate a decoder that stops sending frames, then reverse direction.
    await p.evaluate(()=>track.screen.worker.terminate());
    await at(.704);
    await p.waitForFunction(()=>track.plain&&!track.screen&&!held&&track.el.readyState>=2&&
      track.el.classList.contains('ready')&&Math.abs(track.el.currentTime-track.pending/24)<.02);
    await at(.126);
    await p.waitForTimeout(445);
    await p.waitForFunction(()=>!track.el.seeking&&Math.abs(track.el.currentTime-track.pending/24)<.02);
    assert.ok(await p.evaluate(()=>track.plain&&!document.querySelector('.instant,.heldExposure')));
    assert.deepEqual(errors,[]);
    console.log('PASS bounded timeout and native recovery in both directions');
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
