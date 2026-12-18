// Check hero touch targets after a reload and a trip down and back up the page.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const origin=process.env.IX_BASE||'http://127.0.0.1:4320/';
(async()=>{
  const b=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  try{
    for(const mobile of [false,true]){
      const p=await b.newPage(mobile?{viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:2}:{viewport:{width:1440,height:842}});
      const errors=[];
      p.on('pageerror',err=>errors.push(err.message));
      p.setDefaultTimeout(8000);
      await require('./visual-session.cjs')(p);
      await p.goto(origin);
      for(let i=0;i<4;i++){
        if(i)await p.reload();
        await p.waitForFunction(()=>document.querySelector('.pane.live video.ready')&&scrollY===0);
        const hit=async selector=>{
          const xys=await p.evaluate(s=>{
            const target=document.querySelector(s);
            const r=target.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
            if(!target.contains(document.elementFromPoint(x,y)))return null;
            return [x,y];
          },selector);
          assert.ok(xys,'Blocked '+selector);
          if(mobile)await p.touchscreen.tap(...xys);
          else await p.mouse.click(...xys);
          await p.waitForTimeout(60);
        };
        await p.locator('.mini').click();
        await p.locator('#player').waitFor();
        await p.keyboard.press('Escape');
        await p.locator('#panel').waitFor({state:'hidden'});
        await p.waitForFunction(()=>getComputedStyle(document.querySelector('.heroFoot')).opacity>.9);
        for(let k=0;k<5;k++){
          await hit('.scenes button[data-step="1"]');
          assert.equal(await p.innerText('#sceneNum'),String(1+(k+1)%5).padStart(2,'0'));
        }
        await p.evaluate(()=>window.scrollTo(0,innerHeight*1.65));
        await p.waitForTimeout(370);
        await p.evaluate(()=>window.scrollTo(0,0));
        await p.waitForFunction(()=>!document.querySelector('.hero').inert&&document.querySelector('#crossing').inert);
        await p.waitForTimeout(170);
        await hit('.scenes button[data-step="-1"]');
        assert.equal(await p.innerText('#sceneNum'),'05');
        console.log('Hero hit test OK',mobile?'phone':'desktop',i+1);
      }
      assert.deepEqual(errors,[]);
      await p.close();
    }
  }finally{await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
