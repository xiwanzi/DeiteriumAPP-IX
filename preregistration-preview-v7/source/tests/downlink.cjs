'use strict';
// Measure only the response bodies of the campaign's OSS tree. Each run
// uses a new browser context and a local counting proxy, never a real bucket.
const http=require('node:http');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {chromium}=require('playwright');
const base=new URL(process.env.IX_BASE||'http://127.0.0.1:4320/reserve/');
assert.equal(base.hostname,'127.0.0.1');
assert.equal(base.protocol,'http:');
assert.ok(base.pathname.endsWith('/'));
const prefix=base.pathname+'assets/';
async function measure(browser,mobile,mode){
  const assets=[],errors=[];
  const meter=http.createServer((req,res)=>{
    if(req.method!=='GET'||!req.url.startsWith('/')||req.url.startsWith('//')){
      res.writeHead(405);return res.end();
    }
    const name=req.url.split('?')[0];
    const headers={};
    for(const key of ['range','if-range','if-modified-since','if-none-match','accept'])if(req.headers[key])headers[key]=req.headers[key];
    const forward=http.get({hostname:base.hostname,port:base.port,path:req.url,headers},r=>{
      res.writeHead(r.statusCode,r.headers);
      if(name.startsWith(prefix)){
        const row={name:name.slice(prefix.length),status:r.statusCode,size:0};
        assets.push(row);
        r.on('data',bytes=>{row.size+=bytes.length});
        res.on('close',()=>{row.partial=!res.writableFinished});
      }
      r.on('error',()=>res.destroy());r.pipe(res);
    });
    res.on('close',()=>forward.destroy());
    forward.on('error',e=>{if(!res.destroyed){errors.push(e.message);res.destroy()}});
  });
  meter.listen(0,'127.0.0.1');await once(meter,'listening');
  const page=await browser.newPage(mobile?{viewport:{width:393,height:851},hasTouch:true,isMobile:true,deviceScaleFactor:2}:{viewport:{width:1440,height:820}});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{
    const u=new URL(r.url());
    if(r.status()>=400&&!(r.status()===401&&u.pathname==='/api/v1/web/session'))errors.push(r.status()+' '+u.pathname);
  });
  const record=tag=>{
    const total=match=>assets.reduce((sum,a)=>sum+(match.test(a.name)?a.size:0),0);
    console.log(JSON.stringify({device:mobile?'mobile':'desktop',mode,tag,bytes:total(/./),video:total(/\.mp4$/),audio:total(/\.mp3$/),
      requests:assets.length,ranges:assets.filter(a=>a.status===206).length,partial:assets.filter(a=>a.partial).length,errors}));
  };
  try{
    const url='http://127.0.0.1:'+meter.address().port+base.pathname;
    await page.goto(url+(mode==='invite'?'#invite='+'x'.repeat(43):''));
    await page.waitForFunction(()=>document.readyState==='complete'&&!!positions.runway&&!!state.campaign);
    if(mode==='invite'){
      await page.waitForFunction(()=>location.hash==='#squad'&&document.querySelector('#squadTitle').textContent==='小队邀请');
      await page.waitForTimeout(8000);record('invite');
    }else{
      await page.waitForTimeout(8000);record('home');
      const run=await page.evaluate(()=>positions.lift+positions.runway);
      if(mode==='scroll'){
        for(let i=0;i<=120;i++){
          await page.evaluate(y=>scrollTo(0,y),run*i/120);
          await page.waitForTimeout(180);
        }
        await page.waitForTimeout(2400);record('scroll');
      }else{
        await page.click('#audio');
        await page.click('#oneTake');
        await page.waitForFunction(()=>!!tour);
        await page.waitForFunction(()=>!tour&&!ride&&Math.abs(scrollY-positions.lift-positions.runway)<5,null,{timeout:195000});
        await page.waitForTimeout(1300);record('full');
      }
    }
    assert.deepEqual(errors,[]);
  }finally{
    await page.close();meter.close();meter.closeAllConnections();
  }
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  try{
    for(const mode of ['invite','scroll','full']){
      await Promise.all([false,true].map(mobile=>measure(browser,mobile,mode)));
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
