// Validate the clip container and the exact seek ranges used by the web app.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const web=process.argv.includes('--web');
const site=web?path.join(root,'dist'):root,assets=path.join(site,'assets');
const delivery=require('../web-video.cjs');
const tracks=require(path.join(root,'studio','production.json'));
const manifest=require(path.join(root,'source','manifest.json'));
const expected=new Map(tracks.map(t=>[t.name,[t.count*(t.subframes||1),t.width,t.height,Boolean(t.music),(t.fps||24)*(t.subframes||1),t.gop]]));
for(const id of ['contest','dominion','hotspot']){
  const [count]=expected.get(id);
  assert.deepEqual(expected.get(id+'-tall'),[count,1080,1440,false,60,60]);
  assert.ok(manifest.media.includes(id+'-tall.mp4'));
}
expected.set('prologue',[864,1920,1080,true,24,24]);expected.set('ark',[606,1920,1080,true,24,24]);
// Standalone edits remain available in the studio archive, outside the release.
for(const name of ['chase','prologue']){
  assert.ok(!manifest.media.includes(name+'.mp4')&&!delivery[name]);
  if(web)expected.delete(name);
}
assert.deepEqual(Object.keys(delivery).sort(),manifest.media.filter(n=>n.endsWith('.mp4')).map(n=>n.slice(0,-4)).sort());
function readBoxes(data,begin=0,end=data.length){
  let offset=begin;
  const chunks=[];
  while(offset+8<=end){
    let length=data.readUInt32BE(offset),size=8;
    const tag=data.toString('ascii',offset+4,offset+8);
    if(length===1){length=Number(data.readBigUInt64BE(offset+8));size=16}
    if(length===0)length=end-offset;
    if(length<size||length>end-offset)throw Error('Damaged MP4 atom '+tag);
    const from=offset+size,until=offset+length;
    chunks.push({tag,data:data.subarray(from,until),blocks:()=>readBoxes(data,from,until)});
    offset=until;
  }
  return chunks;
}
const pick=(boxes,tag)=>{const match=boxes.find(box=>box.tag===tag);assert.ok(match,'Missing '+tag);return match};
for(const [name,[frames,originalWidth,originalHeight,sound,fps=24,originalGop]] of expected){
  const {width:w,height:h,gop}=web?delivery[name]:{width:originalWidth,height:originalHeight,gop:originalGop};
  assert.equal(w*originalHeight,h*originalWidth,name+' aspect ratio');
  const buf=fs.readFileSync(path.join(assets,name+'.mp4'));
  const chunks=readBoxes(buf),moov=pick(chunks,'moov').blocks();
  assert.ok(chunks.indexOf(pick(chunks,'moov'))<chunks.indexOf(pick(chunks,'mdat')),'Seek table placement '+name);
  const streams=moov.filter(x=>x.tag==='trak').map(x=>pick(x.blocks(),'mdia').blocks());
  const byType=kind=>streams.find(s=>pick(s,'hdlr').data.toString('ascii',8,12)===kind);
  const video=byType('vide'),audio=byType('soun');
  assert.equal(Boolean(audio),sound,'Soundtrack '+name);
  const mdhd=pick(video,'mdhd').data,offset=mdhd[0]?20:12;
  const scale=mdhd.readUInt32BE(offset);
  const length=mdhd[0]?Number(mdhd.readBigUInt64BE(offset+4)):mdhd.readUInt32BE(offset+4);
  const tables=pick(pick(video,'minf').blocks(),'stbl').blocks();
  const avc=pick(tables,'stsd').data;
  assert.equal(avc.toString('ascii',12,16),'avc1',name);
  assert.deepEqual([avc.readUInt16BE(40),avc.readUInt16BE(42)],[w,h],name+' dimensions');
  const actual=pick(tables,'stsz').data.readUInt32BE(8);
  assert.equal(actual,frames,name+' frame count');
  assert.ok(Math.abs(length/scale*fps-frames)<.05,name+' timeline');
  const colr=avc.indexOf('nclx');
  assert.ok(colr>=0,name+' missing color description');
  assert.equal(avc.subarray(colr+4,colr+11).toString('hex'),'00010001000100',name+' SDR BT.709 levels');
  if(fps===48){
    const readReel=require('node:vm').runInNewContext(fs.readFileSync(path.join(root,'source/demux.js'),'utf8')+'\nreadReel');
    const {samples}=readReel(buf.buffer.slice(buf.byteOffset,buf.byteOffset+65536),buf.length);
    assert.equal(samples.length,frames);
    assert.ok(samples.every(({key},i)=>key===i-i%gop),name+' exact IDR spacing');
  }
  if(gop&&gop<=24){
    const points=tables.find(t=>t.tag==='stss')?.data;
    const delta=tables.find(t=>t.tag==='ctts');
    assert.ok(!delta,name+' must have no presentation offset');
    if(gop!==1){
      assert.ok(points,name+' missing sync sample table');
      const count=points.readUInt32BE(4);
      let prev=0;
      for(let i=0;i<count;i++){
        const frame=points.readUInt32BE(8+i*4);
        assert.ok(frame-prev<=gop&&frame>prev,name+' excess keyframe span');
        prev=frame;
      }
      assert.ok(actual-prev<gop,'tail '+name);
    }
  }
  console.log(name,w+'x'+h,actual,'frames',fps+' Hz',sound?'with sound':'');
}
for(const f of manifest.media.filter(x=>x.endsWith('.webp'))){
  const b=fs.readFileSync(path.join(assets,f));
  assert.equal(b.toString('ascii',8,12),'WEBP',f);
  assert.equal(b.readUInt32LE(4)+8,b.length,f);
}
const editions=['reconstruction','sluice','warden','arena-team','chase','canal','orbit','reunion'];
function resolution(f){
  assert.ok(manifest.media.includes(f),f+' missing from the manifest');
  const b=fs.readFileSync(path.join(assets,f));
  switch(b.toString('ascii',12,16)){
    case 'VP8 ':return [b.readUInt16LE(26)&0x3fff,b.readUInt16LE(28)&0x3fff];
    case 'VP8L':{
      const size=b.readUInt32LE(21);
      return [1+(size&0x3fff),1+((size>>>14)&0x3fff)];
    }
    case 'VP8X':return [b.readUIntLE(24,3)+1,b.readUIntLE(27,3)+1];
    default:throw Error('Unsupported WebP format '+f);
  }
}
for(const name of editions){
  const wide=(['canal','reunion'].includes(name)?name:'wall-'+name)+'.webp';
  assert.deepEqual(resolution(wide),[3840,2160],name+' desktop');
  assert.deepEqual(resolution('phone-'+name+'.webp'),[1440,3120],name+' phone');
}
console.log('PASS all eight desktop and eight phone plates');
const posters={"reconstruction":[2304,1296],"pass-home":[2520,1417],"transfer":[1920,1080],"lift-tall":[1008,1792],"pier":[1920,1080],"bobber":[1920,1080],"pump":[1920,1080],"gate":[1920,1080],"sluice":[1920,1080],"warden":[1920,1080],"arena-team":[1920,1080],"arena-dom":[1920,1080],"arena-zone":[1920,1080],"chase":[1920,1080],"ignition":[1920,1080],"launch-pad":[1920,1080],"orbit":[1920,1080],"orbit-tall":[1080,1920],"ignition-tall":[1080,1920],"launch-tall":[1080,1920]};
for(const n of ['arena-team','arena-dom','arena-zone'])posters[n+'-tall']=[1080,1440];
for(const [name,size] of Object.entries(posters)){
  const file=name+'.webp';
  assert.ok(manifest.media.includes(file),file);
  assert.deepEqual(resolution(file),size,file+' frame size');
}
console.log('PASS',Object.keys(posters).length,'matched posters and scene transitions');
const html=fs.readFileSync(path.join(site,'index.html'),'utf8');
for(const match of html.matchAll(/(?:src|href)="assets\/([^"]+)"/g))assert.ok(manifest.media.includes(match[1]),match[1]);
const js=fs.readFileSync(path.join(site,'app.js'),'utf8');
assert.doesNotMatch(html+js,/data-film|观看先导|播放短片|播放七号闸|看完整镜头|前线短片|跟随小队|<video\s+controls|观看视频|function film\(/);
assert.match(html,/<a class="officialLink" href="https:\/\/www\.deuteriumix\.com\/"[^>]*>进入官网/);
assert.doesNotMatch(html+js,/class="dispatch"|id="(?:real|wallpapers)"|实机画面|公测壁纸|function (?:wallpaper|realImage)\(/);
assert.doesNotMatch(html+js,/游戏留影|居民留影|放大当前留影|data-view="album"|castShots|castingPhotos|showCast\(|selectCast\(/);
assert.match(html,/<span class="stageLabel">模型展台<\/span>/);
const theme=fs.readFileSync(path.join(site,'style.css'),'utf8');
const official=fs.readFileSync(path.resolve(__dirname,'../../../official-web/index.html'),'utf8');
const title=official.match(/<div aria-label="DEUTERIUM IX" class="hero-wordmark".*?<\/div>\s*<h1>.*?<\/h1>/)[0];
assert.ok(html.includes(title));
assert.ok(html.includes(official.match(/<script type="module" src="\/account-auth\.js[^"]*"><\/script>/)[0]));
assert.doesNotMatch(theme,/#d9AccountDialog|#d9-auth-title|\.dispatchArt|\.motto\b/);
assert.match(theme,/@keyframes frame-rise/);
assert.match(theme,/@keyframes d9-auth-in/);
const ids=[...html.matchAll(/ id="([^"]+)"/g)].map(x=>x[1]);
assert.equal(ids.length,new Set(ids).size,'Unique element IDs');
for(const match of html.matchAll(/href="#([^"]+)"/g))assert.ok(ids.includes(match[1]),'Missing target #'+match[1]);
console.log('PASS media, sections and SVG references');


// Check the native YSM packets, texture provenance, 20-byte vertex layout,
// and full idle and wave animation sets without evaluating any media code.
const credits=fs.readFileSync(path.join(root,'notices','YSM.md'),'utf8');
const client=path.join(root,'studio','incoming');
const readSource=name=>fs.readFileSync(path.join(root,'source',name),'utf8');
const leads=JSON.parse(readSource('frontline.js').split('const leadActors=')[1].split(';')[0]);
assert.deepEqual(leads.map(e=>e.code),['16','04','11']);
const strideSampler=require('node:vm').runInNewContext(readSource('stride.js')+'\nstrideSampler');
function checkStride(entry){
  const {stride,code,idle,parts}=entry;
  const lead=leads.find(e=>e.code===code);
  if(!lead){assert.equal(stride,undefined);return}
  const src=['contest','dominion','hotspot'][leads.indexOf(lead)];
  const frames=expected.get(src)[0];
  assert.equal(stride.frames,frames);
  assert.equal(lead.film.length,frames);
  assert.equal(lead.fps,expected.get(src)[4]);
  assert.deepEqual(lead.negative,expected.get(src+'-tall').slice(1,3));
  assert.equal(lead.vertical.length,frames);
  const cuts={contest:[106,222],dominion:[112,239],hotspot:[]};
  lead.vertical.forEach(([x,y,m],i)=>{
    assert.ok(Number.isInteger(x)&&Number.isInteger(y)&&m>0);
    if(i&&!cuts[src].includes(i)){
      const [u,v,k]=lead.vertical[i-1];
      assert.ok(Math.hypot(u-x,v-y)<5300&&Math.abs(Math.log(m/k))<.085,'Portrait projection jump '+src+' '+i);
    }
    for(const ar of [.53,.63,.75,.93,.965]){
      const eyeX=.5+(x*.00001-.5)*Math.max(.75/ar,1);
      const eyeY=.5+(y*.00001-.5)*Math.max(ar/.75,1);
      assert.ok(eyeX>.115&&eyeX<.89&&eyeY>.21&&eyeY<.74,'Eyes in phone film '+src+' '+i);
    }
  });
  for(const [x,y,k,u,v,z] of lead.film){
    assert.ok(x>0&&x<100000&&y>0&&y<100000&&k>0&&z>0&&Number.isFinite(u+v));
  }
  const {parent,binding,offsets}=stride;
  assert.equal(offsets.length,parent.length*10);
  assert.equal(parent[0],-1);
  assert.ok(parent.every((k,n)=>n===0||k>=0&&k<n),'Non-hierarchical rig');
  assert.equal(binding.length,parts);
  assert.equal(stride.reach.length,parent.length);
  for (const k of [1,2,3])assert.equal(stride.reach.filter(v=>v===k).length,2);
  assert.ok(binding.every(k=>k>=0&&k<parent.length));
  const bytes=value=>new Uint8Array(Buffer.from(value,'base64'));
  const count=bytes(stride.values).length/2;
  assert.ok(offsets.every(k=>Number.isInteger(k)&&(k<0?~k<count:k+frames+idle<=count)));
  const sample=strideSampler(entry,bytes),motion=new Int16Array(bytes(entry.motion).buffer);
  for(let f=0;f<frames;f++){
    for(const blend of [0,.41,.736])assert.ok(sample(f,31.44,blend).every(Number.isFinite),src+' '+f);
  }
  // The independently sampled neutral performance must converge to the
  // original WebGL pose within the quantization tolerance of the packet.
  for(let f=0;f<idle;f++){
    const row=sample(0,f,1);
    assert.ok(row.every((v,i)=>Math.abs(motion[f*row.length+i]-v)<3),'Pose mismatch '+code+' frame '+f);
  }
}
const outfits=['02','03','04','11','16','20','21','22'];
assert.deepEqual(manifest.media.filter(x=>/^rig-\d\d\.js$/.test(x)).sort(),outfits.map(n=>'rig-'+n+'.js'));
for(const code of outfits){
  const folder=fs.readdirSync(client).find(n=>n.startsWith(code+'_'));
  assert.ok(folder&&credits.includes(folder),'Missing credit '+code);
  const lookup=name=>fs.readFileSync(path.join(client,folder,name));
  const info=JSON.parse(lookup('ysm.json').toString().replace(/^\uFEFF/,'')).metadata;
  assert.equal(info.license?.type,'CC BY-NC-SA 4.0');
  for(const author of info.authors)assert.ok(credits.includes(author.name),author.name);
  const file=fs.readFileSync(path.join(assets,'rig-'+code+'.js'),'utf8');
  assert.ok(file.includes('notices/YSM.md'),'Rig credit '+code);
  const match=file.match(/window\.ixWardrobe\?\.\((\{[^\n]+\})\);\s*$/);
  assert.ok(match,'Corrupted rig '+code);
  const entry=JSON.parse(match[1]);
  assert.equal(entry.code,code);
  assert.ok(entry.quads>0&&entry.parts>0,'Empty mesh '+code);
  const atlas=Buffer.from(entry.atlas,'base64');
  const image=fs.readdirSync(path.join(client,folder)).find(n=>n.endsWith('.png'));
  assert.ok(atlas.equals(lookup(image)),'Texture mismatch '+code);
  const vertices=Buffer.from(entry.vertices,'base64');
  assert.equal(vertices.length,entry.quads*80,'Mesh length '+code);
  for(let v=0;v<vertices.length;v+=20)assert.ok(vertices.readUInt16LE(v+16)<entry.parts,'Missing bone '+code);
  assert.deepEqual([entry.idle,entry.greet],[48,36]);
  assert.equal(Buffer.from(entry.motion,'base64').length,24*entry.parts*(entry.idle+entry.greet),'Missing keyframes '+code);
  checkStride(entry);
  assert.ok(resolution('cast-'+code+'.webp').every(n=>n>=512),'Outfit card '+code);
  const still='idle-'+code+'.webp';
  assert.deepEqual(resolution(still),[1152,1152],still);
  const head=fs.readFileSync(path.join(assets,still)).subarray(0,21);
  assert.ok(head.toString('ascii',12,16)==='VP8X'&&(head[20]&16)!==0,'Missing alpha on '+still);
}
for(const n of ['fold','shutter','light','pool','lens']){
  const file='join-'+n+'.mp3';
  assert.ok(manifest.media.includes(file)&&fs.statSync(path.join(assets,file)).size>1024,'Missing accent '+n);
}
console.log('PASS eight YSM packets, animations, credits, textures, fallback portraits and five sound cues');

// Near seats sit in front of the far seats. Match the authored crop window.
assert.deepEqual(resolution('seat-terrace.webp'),[2880,1620]);
for(const code of outfits)for(let slot=0;slot<4;slot++){
  const name='seat-'+code+'-'+slot+'.webp';
  assert.deepEqual(resolution(name),[slot===1||slot===2?2160:1440,1620],name);
  const head=fs.readFileSync(path.join(assets,name)).subarray(0,21);
  assert.ok(head.toString('ascii',12,16)==='VP8X'&&(head[20]&16)!==0,'Missing alpha on '+name);
}
console.log('PASS squad panorama, 32 seat crops and transparency');
