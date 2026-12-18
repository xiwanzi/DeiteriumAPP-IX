// Local character studio, eight YSM outfits, fallback, credits and squad.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.IX_BASE||'http://127.0.0.1:4320/';
const mobile=process.env.IX_TOUCH==='yes';
const inspect=base+('#residents');
const wait=n=>new Promise(r=>setTimeout(r,n));
const errors=[];
(async()=>{
  const browser=await chromium.launch({channel:'chrome',args:['--mute-audio'],headless:true});
  try{
    const p=await browser.newPage(mobile?{
      viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true
    }:{viewport:{width:1440,height:820}});
    p.on('pageerror',e=>errors.push(e.message));
    p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())});
    p.setDefaultTimeout(9200);
    const on=(sel,idx=0)=>p.locator(sel).nth(idx);
    const hit=async(sel,idx=0)=>mobile?on(sel,idx).tap():on(sel,idx).click();
    const esc=async()=>{await p.keyboard.press('Escape');await p.waitForFunction(()=>!panel.open);await wait(295)};
    const loaded=(idx)=>p.waitForFunction(i=>actorIndex===i&&rigState.loaded===outfits[i][0]&&stand.classList.contains('modeled'),idx);
    await require('./visual-session.cjs')(p,'team');
    await p.goto(inspect);
    await p.waitForFunction(()=>rigState.loaded||stand.classList.contains('flat'));
    const active=await p.evaluate(()=>!!rigState.renderer);
    console.log('Renderer',active?'WebGL 2':'portrait fallback','touch',mobile);
    assert.equal(await p.locator('.modelShots button').count(),8);
    for(let i=0;i<8;i++){
      await hit('.modelShots button',i);
      if(active)await loaded(i);
      else await p.waitForFunction(()=>stand.classList.contains('flat')&&portraitStand.complete);
      await wait(151);
      const info=await p.evaluate(()=>({
        name:document.querySelector('.billing h3').textContent,idx:actorIndex,src:portraitStand.src,expected:outfits[actorIndex][0],
        err:rigState.renderer?figure.getContext('webgl2').getError():0,
        selected:[...rack.children].filter(el=>el.getAttribute('aria-pressed')==='true').length
      }));
      assert.equal(info.idx,i);assert.equal(info.selected,1);assert.equal(info.err,0);
      assert.ok(info.name.endsWith('酒狐')&&info.src.endsWith('idle-'+info.expected+'.webp'));
    }
    await wait(430);
    if(active){
      const box=await on('.figureModel').boundingBox();
      const x=box.x+box.width*.48,y=box.y+box.height*.54;
      const before=await p.evaluate(()=>rigState.yaw);
      if(mobile){
        const cdp=await p.context().newCDPSession(p);
        for(let i=0;i<9;i++){
          await cdp.send('Input.dispatchTouchEvent',{type:i===0?'touchStart':i===8?'touchEnd':'touchMove',touchPoints:i===8?[]:[{x:x+i*11,y}]});
          await wait(20);
        }
        await cdp.detach();
      }else{
        await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+97,y-21,{steps:8});await p.mouse.up();
      }
      await wait(220);
      assert.ok(Math.abs((await p.evaluate(()=>rigState.yaw))-before)>.33,'Horizontal turn');
      await hit('#sayHello');
      await p.waitForFunction(()=>rigState.epoch>0);
      await hit('#dolly');
      await p.waitForFunction(()=>rigState.zoom>.90);
      await hit('#straighten');
      await p.waitForFunction(()=>rigState.zoom<.08&&Math.abs(rigState.yaw-rigState.target)<.025);
      await on('.figureModel').press('ArrowLeft');
      await p.waitForFunction(()=>Number(figure.getAttribute('aria-valuenow'))<=-17);
      await on('.figureModel').press('Home');
    }
    await hit('#inspectCast');
    await p.waitForFunction(()=>rigState.full&&panel.open&&panel.contains(stand));
    await hit('.lookArrows button',1);
    if(active)await loaded(0);
    assert.equal(await p.evaluate(()=>actorIndex),0);
    await hit('.lookArrows button',0);
    if(active)await loaded(7);
    await esc();
    assert.ok(await p.evaluate(()=>!rigState.full&&cast.contains(stand)&&actorIndex===7));
    await hit('#byline');
    assert.equal(await p.locator('dialog dl dt').count(),8);
    assert.ok((await on('dialog a[href*="creativecommons"]').textContent()).includes('BY-NC-SA'));
    await esc();
    assert.equal(await p.locator('[data-view="album"],.castShots,.castingPhotos,.nowShowing').count(),0);
    assert.ok(await on('.studioStand').isVisible());
    if(mobile)await hit('.modelShots button',0);
    else await hit('.castingControls .arrows button',1);
    if(active)await loaded(0);
    assert.equal(await p.evaluate(()=>actorIndex),0);
    if(mobile)await hit('.modelShots button',7);
    else await hit('.castingControls .arrows button',0);
    if(active)await loaded(7);
    assert.equal(await p.evaluate(()=>actorIndex),7);
    await hit('#addLook');
    await hit('#ixSaveLook');
    await p.waitForFunction(()=>!panel.open);
    assert.deepEqual(await p.evaluate(()=>state.members[0]),{name:'Star_IX',avatar:8,self:true});
    await p.reload();await p.waitForFunction(()=>document.readyState==='complete'&&!!positions.models);
    await p.waitForFunction(()=>state.members[0].self);
    assert.deepEqual(await p.evaluate(()=>state.members[0]),{name:'Star_IX',avatar:8,self:true});
    if(active){
      await loaded(0);
      await p.evaluate(()=>setMotion(true,false));
      await p.waitForFunction(()=>!rigState.raf);
      await hit('.modelShots button',2);
      await loaded(2);
      await hit('#dolly');
      await p.waitForFunction(()=>rigState.zoom===1&&!rigState.raf);
      const have=await p.evaluate(()=>{
        window.loss=figure.getContext('webgl2').getExtension('WEBGL_lose_context');
        if(loss)loss.loseContext();
        return !!loss;
      });
      if(have){
        await p.waitForFunction(()=>stand.classList.contains('flat')&&portraitStand.complete);
        await wait(204);
        await p.evaluate(()=>loss.restoreContext());
        await loaded(2);
      }
    }
    // Change several outfits before the first link finishes. A slow driver
    // must not swap the first selection over the player's final choice.
    if(active&&!mobile){
      const more=await browser.newPage({viewport:{width:1360,height:810}});
      more.setDefaultTimeout(8100);
      more.on('pageerror',e=>errors.push(e.message));
      await more.addInitScript(()=>{
        const prototype=window.WebGL2RenderingContext?.prototype;
        if(!prototype)return;
        const query=prototype.getProgramParameter;
        prototype.getProgramParameter=function(program,pname){
          if(this.canvas.classList.contains('figureModel')&&pname===0x91B1){
            window.waitForProgram=true;
            if(!window.resumeLink)return false;
          }
          return query.call(this,program,pname);
        };
      });
      await more.goto(inspect);
      await more.waitForFunction(()=>window.waitForProgram||rigState.loaded);
      await more.evaluate(()=>{
        for(const i of [4,5,2,6,1,6])wear(i,true);
        window.resumeLink=true;
      });
      await more.waitForFunction(()=>rigState.loaded===outfits[6][0]);
      await wait(510);
      const final=await more.evaluate(()=>[actorIndex,rigState.loaded,rigState.loading,!!rigState.ready,
        figure.getContext('webgl2').getError()]);
      assert.deepEqual(final,[6,'22','',false,0]);
      await more.close();

      // A separate browser context simulates hardware without the optional
      // non-blocking link-status extension.
      const sync=await browser.newPage();
      sync.on('pageerror',e=>errors.push(e.message));
      await sync.addInitScript(()=>{
        const prototype=window.WebGL2RenderingContext?.prototype;
        if(!prototype)return;
        const ext=prototype.getExtension;
        prototype.getExtension=function(name){
          if(name==='KHR_parallel_shader_compile')return null;
          return ext.call(this,name);
        };
      });
      await sync.goto(inspect);
      await sync.waitForFunction(()=>rigState.loaded===outfits[0][0],null,{timeout:8100});
      assert.equal(await sync.evaluate(()=>figure.getContext('webgl2').getError()),0);
      await sync.close();
      console.log('PASS rapid outfit changes and optional asynchronous shader compilation');
    }
    // A browser without WebGL must have equivalent portraits, credits and a usable picker.
    await p.addInitScript(()=>{
      const original=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(kind,...args){
        if(kind==='webgl2'&&this.classList.contains('figureModel'))return null;
        return original.call(this,kind,...args);
      };
    });
    await p.goto(base+'#start');await p.reload();await p.goto(inspect);
    await p.waitForFunction(()=>stand.classList.contains('flat')&&portraitStand.complete);
    await hit('.modelShots button',5);
    await p.waitForFunction(()=>portraitStand.currentSrc.endsWith('idle-11.webp')&&portraitStand.naturalWidth>500);
    assert.ok(await on('.poseFallback').isVisible());
    assert.deepEqual(errors,[]);
    console.log('PASS 8 looks, interaction, enlarged view, credits, squad, reduced motion and fallback');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
