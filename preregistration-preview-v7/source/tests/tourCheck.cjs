// Visit the whole cue sheet with Chrome's real media clock and real controls.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.IX_BASE||'http://127.0.0.1:4320/';
const mobile=process.env.IX_TOUCH==='yes';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  try{
    const p=await browser.newPage(mobile?{
      viewport:{width:393,height:851},hasTouch:true,deviceScaleFactor:2,isMobile:true
    }:{viewport:{width:1440,height:820}});
    p.setDefaultTimeout(7600);
    await require('./visual-session.cjs')(p);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())});
    const activate=sel=>mobile?p.locator(sel).tap():p.locator(sel).click();
    const read=fn=>p.evaluate(fn);
    await p.goto(base);
    await p.waitForFunction(()=>document.readyState==='complete'&&!!positions.runway);
    if(mobile){
      const menuFirst=await read(()=>!tourControl.offsetWidth);
      if(menuFirst){await activate('#directory');await wait(275);await activate('#tourStart')}
      else await activate('#oneTake');
      await p.waitForFunction(()=>!!ride&&scrollY>150);
      await p.touchscreen.tap(52,390);
    }else{
      await activate('#oneTake');
      await p.waitForFunction(()=>!!ride&&scrollY>175);
      await activate('#oneTake');
      await wait(325);
      assert.ok(await read(()=>!ride&&!tour&&tourBookmark?.id===2));
      const pos=await read(()=>scrollY);
      await p.keyboard.press('Enter');
      await p.waitForFunction(()=>!!ride&&scrollY>175);
      await wait(407);
      assert.ok((await read(()=>scrollY))>pos);
      await p.mouse.wheel(0,118);
    }
    await p.waitForFunction(()=>!ride&&!tour&&!motor.moving);
    const mark=await read(()=>scrollY);
    await wait(314);
    assert.equal(await read(()=>scrollY),mark);
    console.log('OK  start, interruption, no residual motion, touch',mobile);
    await activate('#audio');
    await p.waitForFunction(()=>!audio.paused&&soundOn);
    await activate('#directory');
    await wait(382);
    await read(()=>{
      const r=window.dataIX={turns:[],edges:[],movies:{},modes:[],indices:[],errors:[],prev:null,id:-1,end:false,steps:0,bounds:[],wide:0};
      const probe=t=>{
        if(tour){
          if(!r.t0){r.t0=t;r.steps=tour.steps.length}
          const end=positions.lift+positions.runway;
          r.wide=Math.max(r.wide,innerWidth-document.documentElement.clientWidth);
          if(!r.bounds.length||r.bounds.at(-1).at(-1)!==end)r.bounds.push([tour.id,Math.round(t-r.t0),tour.steps.at(-1).b,end]);
          if(tour.id!==r.id){
            r.id=tour.id;r.indices.push(r.id);
            r.edges.push([r.id,Math.round(t-r.t0),Math.round(scrollY)]);
          }
          if(scrollY>positions.league+4&&scrollY<positions.lastMode&&r.modes.at(-1)!==activeMode)r.modes.push(activeMode);
          if(ride){
            const v=ride.track.el,k=ride.track.source;
            const state=r.movies[k]||={peak:0,decoded:0,playing:0,frames:0};
            state.peak=Math.max(state.peak,v.currentTime);
            state.decoded=Math.max(state.decoded,v.getVideoPlaybackQuality().totalVideoFrames);
            state.playing+=Number(!v.paused&&v.readyState>=2);
            state.frames++;
          }
          if(r.prev!==null&&r.prev>scrollY+1)r.turns.push([r.id,r.prev,scrollY]);
          r.prev=scrollY;
        }else if(r.t0){r.end=true;r.duration=(t-r.t0)/1000;return}
        requestAnimationFrame(probe);
      };
      requestAnimationFrame(probe);
    });
    await activate('#tourStart');
    await p.waitForFunction(()=>!!tour&&dataIX.t0&&tourControl.getAttribute('aria-pressed')==='true');
    await p.waitForTimeout(1120);
    const music=await read(()=>[audio.currentTime,audio.volume,soundOn]);
    assert.ok(music[0]<2.4&&music[1]>.35&&music[2],'Score rests on the first cue '+music);
    await p.waitForFunction(()=>dataIX.end,null,{timeout:180000});
    const proof=await read(()=>({...dataIX,y:scrollY,finish:positions.lift+positions.runway,settled:!tour&&!ride&&!document.documentElement.classList.contains('touring')}));
    console.log('Duration',proof.duration,'s, steps',proof.indices.length,'turns',proof.turns.slice(0,5));
    console.log('Media',JSON.stringify(proof.movies));
    console.log('Landing',proof.y,'/',proof.finish,'settled',proof.settled,'reflow',JSON.stringify(proof.bounds));
    assert.ok(proof.settled&&Math.abs(proof.finish-proof.y)<3,'Final launch position');
    assert.ok(proof.indices.length>=proof.steps-2,'Complete cue sheet');
    assert.ok(proof.indices.every((id,i)=>!i||id>proof.indices[i-1]),'Steps in order');
    assert.equal(proof.turns.length,0,'No reverse scroll');
    if(mobile)assert.ok(proof.wide<=1,'Page width must remain inside the phone viewport: '+proof.wide);
    for(const [film,t] of [['passage',5.18],[mobile?'lift-tall':'transfer',2.09],['sluice',11.80],[mobile?'canal-tall':'canal',6.77],[mobile?'liftoff-tall':'liftoff',29.78]]){
      const info=proof.movies['assets/'+film+'.mp4'];
      assert.ok(info&&info.peak>t&&info.playing>=14&&info.decoded>10,'Media clock '+film);
    }
    assert.deepEqual(proof.modes,[0,1,2]);
    assert.deepEqual(errors,[]);
    console.log('PASS continuous tour with camera-to-camera handoffs');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
