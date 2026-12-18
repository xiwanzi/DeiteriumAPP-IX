// Real media clocks with the browser process muted. Nothing is sent to speakers.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const base=process.env.IX_BASE||'http://127.0.0.1:4320/';
async function scene(b,mobile){
  const p=await b.newPage(mobile?{viewport:{width:390,height:844},hasTouch:true,isMobile:true}:{viewport:{width:1500,height:860}});
  p.setDefaultTimeout(8500);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  const tap=(s,i=0)=>mobile?p.locator(s).nth(i).tap():p.locator(s).nth(i).click();
  await p.goto(base+'#frontline');
  await p.waitForFunction(()=>inFront&&!inFront.paused&&inFront.currentTime>.18);
  assert.equal(await p.evaluate(()=>arenaBeds.size),0);
  const quiet=()=>p.waitForFunction(()=>[...arenaBeds.values()].every(sound=>sound.paused));
  const playing=i=>p.waitForFunction(i=>{
    const a=arenaBeds.get(battleVideos[i]);
    return inFront===battleVideos[i]&&!!a&&!a.paused&&a.readyState>=3&&Math.abs(a.currentTime-inFront.currentTime)<.12&&
      [...arenaBeds.values()].filter(x=>!x.paused).length===1;
  },i);
  await tap('#audio');
  await playing(0);
  // Reverse to the gate. Pre-decode may continue but playback and ambience
  // must both stop until the incoming set is actually exposed.
  await p.evaluate(()=>scrollTo(0,positions.dock+positions.harbor*.951));
  await p.waitForFunction(()=>!inFront&&battleVideos[0].paused&&front.style.visibility==='hidden');
  await quiet();
  await p.evaluate(()=>scrollTo(0,positions.dock+positions.harbor*.956));
  await p.waitForFunction(()=>front.style.visibility==='visible'&&Number(front.style.opacity)>0);
  assert.ok(await p.evaluate(()=>!inFront&&battleVideos[0].paused));
  await quiet();
  await p.evaluate(()=>scrollTo(0,positions.dock+positions.harbor*.963));
  await playing(0);
  await p.evaluate(()=>scrollTo(0,positions.league));
  await p.waitForFunction(()=>!front.inert);
  for(const k of [1,2,0,2,1]){
    await tap('#modes button',k);
    await playing(k);
    assert.ok(await p.evaluate(k=>Number.isFinite(arenaBeds.get(inFront).duration)&&
      Math.abs(arenaBeds.get(inFront).duration-leadActors[k].film.length/leadActors[k].fps)<.07,k));
  }
  // Simulate both sides of the playback loop.
  await p.evaluate(()=>{inFront.currentTime=inFront.duration-.24});
  await p.waitForFunction(()=>inFront.currentTime>.08&&inFront.currentTime<1.5);
  await playing(1);
  assert.equal(await p.locator('#real').count(),0);
  await tap('#directory');
  await quiet();
  await p.keyboard.press('Escape');
  await playing(1);
  await tap('#audio');
  await quiet();
  await tap('#audio');
  await playing(1);
  await p.evaluate(()=>scrollTo(0,positions.models));
  await quiet();
  assert.deepEqual(errors,[]);
  console.log('PASS three arenas, moving clock, loop, menu, mute and departure',mobile?'touch':'desktop');
  await p.close();
}
(async()=>{
  const b=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  try{for(const m of [false,true])await scene(b,m)}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
