// Exercise the dedicated vertical film and the 1440-exposure seek table.
// Include the upper quarter of the sample table, which the older player rejected.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const origin=process.env.IX_BASE||'http://127.0.0.1:4320/';
const output=process.env.IX_FRAMES;
const targets=[35,242,348,466,524,585,648,665,719,658,460,237,35];
async function orbit(browser,width,height){
  const phone=width<760;
  const p=await browser.newPage({viewport:{width,height},isMobile:phone,hasTouch:phone});
  const errors=[],reads=[];
  await require('./visual-session.cjs')(p);
  p.setDefaultTimeout(9000);
  p.on('response',res=>{
    if(res.status()>=400)errors.push(res.status()+' '+res.url());
    if(/\/liftoff(-tall)?\.mp4$/.test(res.url()))reads.push([res.url().split('/').pop(),res.request().resourceType(),res.status()]);
  });
  p.on('pageerror',e=>errors.push(e.message));
  await p.goto(origin+'#launch');
  await p.waitForFunction(()=>document.readyState==='complete'&&!!positions.runway&&Math.abs(positions.lift-scrollY)<3);
  const {queue,tall,source}=await p.evaluate(()=>({queue:canQueue,tall:cuts.portraitFlight,source:liftTrack.source}));
  assert.equal(tall,width/height<=.818);
  assert.equal(source,'assets/'+(tall?'liftoff-tall':'liftoff')+'.mp4');
  for(const frame of targets){
    await p.evaluate(n=>scrollTo(0,positions.lift+positions.runway*(.074+.926*inverseSmooth((n-35)/684))),frame);
    await p.waitForFunction(n=>{
      const t=liftTrack;
      if(Math.abs(t.pending-n)>.6||t.failed||t.running||held)return false;
      return t.screen?.mode==='canvas'?t.screen.shown===t.pending:!t.el.seeking&&t.el.readyState>=2&&Math.abs(t.el.currentTime*24-t.pending)<.46;
    },frame);
    const state=await p.evaluate(()=>{
      const track=liftTrack;
      const surface=track.screen?.layer||track.el;
      const {width:w,height:h}=surface.getBoundingClientRect();
      const {left,top,bottom,right}=endCopy.getBoundingClientRect();
      const box=$('.cta',endCopy).getBoundingClientRect();
      return {w,h,covered:w>=cuts.w-1&&h>=cuts.h-1,opacity:+endCopy.style.opacity,
        inside:left>=-1&&top>=positions.bar-1&&bottom<innerHeight-1&&right<=innerWidth+1,
        hit:$('.cta',endCopy).contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)),
        valid:surface.classList.contains('ready'),cache:track.screen?.cache.size||0};
    });
    assert.ok(state.covered&&state.valid&&state.cache<=10,source+' '+frame+' '+JSON.stringify(state));
    if(frame===719||frame===35){
      const expected=frame===35?'“北极星三号，地面呼叫。”':'“地面，三号。我们回来了。”';
      assert.equal(await p.innerText('#flightCall'),expected);
      assert.ok(await p.locator('.endCopy .eyebrow').isVisible(),'Launch time stays visible');
    }
    if(frame===719||frame===35)assert.ok(state.hit&&state.inside&&state.opacity>.99,'CTA '+frame+' '+JSON.stringify(state));
    if(frame>110&&frame<657)assert.ok(state.opacity<.02,'Clear frame '+frame+' '+JSON.stringify(state));
    if(output)await p.screenshot({path:path.join(output,width+'x'+height+'-'+frame+'.jpg'),type:'jpeg',quality:94});
  }
  const verdict=await p.evaluate(()=>[liftTrack.screen?.mode||'native',liftTrack.el.hasAttribute('src')]);
  if(queue){
    assert.deepEqual(verdict,['canvas',false],JSON.stringify(reads.slice(-3)));
    assert.ok(reads.length>2&&reads.every(([f,kind,status])=>f===source.slice(7)&&kind==='fetch'&&status===206));
  }
  assert.deepEqual(errors,[]);
  console.log('PASS',width,height,source,verdict[0],reads.length,'partial requests');
  await p.close();
}
(async()=>{
  if(output)fs.mkdirSync(output,{recursive:true});
  const b=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  try{
    for(const size of (process.env.IX_SIZES||'1902x914 390x844 768x1024').split(' '))await orbit(b,...size.split('x').map(Number));
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
