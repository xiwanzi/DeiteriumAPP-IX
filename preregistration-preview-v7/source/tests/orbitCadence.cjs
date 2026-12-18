// Observe continuous playback with the soundtrack enabled. Unlike journey.cjs
// this route never intentionally pauses, drags or resumes while in flight.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const base=process.env.IX_BASE||'http://127.0.0.1:4320/';
const channel=process.argv.includes('--edge')?'msedge':'chrome';
async function measure(browser,width,height){
  const mobile=width<680,errors=[];
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,isMobile:mobile,hasTouch:mobile});
  page.setDefaultTimeout(9600);
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'#launch');
  await page.waitForFunction(()=>typeof liftTrack!=='undefined'&&document.readyState==='complete'&&
    positions.runway&&Math.abs(positions.lift-scrollY)<3&&
    (liftTrack.el.readyState>=2||liftTrack.screen?.mode==='canvas'));
  const hit=s=>mobile?page.locator(s).tap():page.locator(s).click();
  await hit('#audio');
  await page.waitForFunction(()=>soundOn&&!audio.paused);
  await page.waitForTimeout(520);
  await page.evaluate(()=>{
    const v=liftTrack.el,stats=window.flightLog={times:[],events:[],dropped:v.getVideoPlaybackQuality().droppedVideoFrames,drift:0};
    for(const key of ['playing','pause','seeking','waiting','ended'])v.addEventListener(key,()=>{
      stats.events.push([key,+v.currentTime.toFixed(3)]);
    });
    v.requestVideoFrameCallback(function observe(now,{mediaTime}){
      if(!v.paused&&ride?.track===liftTrack){
        stats.times.push([now,mediaTime,scrollY]);
        if(!audio.paused&&mediaTime>4&&mediaTime<29.5){
          stats.drift=Math.max(stats.drift,Math.abs(audio.currentTime-82.35-v.currentTime));
        }
      }
      v.requestVideoFrameCallback(observe);
    });
  });
  await hit('#oneTake');
  await page.waitForFunction(()=>ride?.track===liftTrack&&!liftTrack.el.paused);
  await page.waitForFunction(()=>!ride&&!scrollAnim&&liftTrack.el.paused&&liftTrack.el.currentTime>29.9,null,{timeout:39000});
  const report=await page.evaluate(()=>{
    const {times:r,events,dropped,drift}=flightLog,v=liftTrack.el;
    if(r.length<3)throw Error('Missing frame callbacks');
    const gaps=r.slice(1).map(([t],i)=>t-r[i][0]);
    const ordered=gaps.slice().sort((x,y)=>x-y);
    const max=ordered.at(-1),at=gaps.indexOf(max)+1;
    return {file:v.currentSrc.split('/').pop(),samples:r.length,first:+r[0][1].toFixed(3),last:+r.at(-1)[1].toFixed(3),
      fps:+(1000*(r.length-1)/(r.at(-1)[0]-r[0][0])).toFixed(2),
      p95:+ordered[Math.floor(.95*(ordered.length-1))].toFixed(1),worst:+max.toFixed(1),worstAt:+r[at][1].toFixed(3),
      reverse:r.slice(1).filter(([,t,y],i)=>t<r[i][1]||y<r[i][2]-3).length,
      drops:v.getVideoPlaybackQuality().droppedVideoFrames-dropped,drift:+drift.toFixed(4),events};
  });
  console.log(JSON.stringify({channel,version:browser.version(),width,height,...report}));
  assert.equal(report.file,mobile?'liftoff-tall.mp4':'liftoff.mp4');
  assert.ok(report.samples>900&&report.last>29.75);
  assert.equal(report.reverse,0);
  assert.deepEqual(errors,[]);
  await page.close();
}
(async()=>{
  const browser=await chromium.launch({channel,headless:true,args:['--mute-audio']});
  try{
    for(const size of (process.env.IX_SIZES||'1902x914 390x844').split(' ')){
      await measure(browser,...size.split('x').map(Number));
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
