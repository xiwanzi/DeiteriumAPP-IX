// Regression checks for the complete release. Everything runs in a fresh browser context.
const {chromium}=require('playwright');
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const origin=process.env.IX_BASE||'http://127.0.0.1:4320/';
const draft=process.env.IX_RUSH==='yes';
const errors=[],requests=new Set();
(async()=>{
  const b=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  try {
    const ctx=await b.newContext({acceptDownloads:true,viewport:{width:1440,height:840}});
    const p=await ctx.newPage();
    p.setDefaultTimeout(7000);
    p.on('pageerror',err=>errors.push(err.message));
    p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())});
    const scope=new URL('.',origin);
    p.on('request',request=>{
      const url=new URL(request.url());
      const local=url.href.startsWith(scope.href)||url.protocol==='data:'||
        url.protocol==='blob:'&&url.origin===scope.origin;
      if(!local)errors.push('external '+url.href);
      requests.add(url.href);
    });
    const click=s=>p.locator(s).first().click();
    const eq=async(s,expect)=>assert.equal((await p.locator(s).first().innerText()).trim(),expect,s);
    const press=k=>p.keyboard.press(k);
    const shown=s=>p.locator(s).first().waitFor({state:'visible'});
    const settled=()=>p.waitForTimeout(360);
    const idle=async()=>{await p.locator('#panel').waitFor({state:'hidden'});await p.waitForTimeout(110)};
    const dismiss=async()=>{await press('Escape');await idle()};
    const see=s=>p.waitForFunction(expr=>Boolean(document.querySelector(expr)),s);
    async function section(id){
      await p.evaluate(id=>window.scrollTo(0,window.scrollY+document.querySelector('#'+id).getBoundingClientRect().top),id);
      await p.waitForTimeout(520);
    }
    const download=async s=>{
      const [dl]=await Promise.all([p.waitForEvent('download'),click(s)]);
      const data=await fs.readFile(await dl.path());
      assert.ok(data.length>120);
      return data;
    };
    await require('./visual-session.cjs')(p);
    await p.goto(origin); await p.bringToFront();
    await see('.pane.live video.ready');
    const noPlayback=async()=>{
      assert.equal(await p.locator('[data-film],#followTeam,#quietFilm,.watchChase,.viewFallback,#board,#riverside,#rise,dialog video,video[controls]').count(),0);
      assert.equal(await p.locator('main a[href$=".mp4"],main button:has(use[href="#play"])').count(),0);
    };
    await noPlayback();
    await eq('.hero .officialLink','进入官网');
    assert.equal(await p.getAttribute('.officialLink','href'),'https://www.deuteriumix.com/');
    assert.equal(await p.getAttribute('.officialLink','target'),'_blank');
    assert.equal(await p.locator('.dispatch,#real,#wallpapers').count(),0);
    assert.equal(await p.innerText('.hero-brand-name'),'DEUTERIUM');
    await p.waitForFunction(()=>document.fonts.status==='loaded'&&!document.querySelector('.heroFoot').getAnimations().length);
    assert.ok(await p.evaluate(()=>!panel.open&&scrollY===0&&!location.hash));
    const official='https://www.deuteriumix.com/';
    await ctx.route(official,r=>r.fulfill({status:200,contentType:'text/html',body:'<title>Local link check</title>'}));
    const [out]=await Promise.all([p.waitForEvent('popup'),click('.officialLink')]);
    await out.waitForLoadState();assert.equal(out.url(),official);await out.close();
    await p.bringToFront();
    const afterOfficial=await p.evaluate(()=>({y:scrollY,panel:panel.open,hash:location.hash,focused:document.activeElement.className}));
    if(process.env.IXWORK)await p.screenshot({path:path.join(process.env.IXWORK,'official-new.png')});
    assert.ok(!afterOfficial.panel&&afterOfficial.y===0&&!afterOfficial.hash,JSON.stringify(afterOfficial));
    console.log('PASS official link opens separately, Gate 7 has no action, no video launchers');
    await click('#audio');
    await p.waitForFunction(()=>document.querySelector('#theme').currentTime>.035);
    await click('.hero .cta');await eq('#player','Star_IX');
    await eq('#panelTitle','预约成功');
    await see('#keepPass[href]');
    const pass=await download('#keepPass');
    assert.equal(pass.readUInt32BE(16),1200);assert.equal(pass.readUInt32BE(20),1800);
    await click('.passPicker button:nth-child(4)');await eq('#passStyle','重返星空');
    await see('#keepPass[download*="launch-pad"][href]');
    assert.match(String(await download('a[download$="ics"]')),/DTSTART:20261231T040000Z\r\n/);
    await dismiss(); await eq('.mini','已预约');await section('milestones');await eq('[data-total]','1');await section('start');
    await p.reload(); await see('.pane.live video.ready');await eq('.mini','已预约');
    await click('.mini');await click('#cancel');await click('#ixKeep');await eq('#player','Star_IX');await dismiss();
    console.log('OK  music, one-click booking, pass, reload, calendar & retain');
    await p.waitForFunction(()=>scrollY===0&&document.querySelector('.heroFoot').getAnimations().length===0);
    for(let i=2;i<=5;i++){
      await click('.scenes button[data-step="1"]');
      await eq('#sceneNum','0'+i);
      await p.waitForFunction(()=>document.querySelector('.pane.live img').naturalWidth>0);
      if(i===4){
        await eq('#sceneName','水乡画卷');
        assert.equal(await p.getAttribute('.pane.live img','src'),'assets/hero-1-water-town.webp');
      }
    }
    await click('.scenes button[data-step="1"]');await eq('#sceneNum','01');
    await click('#top nav a[href="#expedition"]');
    await p.waitForFunction(()=> Math.abs(document.querySelector('#expedition').getBoundingClientRect().top)<2);
    await see('.fieldFrame :is(video,canvas).ready');
    const route=['雾港七号闸','集水泵房','主闸开启','镇闸机'];
    for(const n of [1,2,3,0]){
      await click('.route button:nth-child('+(n+1)+')');
      await p.waitForFunction(s=>document.querySelector('#missionTitle').textContent===s,route[n]);
      await p.waitForTimeout(1095);
      await eq('.transmission span',['七号闸，四人下井。','七号泵，试转正常。','井上，谁给主井送的电？','主井没送电。'][n]);
      assert.equal(await p.locator('.missionCredit').evaluate(el=>Number(getComputedStyle(el).opacity)),n===0?1:0);
      const point=await p.evaluate(()=>track.screen?.mode==='canvas'?track.screen.shown/24:track.el.currentTime);
      assert.ok(Math.abs(point-[1.30,4.73,8.01,9.72][n])<.24,'Frame '+point);
      if(n===1){
        await click('.propMarker');await eq('#panelTitle','旁通阀站');
        await press('ArrowRight');await eq('#panelTitle','二号断路器');await dismiss();
      }
    }
    await click('#inspectBoss');await see('.inspection.online');await eq('#panelTitle','镇闸机');await noPlayback();
    await click('.poseControls button:nth-child(2)');await click('.wire');
    await eq('.statusLamp','结构扫描');
    const spec=await p.locator('canvas.model').boundingBox();
    await p.mouse.move(spec.x+122,spec.y+141);await p.mouse.down();
    await p.mouse.move(spec.x+spec.width*.69,spec.y+spec.height*.73,{steps:8});await p.mouse.up();
    await p.locator('canvas.model').focus();await press('Home');await see('.poseControls button:first-child[aria-pressed="true"]');
    await dismiss();
    await click('#brief');await eq('#panelTitle','货运信封');
    await click('#unseal');await eq('#panelTitle','井上传来的回执');
    await click('#readNext');await eq('#panelTitle','七号泵复测单');
    await click('#readNext');await see('.stationPage.signed');await press('ArrowLeft');await eq('#panelTitle','井上传来的回执');
    await click('.backNotes');await eq('#panelTitle','货运信封');
    for(let i=0;i<4;i++)await click('.evidenceNav .arrows button:last-child');
    await eq('#panelTitle','升井呼叫器');
    await click('#answer');await shown('.epilogue');
    await see('.epilogue a[href]');
    assert.ok((await download('.epilogue a')).length>3600);
    await eq('.epilogue .lightCaption b','七号闸夜班　下井 4 人，升井 4 人');
    assert.match(await p.innerText('.epilogue .lightCaption span'),/回执已签收/);
    await dismiss();await eq('.noteCount','5 / 5');
    await click('.mini');await click('.passPicker button:nth-child(5)');await eq('#passStyle','桥边的好天气');
    await see('#keepPass[download*="canal"][href]');
    assert.equal((await download('#keepPass')).readUInt32BE(20),1800);
    await click('.passPicker button:nth-child(6)');await eq('#passStyle','远征归来');
    await see('#keepPass[download*="pass-home"][href]');
    assert.ok((await download('#keepPass')).length>450000);await dismiss();
    console.log('OK  five scenes, chapter links, both seek directions, scene hotspot, five notes and epilogue');
    await click('#top nav a[href="#frontline"]');await p.waitForTimeout(975);
    await see('.battlePlates video.ready');
    for(let n of [2,3,1]){
      await click('#modes button:nth-child('+n+')');
      await eq('#modeTitle',['团队死斗','征服','热点争夺'][n-1]);
      await eq('.objective p',['每淘汰一人，队伍得 1 分。','守住的据点越多，得分越快。','热点每分钟转移，守住一秒得一分。'][n-1]);
      await see('.combatShot.chosen video.ready');
      await p.waitForFunction(()=>[...document.querySelectorAll('.battlePlates video')].every(v=>v.paused!==v.parentElement.classList.contains('chosen')));
    }
    assert.equal(await p.locator('.combatDock .reelActions').count(),0);
    await section('print');await see('.turntable img');
    await click('.angles button:nth-child(3)');await see('.turntable video.ready');await p.waitForFunction(()=>document.querySelector('.sculpture').getAttribute('aria-valuenow')==='180');
    await p.locator('.sculpture').focus();await press('ArrowRight');await p.waitForTimeout(520);
    assert.notEqual(await p.getAttribute('.sculpture','aria-valuenow'),'180');
    await click('.angles button:last-child');
    await p.waitForFunction(()=>document.querySelector('.collectorScene video').currentTime>3.21&&document.querySelector('.collectorScene video').classList.contains('ready'));
    const area=await p.locator('.sculpture').boundingBox();
    await p.mouse.move(718,area.y+area.height/2);await p.mouse.down();await p.mouse.move(1130,area.y+area.height/2,{steps:9});await p.mouse.up();await settled();
    await section('rewards');await click('.prize:last-child');await eq('#panelTitle','彗星印花集');await click('.prizeDialog a');
    await idle();
    await p.waitForFunction(()=>Math.abs(document.querySelector('#print').getBoundingClientRect().top)<2);
    console.log('OK  modes, collectibles, keyboard and pointer interaction');
    await section('squad');
    await click('#teamAction');await see('#members .member:first-child strong');await click('#members .member:first-child');
    await click('.avatarSelect button:nth-child(3)');await click('#ixSaveLook');
    await idle();await eq('#size','1');await eq('#members .member:first-child strong','Star_IX');
    await eq('#teamAction','分享链接');
    await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{window.testLink=value}}}));
    await click('#members .member:last-child');await p.waitForFunction(()=>window.testLink?.includes('#invite='));
    assert.equal(await p.locator('dialog[open]').count(),0);
    assert.equal(await p.locator('#inside input[name=nickname]').count(),0);
    await click('.mini');await click('#cancel');await click('#ixExit');await idle();
    await eq('.mini','预约');await section('milestones');await eq('[data-total]','0');
    await section('residents');
    assert.equal(await p.locator('#residents [data-view],.castShots,.castingPhotos,.nowShowing').count(),0);
    await click('.modelShots button:nth-child(2)');await eq('#actorIndex','02');
    await click('.castingControls .arrows:last-child button');await eq('#actorIndex','03');
    await click('#inspectCast');await see('.lookFull .studioStand');await dismiss();
    await see('.castingBody .studioStand');
    await section('city');
    const cards=p.locator('.cityStory,.film');
    assert.equal(await cards.count(),10);
    assert.ok(await cards.evaluateAll(nodes=>nodes.every(el=>el.tagName==='FIGURE'&&el.tabIndex<0&&
      !el.matches('button,a,[role=button],[data-film]')&&!el.querySelector('button,a,[tabindex],[data-film],.storyOpen,.playRing,.filmDuration'))));
    await eq('.cityStory:last-child strong','水乡古镇');
    assert.equal(await p.getAttribute('.homeGlass img','src'),'assets/hero-1-water-town.webp');
    for(const card of await p.locator('.cityStory').all()){
      await card.locator('img').evaluate(el=>el.decode());
      await card.click();assert.equal(await p.locator('dialog[open]').count(),0);
    }
    await section('app');await click('.featureList button:nth-child(4)');assert.match(await p.innerText('#appCurrent'),/WALLET/);
    await click('.screens [data-layer="0"]');await eq('#panelTitle','我的钱包');
    await press('ArrowRight');await eq('#panelTitle','居民商城');
    await click('.phoneSteps button:nth-child(2)');await eq('#panelTitle','商品分类');await dismiss();
    console.log('OK  squad sharing, avatar, cancellation, residents, city, companion');
    await section('media');
    for(let i=0;i<6;i++){
      await eq('#archiveIndex','0'+(i+1));
      await click('.film[data-slot="0"] .filmStill');
      assert.equal(await p.locator('dialog[open]').count(),0);
      await eq('#archiveIndex','0'+(i+1));
      await click('.filmControls button:nth-child(2)');
    }
    await eq('#archiveIndex','01');await settled();
    console.log('OK  all 4 city plates and 6 archive covers remain non-interactive');
    assert.equal(await p.locator('.archiveEnd button').count(),0);
    await click('#audio');await p.waitForFunction(()=>!document.querySelector('#theme').paused);
    await section('launch');await see('.launchFilm :is(video,canvas).ready');await noPlayback();
    await click('#oneTake');await p.waitForFunction(()=>ride?.track===liftTrack);await p.waitForTimeout(530);
    await p.mouse.wheel(0,201);await settled();
    const start=await p.evaluate(()=>scrollY);await settled();assert.ok(Math.abs(await p.evaluate(()=>scrollY)-start)<2);
    await p.keyboard.press('End');await p.waitForTimeout(960);
    assert.ok((await p.evaluate(()=>liftTrack.screen?.mode==='canvas'?liftTrack.screen.shown/24:liftTrack.el.currentTime))>29.5);
    await shown('#returnToPad');
    console.log('OK  cover gallery, tour interruption & orbit');
    await click('#directory');await click('#motion');await see('html.quiet');await click('.menuContent a[href="#app"]');await idle();
    assert.ok(await p.evaluate(()=>Math.abs(document.querySelector('#app').getBoundingClientRect().top)<6));
    await p.reload();await see('html.quiet');await click('#directory');await click('.menuContent a[href="#expedition"]');await idle();
    await click('.route button:nth-child(4)');await settled();await eq('#missionTitle','镇闸机');
    await eq('.noteCount','5 / 5');await noPlayback();
    await click('#directory');await click('#motion');await dismiss();
    await see('.fieldFrame :is(video,canvas).ready');
    console.log('OK  reduced motion, reload, journal persistence, scene fallback & return');
    assert.deepEqual(errors,[]);
    console.log('PASS',origin,requests.size,'unique requests');
    if(process.env.IX_LOG_FILES==='yes')console.log(JSON.stringify([...requests].map(r=>r.split('/').pop()).sort()));
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
