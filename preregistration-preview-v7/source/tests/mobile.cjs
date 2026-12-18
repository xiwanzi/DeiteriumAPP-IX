// Touch coordinates, focus and clipping in a phone browser context.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const origin=process.env.IX_BASE||'http://127.0.0.1:4320/';
(async()=>{
  const b=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  const issues=[],errors=[];
  try{
    const p=await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,hasTouch:true,isMobile:true,acceptDownloads:true});
    p.setDefaultTimeout(9000);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())});
    const wait=t=>p.waitForTimeout(t);
    const exists=s=>p.waitForFunction(expr=>!!document.querySelector(expr),s);
    const go=async id=>{
      await p.evaluate(id=>scrollTo(0,document.getElementById(id).offsetTop),id);
      await wait(825);
    };
    const close=async()=>{await p.keyboard.press('Escape');await p.locator('#panel').waitFor({state:'hidden'});await wait(220)};
    const safe=async (selector,strict=true)=>{
      const result=await p.evaluate(sel=>{
        const target=document.querySelector(sel);
        if(!target)return 'missing';
        const r=target.getBoundingClientRect();
        const x=r.left+r.width/2,y=r.top+r.height/2;
        if(!r.width||!r.height||getComputedStyle(target).visibility==='hidden')return 'invisible';
        if(r.left< -2||r.right>innerWidth+2||r.top< -2||r.bottom>innerHeight+2)
          return 'out of frame '+[r.left,r.top,r.width,r.height].map(Math.round).join(',');
        const hit=document.elementFromPoint(x,y);
        return target.contains(hit)?[x,y]:'behind '+(hit?.className?.baseVal||hit?.className||hit?.tagName);
      },selector);
      if(!Array.isArray(result)){
        const label=p.viewportSize().width+' '+selector+' '+result;
        if(strict)throw Error(label);
        issues.push(label);return;
      }
      return result;
    };
    const tap=async selector=>{const pt=await safe(selector);await p.touchscreen.tap(...pt);await wait(175)};
    await require('./visual-session.cjs')(p);
    await p.goto(origin);await wait(1920);
    await safe('.hero .officialLink');
    assert.equal(await p.getAttribute('.officialLink','href'),'https://www.deuteriumix.com/');
    assert.equal(await p.locator('main [data-film],main button:has(use[href="#play"]),video[controls]').count(),0);
    await tap('.hero .cta');
    await exists('#keepPass[href]');
    assert.equal(await p.innerText('#player'),'Star_IX');await close();
    await tap('#directory');await wait(440);
    await p.locator('.menuContent a[href="#expedition"]').tap();await wait(1150);
    await exists('.fieldFrame :is(video.ready,canvas.ready.instant)');await tap('#inspectBoss');await exists('.inspection.online');
    await p.locator('.wire').tap();await wait(520);
    assert.equal(await p.innerText('.statusLamp'),'结构扫描');await close();
    await tap('#brief');await wait(450);await p.locator('#unseal').tap();
    await p.locator('#readNext').tap();await p.locator('#readNext').tap();await exists('.stationPage.signed');await close();
    await go('frontline');await tap('#modes button:nth-child(3)');await exists('.combatShot.chosen video.ready');
    assert.equal(await p.locator('.dispatch,#real,#wallpapers').count(),0);
    assert.equal(await p.locator('dialog video').count(),0);
    await p.setViewportSize({width:844,height:390});await wait(600);
    await safe('#modes button:last-child',false);
    await p.setViewportSize({width:390,height:844});await wait(440);
    await go('city');
    for(const card of await p.locator('.cityStory').all()){
      await card.tap();assert.equal(await p.locator('dialog[open]').count(),0);
    }
    await go('app');await tap('.featureList button:nth-child(3)');await wait(920);
    await tap('.screens [data-layer="0"]');await wait(570);await tap('.readerNav > button:last-child');
    assert.equal(await p.innerText('#panelTitle'),'我的钱包');await close();
    console.log('OK  mobile pass, directory, WebGL, journal, mode rotation, companion');
    await go('media');
    for(let i=0;i<6;i++){
      await p.locator('.film[data-slot="0"] .filmStill').tap();
      assert.equal(await p.locator('dialog[open]').count(),0);
      assert.equal(await p.innerText('#archiveIndex'),'0'+(i+1));
      await p.locator('.filmControls button:last-child').tap();
    }
    console.log('OK  touch on all 10 stills stays in the current chapter');
    assert.equal(await p.locator('.archiveEnd button').count(),0);
    for(const [width,height] of [[320,568],[360,740],[432,932],[768,1024],[844,390],[1024,690]]){
      await p.setViewportSize({width,height});await wait(280);
      for(const [id,selectors] of Object.entries({
        start:['.hero .cta','.hero .officialLink','#audio','.mini','#directory','.scenes button[data-step="1"]'],
        expedition:['#brief','#inspectBoss','.route button:last-child'],
        frontline:['#modes button:nth-child(3)'],
        city:['.cityStory:first-child .storyCopy'],
        app:['.appInfo .jump','.featureList button:nth-child(4)'],
        launch:['.endCopy .cta']
      })){
        await go(id);
        for(const sel of selectors)await safe(sel,false);
        if(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+3))issues.push(width+' overflow '+id);
      }
      console.log('Checked',width,height,issues.length);
    }
    assert.deepEqual(errors,[]);
    assert.deepEqual(issues,[]);
    console.log('PASS touch and layout');
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
