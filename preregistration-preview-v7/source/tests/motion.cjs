// Exercise the real wheel handler, the video cache and frame-accurate handoffs.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.IX_BASE||'http://127.0.0.1:4320/';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  try{
    const p=await browser.newPage({viewport:{width:1440,height:820}});
    const errors=[];
    p.setDefaultTimeout(6800);
    await require('./visual-session.cjs')(p);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())});
    await p.goto(base);
    await p.waitForFunction(()=>document.readyState==='complete'&&!!positions.runway);
    const read=expr=>p.evaluate(expr);
    const settled=async()=>{await p.waitForFunction(()=>!motor.moving&&!ride&&!scrollAnim&&!tour);await pause(70)};
    const wheel=async amount=>{await p.mouse.wheel(0,amount);await pause(84)};
    const paths=await read(()=>{
      // Same 201 px notch, sampled at the same instants. A slow native video
      // seek should not extend the final few pixels of the wheel response.
      return [240,120,60,40,20].map(hz=>{
        const m={pos:0,target:201,sign:1,speed:0,moving:true},path=[];
        for(let i=0;i<9;i++){
          for(let j=0;j<hz/20&&m.moving;j++)advanceWheel(m,1000/hz,840);
          path.push(m.pos);
        }
        return path;
      });
    });
    for(const path of paths){
      assert.ok(path.every((x,i)=>x<=201&&(!i||x>=path[i-1])&&Math.abs(x-paths[0][i])<2.5));
      assert.equal(path[7],201);
    }
    console.log('OK  wheel cadence at 20, 40, 60, 120 and 240 Hz');
    await pause(907);
    await p.mouse.move(516,288);
    await read(()=>{
      window.historyOfY=[];
      window.reportY=()=>historyOfY.push(scrollY);
      addEventListener('scroll',reportY,{passive:true});
    });
    await wheel(120);
    await settled();
    const line=await read(()=>historyOfY);
    assert.ok(line.length>=5,'The wheel should advance in several steps');
    assert.ok(line.every((y,i)=>!i||y>=line[i-1]),'Wheel reverses on a single step');
    assert.ok(Math.abs(line.at(-1)-120)<2,'A notch reaches its expected position');
    await wheel(306);
    await wheel(-72);
    const ceiling=await read(()=>scrollY);
    await settled();
    assert.ok((await read(()=>scrollY))<=ceiling,'Direction reversal');
    const flags=await read(()=>{
      function test(deltaY,extra={}){
        const event=new WheelEvent('wheel',{deltaY,bubbles:true,cancelable:true,...extra});
        document.body.dispatchEvent(event);
        return event.defaultPrevented;
      }
      return [test(120,{ctrlKey:true}),test(100,{shiftKey:true}),test(120,{deltaX:130}),test(7.431)];
    });
    assert.deepEqual(flags,[false,false,false,false]);
    await read(()=>removeEventListener('scroll',reportY));
    const x=await read(()=>scrollY);
    await p.keyboard.press('PageDown');await pause(533);
    assert.ok((await read(()=>scrollY))>=x+340,'Native keyboard scroll');
    await p.locator('#directory').click();
    const locked=await read(()=>scrollY);
    await wheel(132);await pause(340);
    assert.equal(await read(()=>scrollY),locked);
    await p.keyboard.press('Escape');
    await pause(310);
    console.log('OK  wheel, reversal, native precision and keyboard, dialog isolation, '+line.length+' positions');
    const marks=['bridgeTrack','carTrack','track','streamTrack','liftTrack'];
    for(let k=0;k<marks.length;k++){
      const probe=async val=>{
        await p.evaluate(([k,u])=>{
          const spans=[
            [.031*positions.entry,.726*positions.entry],
            [cuts.car,cuts.pier],
            [positions.dock,positions.league],
            [cuts.river,cuts.landing],
            [positions.lift+positions.runway*.074,positions.lift+positions.runway]
          ];
          const [lo,hi]=spans[k];
          window.testCamera=[bridgeTrack,carTrack,track,streamTrack,liftTrack][k];
          window.scrollTo(0,lo+u*(hi-lo));
        },[k,val]);
        await pause(180);
        await p.waitForFunction(()=>{
          const {el,pending,fps,running,screen}=testCamera;
          if(running)return false;
          if(screen?.mode==='canvas')return screen.shown===pending&&screen.layer.isConnected;
          if(el.seeking||el.readyState<2||!el.classList.contains('ready'))return false;
          if(Math.abs(el.currentTime-pending/24)>.75/fps)return false;
          return true;
        });
      };
      await probe(.29);await pause(530);
      await probe(.73);
      const f1=await read(()=>testCamera.pending);
      await probe(.213);
      const info=await read(()=>{
        const tr=testCamera;
        return {time:tr.pending,source:tr.source,fps:tr.fps,queue:tr.screen?.mode||'native',frames:tr.screen?.cache.size||0,count:document.querySelectorAll('canvas.instant').length};
      });
      assert.ok(info.time<f1,marks[k]+' backward seek');
      assert.equal(info.fps,48);
      assert.ok(info.count<=1&&info.frames<=10,'Bounded frame cache');
      console.log('OK ',info.source,info.fps+'fps',info.queue,info.frames+' cached');
    }
    const target=await read(()=>({
      lift:Math.abs(cuts.pier-positions.dock-fieldFromFrame(0)*positions.harbor),
      head:filmPosition((cuts.pier-positions.dock)/positions.harbor),
      end:filmPosition(1),
      continuous:tourCues().every((c,k,list)=>k===0||Math.abs(c.a-list[k-1].b)<2)
    }));
    assert.ok(target.lift<.001&&target.head<.001&&target.end===287&&target.continuous,'Matching camera positions');
    const checks=[['league',0,'#modes button'],['models',-2,'#addLook'],['city',0,'.cityStory'],['city',-1,'.cityStory:nth-child(2)'],
      ['companion',0,'.featureList button'],['media',0,'.filmControls button'],['lift',0,'.endCopy .cta']];
    for(const [key,d,selector] of checks){
      await p.evaluate(([k,x])=>scrollTo(0,positions[k]+x),[key,d]);
      await pause(565);
      assert.ok(await p.evaluate(k=>{
        const el=document.querySelector(k), box=el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
      },selector),'Hit target '+key);
    }
    await p.locator('#oneTake').click();await p.waitForFunction(()=>ride?.track===liftTrack&&!!tour);
    await pause(714);
    await wheel(121);await settled();
    const still=await read(()=>scrollY);
    await pause(254);assert.equal(await read(()=>scrollY),still);
    await read(()=>setMotion(true,false));
    await pause(236);
    assert.ok(await read(()=>!cacheTrack&&[shaft,bank,$('.lensGap'),$('.reelRunway'),$('.signalGap'),$('#oneTake')].every(el=>!el.offsetHeight)));
    await wheel(-115);
    assert.equal(await read(()=>motor.moving),false);
    assert.deepEqual(errors,[]);
    console.log('OK  lens match, page boundaries, wheel cancellation and reduced motion');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
