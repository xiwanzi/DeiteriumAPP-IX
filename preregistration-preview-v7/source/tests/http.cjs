const assert=require('node:assert/strict');
const base=process.env.IX_BASE||'http://127.0.0.1:4320/';
(async()=>{
  const get=(route,options)=>fetch(new URL(route,base),options);
  const first=await get('/');
  assert.equal(first.status,200);
  assert.match(await first.text(),/雾港七号闸/);
  for(const still of ['east-memory.jpg','hero-1-water-town.webp','hero-4-rainy-lane.webp']){
    const image=await get('/assets/'+still,{method:'HEAD'});
    assert.equal(image.status,200);
    assert.equal(image.headers.get('content-type'),still.endsWith('.jpg')?'image/jpeg':'image/webp');
  }
  assert.equal((await get('/assets/east-keeper.jpg')).status,404);
  assert.equal((await get('/assets/plaza-sunset.webp')).status,404);
  assert.equal((await get('/assets/edition-13.webp',{method:'HEAD'})).status,200);
  for(const file of ['prologue.mp4','chase.mp4'])assert.equal((await get('/assets/'+file,{method:'HEAD'})).status,404);
  const etag=first.headers.get('etag');
  assert.ok(etag);
  assert.equal((await get('/',{headers:{'If-None-Match':etag}})).status,304);
  assert.equal((await get('/source/build.cjs')).status,404);
  assert.equal((await get('/studio/production.json')).status,404);
  assert.equal((await get('/assets/battlefield.webp')).status,404);
  assert.equal((await get('/',{method:'POST'})).status,405);
  for(const slug of ['sluice','liftoff','liftoff-tall','canal','canal-tall','contest','dominion','hotspot','contest-tall','dominion-tall','hotspot-tall']){
    const media='/assets/'+slug+'.mp4', head=await get(media,{method:'HEAD'});
    assert.equal(head.headers.get('content-type'),'video/mp4');
    const size=Number(head.headers.get('content-length'));
    for(const [header,position] of [['0-31',0],['-32',size-32],[(size-32)+'-',size-32],['812-843',812]]){
      const range=await get(media,{headers:{Range:'bytes='+header}});
      assert.equal(range.status,206);
      assert.equal(range.headers.get('content-range'),'bytes '+position+'-'+(position+31)+'/'+size);
      assert.equal((await range.arrayBuffer()).byteLength,32);
    }
    assert.equal((await get(media,{headers:{Range:'bytes='+size+'-'}})).status,416);
  }
  console.log('PASS loopback files, headers, cache, byte ranges and source exclusion');
})().catch(err=>{console.error(err);process.exitCode=1});
