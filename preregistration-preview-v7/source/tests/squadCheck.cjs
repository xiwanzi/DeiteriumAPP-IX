// All outfit compositing and download operations are local to this page.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.env.IX_BASE||'http://127.0.0.1:4320/';
const mobile=process.env.IX_TOUCH==='yes';
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  try{
    const failures=[],layers=new Set(),requests=[];
    const p=await browser.newPage({viewport:mobile?{width:375,height:812}:{width:1440,height:820},hasTouch:mobile,
      isMobile:mobile,deviceScaleFactor:mobile?2:1,acceptDownloads:true});
    p.setDefaultTimeout(12000);
    p.on('pageerror',e=>failures.push(e.message));
    p.on('response',r=>{if(r.status()>=400)failures.push(r.status()+' '+r.url())});
    p.on('request',r=>{
      const u=r.url();
      if(/\/assets\/seat-/.test(u))layers.add(u.split('/').pop());
      if(u.startsWith('http')&&new URL(u).origin!==new URL(base).origin)requests.push(u);
    });
    const hit=async selector=>mobile?p.locator(selector).tap():p.locator(selector).click();
    const ready=()=>p.waitForSelector('#saveGroup[href^="blob:"]:not([aria-disabled])');
    const result=()=>p.evaluate(async()=>{
      const cv=document.querySelector('.photoPrint canvas');
      const response=await fetch(document.querySelector('#saveGroup').href);
      const bytes=await response.arrayBuffer();
      const sig=await crypto.subtle.digest('SHA-256',bytes);
      return {w:cv.width,h:cv.height,hash:[...new Uint8Array(sig)].join(''),size:bytes.byteLength,
        label:cv.getAttribute('aria-label'),out:document.querySelector('dialog').scrollWidth-document.querySelector('dialog').clientWidth};
    });
    const roster=await require('./visual-session.cjs')(p,'photo');
    await p.goto(base.split('#')[0]+'#squad');
    await p.waitForFunction(()=>document.fonts.status==='loaded'&&document.readyState==='complete');
    assert.ok(await p.locator('#groupPhoto').isHidden());
    assert.equal(layers.size,0);
    roster.members.push({seat:4,avatar:4,gameId:'星河_IX',self:true});
    await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await p.waitForSelector('#groupPhoto:visible');
    await p.waitForFunction(()=>document.querySelector('.teamLoot img').src.startsWith('blob:'));
    const initial=await p.evaluate(()=>JSON.stringify(state.members));
    await hit('#groupPhoto');await ready();
    const a=await result();
    assert.ok(a.w===2880&&a.h===1944&&a.size>1500000&&a.out<2);
    assert.ok(a.label.includes('星河_IX'));
    const download=p.waitForEvent('download');
    await hit('#saveGroup');
    const file=await download;
    assert.equal(file.suggestedFilename(),'Deuterium-IX-Squad.png');
    const png=fs.readFileSync(await file.path());
    assert.ok(png.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')));
    assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[2880,1944]);
    await hit('#useNames');await ready();
    const b=await result();
    assert.ok(!b.label.includes('星河_IX')&&b.hash!==a.hash);
    await hit('#turnOrder');await ready();
    const c=await result();
    assert.ok(c.hash!==a.hash&&c.hash!==b.hash);
    for(let i=0;i<3;i++){await hit('#turnOrder');await ready()}
    assert.equal((await result()).hash,b.hash);
    await hit('#useNames');await ready();
    assert.equal((await result()).hash,a.hash);
    assert.equal(await p.evaluate(()=>JSON.stringify(state.members)),initial,'Non-mutating pose changes');
    await hit('#photoCredit');
    await p.waitForSelector('dialog.castCredits');
    await hit('dialog .exit');
    await p.waitForFunction(()=>!panel.open);
    await p.evaluate(()=>{
      state.members.forEach((m,i)=>{m.avatar=5+i;m.name='星'.repeat(15)+i});
      refresh();
    });
    await hit('#groupPhoto');await ready();
    for(let i=0;i<3;i++){await hit('#turnOrder');await ready()}
    const d=await result();
    assert.ok(d.hash!==a.hash&&d.out<2);
    await hit('dialog .exit');
    await hit('#invite');await hit('#ixExit');
    await p.waitForFunction(()=>photoButton.hidden&&souvenirBand.src.endsWith('/reunion.webp'));
    assert.deepEqual(failures,[]);
    assert.deepEqual(requests,[]);
    if(!base.startsWith('file:'))assert.equal(layers.size,33,'One camera plate and 32 poses');
    console.log('PASS',mobile?'touch':'desktop','all 32 YSM poses, names, reversible lineup, PNG save, roster unchanged, no off-site requests');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
