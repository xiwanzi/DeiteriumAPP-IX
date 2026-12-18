// Optional local check for the frame picker. Run against the matching build.
// It samples decoded video in display order, including the very first and
// last frames. Near-identical adjacent frames are reported separately.
const {chromium,firefox,webkit}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const server=new URL(process.env.IX_BASE||'http://127.0.0.1:4320/');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(server.hostname)&&server.protocol==='http:','Local HTTP server required');
const profile=require('./video-size.cjs');
const media=process.env.IX_FOOTAGE||profile.media;
const types={chrome:chromium,edge:chromium,firefox,webkit};
const name=process.argv.slice(2).find(x=>x in types)||'chrome';
const small=process.argv.includes('--phone');
const selected=process.argv.find(x=>x.startsWith('--film='))?.split('=')[1];
const stride=192*108*3;
function pixels(file){
  const result=spawnSync(process.env.FFMPEG||'ffmpeg',
    ['-nostdin','-v','error','-threads','3','-filter_threads','2','-i',file,'-an',
     '-vf',(file.endsWith('.mp4')?'scale=in_color_matrix=bt709:out_range=pc,format=rgb24,':'')+'scale=192:108:flags=neighbor','-pix_fmt','rgb24','-fps_mode','passthrough','-threads','2','-f','rawvideo','pipe:1'],
    {windowsHide:true,maxBuffer:128*1024*1024});
  if(result.error)throw result.error;
  assert.equal(result.status,0,result.stderr?.toString());
  assert.equal(result.stdout.length%stride,0,'Truncated reference');
  return result.stdout;
}
function compare(ref,f,png){
  assert.equal(png.length,stride);
  const count=ref.length/stride;
  const score=n=>{
    let d=0;
    for(let i=0,j=n*stride;i<stride;i++,j++)d+=Math.abs(png[i]-ref[j]);
    return d/stride;
  };
  const error=score(f);
  let nearest=f,best=error;
  for(let n=Math.max(f-3,0);n<=Math.min(count-1,f+3);n++){
    if(n===f)continue;
    const val=score(n);
    if(val<best){best=val;nearest=n}
  }
  // Minor color and scaler differences can shift the score slightly, e.g.
  // over a black leader. Fail a clear one-frame timing error at any point.
  return {error:+error.toFixed(3),nearest,margin:+(error-best).toFixed(3)};
}
async function run(page,index,src){
  assert.match(src,/^[a-z0-9-]+$/);
  const filename=path.join(media,src+'.mp4');
  const out=await page.request.head(new URL('assets/'+src+'.mp4',server).href);
  assert.ok(out.ok());
  assert.equal(+out.headers()['content-length'],fs.statSync(filename).size,'Check local media directory for '+src);
  const ref=pixels(filename);
  const count=ref.length/stride;
  assert.ok(count>4);
  await page.evaluate(n=>film(n),index);
  const box=page.locator('#inside');
  await box.locator('.snapshot').click();
  const slider=box.locator('.frameControl input');
  await slider.waitFor({state:'visible'});
  assert.equal(Number(await slider.getAttribute('max')),count-1,'duration in frames for '+src);
  const results=[];
  for(const target of [count-2,0,1,Math.floor(count*.17),Math.floor(count*.51),count-1,Math.floor(count*.84)]){
    await slider.evaluate((n,value)=>{
      n.value=String(value);n.dispatchEvent(new Event('input',{bubbles:true}));
    },target);
    const [dl]=await Promise.all([page.waitForEvent('download'),box.locator('.freezeFrame .take').click()]);
    assert.equal(dl.suggestedFilename(),'IX-'+src+'-'+String(target+1).padStart(3,'0')+'.png');
    const tmp=await dl.path();
    const frame=fs.readFileSync(tmp);
    assert.equal(frame.readUInt32BE(16),profile.size(src).width,src+' width');
    assert.equal(frame.readUInt32BE(20),profile.size(src).height,src+' height');
    const diff=compare(ref,target,pixels(tmp));
    await dl.delete();
    const result={src,target,...diff};
    if(diff.nearest!==target||diff.error>4)console.log('Compare',JSON.stringify(result));
    assert.ok(diff.margin<.18&&diff.error<6,'Frame error '+JSON.stringify(result));
    results.push(result);
  }
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('#panel').open);
  assert.equal(await page.locator('body>video').count(),0,'Outstanding save decoder');
  console.log('OK',src,results.length+' × '+profile.size(src).width+'x'+profile.size(src).height,results.filter(r=>r.target===r.nearest).length+' nearest matches',
    'mean RGB error',(results.reduce((a,d)=>a+d.error,0)/results.length).toFixed(3));
}
(async()=>{
  const browser=await types[name].launch({headless:true,...(name==='chrome'||name==='edge'?{channel:name==='edge'?'msedge':'chrome'}:{})});
  try{
    const p=await browser.newPage({viewport:small?{width:390,height:844}:{width:1440,height:840},
      isMobile:small&&name!=='firefox',hasTouch:small,deviceScaleFactor:small?2:1});
    p.setDefaultTimeout(12000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.addInitScript(()=>{
      const proto=HTMLMediaElement.prototype,vol=Object.getOwnPropertyDescriptor(proto,'volume'),play=proto.play;
      Object.defineProperty(proto,'volume',{...vol,set(){vol.set.call(this,0)}});
      proto.play=function(){this.muted=true;return play.apply(this,arguments)};
    });
    console.log(name,browser.version(),small?'phone':'desktop');
    await p.goto(server.href);
    const sources=await p.evaluate(()=>films.map(f=>f[0]));
    assert.ok(!selected||sources.includes(selected),'Unknown film');
    for(const [i,src] of sources.entries())if(!selected||selected===src)await run(p,i,src);
    assert.deepEqual(errors,[]);
    console.log('PASS movie still export');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
