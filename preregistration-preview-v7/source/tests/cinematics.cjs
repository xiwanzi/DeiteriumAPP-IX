// Verify the optional collector, reflected outfit, and all chapter boundaries.
const {chromium}=require('playwright'),path=require('path'),fs=require('fs');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process'),{once}=require('node:events');
const root=path.resolve(__dirname,'../..');
const output=process.env.IX_FRAMES;
const fast=process.env.IX_SCENES||'folio,water,orbit,modes';
async function test(browser,base,width,height){
  const mobile=width<760;
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,isMobile:mobile,hasTouch:mobile});
  const errors=[],files=[];
  page.on('pageerror',err=>{console.log('pageerror',String(err));errors.push(String(err))});
  page.on('request',req=>files.push(req.url().split('/').at(-1)));
  page.on('console',m=>{if(['error','warning'].includes(m.type())&&!/ReadPixels|AudioContext|sandbox/.test(m.text()))console.log(m.text().slice(0,500))});
  await page.goto(base+'?inspect');
  await page.waitForFunction(()=>typeof cuts!='undefined'&&cuts.h);
  const goto=async (name,n=0,delay=120)=>{
    await page.evaluate(({name,n})=>{
      stopTravel();
      const position={
        folio:mix(Math.max(cuts.endMeter,positions.ink-cuts.h),positions.ink,n),
        water:mix(cuts.liftFromStage,cuts.river,n),
        modes:positions.league,stage:positions.models,
        orbit:positions.lift+positions.runway*n,
        reward:cuts.endMeter,
        members:document.querySelector('#squad').offsetTop,
        lake:mix(cuts.river,cuts.landing,n),
        handoff:mix(positions.lastMode,positions.models,n)
      }[name];
      scrollTo(0,position);
    },{name,n});
    await page.waitForTimeout(delay);
  };
  async function frame(name,i){
    if(output)await page.screenshot({path:path.join(output,width+'-'+name+i+'.jpg'),type:'jpeg',quality:94});
  }
  if(fast.includes('folio')){
    await goto('reward',0,420);
    const n=[0,.1,.19,.28,.38,.47,.52,.6,.7,.8,.9,1];
    for(let j=0;j<n.length;j++){
      await goto('folio',n[j],j?96:810);await frame('folio',j);
    }
    await goto('members',0,610);await frame('squad',0);
    console.log('Collector',width,await page.evaluate(()=>[positions.printHeight,positions.paper]),files.filter(n=>/printstream|pearlescent/.test(n)));
    if(!process.env.IX_PROOF){
      assert.ok(await page.evaluate(()=>Math.abs(positions.printHeight-positions.paper)<2));
      assert.ok(!files.includes('pearlescent.mp4'));
      assert.ok(!files.includes('printstream.mp4'));
      await goto('folio',1,360);
      await page.locator('.angles button').last().click();
      await page.waitForFunction(()=>detailVideo.readyState>=2&&detailVideo.currentTime>3.2);
      await frame('detail',0);
      await goto('members',0,160);
      await goto('folio',1,130);
      assert.equal(await page.evaluate(()=>!!manual),false);
    }
  }
  if(fast.includes('water')){
    await goto('stage',0);
    await page.waitForFunction(()=>rigState.loaded||stand.classList.contains('flat'));
    await page.waitForFunction(()=>waterPass||waterBroken);
    await goto('water',0,540);
    console.log('Water',width,await page.evaluate(()=>[!!waterPass,rigState.loaded,cuts.shore]));
    const n=[0,.12,.22,.29,.36,.42,.48,.55,.61,.675,.735,.78,.831,.9,.973,1];
    for(let j=0;j<n.length;j++){
      await goto('water',n[j],j?115:270);
      await frame('water',j);
    }
    await goto('lake',.16);
    await goto('water',.444,180);
    await frame('back',0);
    await goto('stage',0,210);
    assert.equal(await page.evaluate(()=>castPage.inert||castPage.classList.contains('wading')||!!stand.style.transform),false);
    if(!process.env.IX_PROOF){
      await page.evaluate(()=>wear(7,true));
      await page.waitForFunction(()=>rigState.loaded==='21');
      await goto('water',.385,340);await frame('back',1);
      await goto('stage',0,245);
      assert.equal(await page.locator('#residents [data-view],.castingPhotos').count(),0);
      await goto('water',.42,230);await frame('back',2);
      await goto('lake',.06,140);await goto('stage',0,550);
      assert.ok(await page.locator('.castingBody .studioStand').isVisible());
    }
  }
  if(fast.includes('orbit')){
    for(const [j,n] of [0,.35,.475,.535,.595,.667,.77,.85,1].entries()){
      await goto('orbit',n,400);
      await frame('orbit',j);
    }
    await page.waitForFunction(()=>liftTrack.pending>=718);
    console.log('Launch',width,await page.evaluate(()=>[liftTrack.pending,liftTrack.failed||false,deck.style.getPropertyValue('--shipX')]));
  }
  if(fast.includes('modes')){
    await goto('modes',0,500);
    for(let j=0;j<3;j++){
      await page.locator('#modes button').nth(j).click();
      await page.waitForFunction(k=>activeMode===k&&battleVideos[k].readyState>=2,j);
      await page.waitForTimeout(720);await frame('fast',j);
      await page.waitForTimeout(874);await frame('wide',j);
      await goto('handoff',.43,180);await frame('wipe',j);
      await goto('modes',0,230);
    }
  }
  if(width<760)assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.deepEqual(errors,[]);
  await page.close();
}
(async()=>{
  const local=!process.env.IX_BASE;
  const server=local?spawn(process.execPath,['serve.mjs','0'],{cwd:root,windowsHide:true,stdio:['ignore','pipe','inherit']}):null;
  let browser;
  try{
    const url=process.env.IX_BASE||(await once(server.stdout,'data'))[0].toString().trim();
    browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
    if(output)fs.mkdirSync(output,{recursive:true});
    for(const res of (process.env.IX_SIZES||'1440x825 390x844').split(' '))await test(browser,url,...res.split('x').map(Number));
    console.log('PASS cinematic boundaries');
  }finally{await browser?.close();server?.kill()}
})().catch(err=>{console.error(err);process.exitCode=1});
