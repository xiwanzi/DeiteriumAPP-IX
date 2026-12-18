// Actual client outfits. The photo tab remains a separate record of play.
const outfits=[
  ['16','战术酒狐','TACTICS','战术','295991','ff784b','汽水弹珠Pixel · 完美冻结 · 星屑海螺'],
  ['03','宇航员酒狐','ASTRONAUT','宇航员','38548b','ffaf55','完全冻结 · 星屑海螺 · 哥斯拉（映素团队） · 祸御神'],
  ['20','幸存者酒狐','SURVIVOR','幸存者','657743','fdbc60','玫间霂绒'],
  ['02','新春酒狐','NEW YEAR','新春','8d3545','ffd079','就叫纸板 · 星屑海螺'],
  ['04','功夫酒狐','KUNG FU','功夫','972e49','fa904c','哥斯拉（映素团队）'],
  ['11','店员酒狐','SHOPKEEPER','店员','244889','77f6ff','圣起司'],
  ['22','精灵酒狐','ELF','精灵','1d786d','f9f5b6','星海境 · 缇可拉'],
  ['21','圣女酒狐','SAINT','圣女','6663a3','ffeeb5','星海境 · 缇可拉']
];
const rack=$('.modelShots'), stand=$('.studioStand'), stageBox=$('.turnStage');
const figure=$('.figureModel'), portraitStand=$('.poseFallback');
const dollyButton=$('#dolly'), waveButton=$('#sayHello'), resetFace=$('#straighten');
const castPage=$('#residents');
let actorIndex=-1;
const packets=new Map();
window.ixWardrobe=data=>{
  const entry=packets.get(data.code);
  if(!entry)return;
  const pic=new Image();
  pic.src='data:image/png;base64,'+data.atlas;
  pic.decode().then(()=>entry.resolve({data,pic}),entry.reject);
};
function packet(code){
  if(packets.has(code))return packets.get(code).promise;
  const entry={};
  entry.promise=new Promise((ok,no)=>{entry.resolve=ok;entry.reject=no});
  packets.set(code,entry);
  const loader=document.createElement('script');
  loader.src='assets/rig-'+code+'.js';
  loader.onload=()=>loader.remove();
  loader.onerror=()=>{loader.remove();packets.delete(code);entry.reject(Error('Model unavailable'))};
  document.head.append(loader);
  return entry.promise;
}
const rigState={yaw:0,home:0,tilt:.147,target:0,pitch:.147,velocity:0,z:0,zoom:0,epoch:0,
  pointer:null,near:false,intersecting:false,loading:'',loaded:'',raf:0,last:0,failed:false,renderer:null,ready:null,generation:0,full:false,bias:1};
function rigSize(){
  const r=rigState;
  if(!r.renderer)return;
  const ratio=Math.min(Math.max(1.46,devicePixelRatio||1),2.12,1480/Math.max(1,figure.clientHeight));
  const w=Math.max(1,Math.round(figure.clientWidth*ratio)),h=Math.max(1,Math.round(figure.clientHeight*ratio));
  if(figure.width!==w||figure.height!==h){figure.width=w;figure.height=h;queueActor()}
}
function prepareRig(){
  const r=rigState;
  if(r.renderer)return Promise.resolve(r.renderer);
  if(r.ready)return r.ready;
  const pending=rigRenderer(figure);
  r.ready=pending;
  const release=()=>{if(r.ready===pending)r.ready=null};
  pending.then(release,release);
  return pending;
}
function attachRig(){
  const r=rigState;
  if(actorIndex<0||(!r.full&&!r.intersecting&&!r.near)||!cast.classList.contains('inStudio')||r.failed)return;
  const [code,,,,,rim]=outfits[actorIndex];
  if(r.loaded===code||r.loading===code)return;
  r.loading=code;
  const generation=r.generation;
  const current=()=>generation===r.generation&&r.loading===code&&outfits[actorIndex][0]===code;
  packet(code).then(async ({data,pic})=>{
    if(!current())return;
    const renderer=await prepareRig();
    if(!current())return;
    r.renderer=renderer;
    rigSize();
    r.renderer.bind(data,pic,rim.match(/../g).map(k=>parseInt(k,16)/255));
    r.home=data.angle*Math.PI/180;
    r.yaw=r.home;
    r.target=r.home;
    r.velocity=0;
    r.pitch=r.tilt=.147;
    r.loading='';
    r.loaded=code;
    r.epoch=0;
    stand.classList.remove('flat');
    figure.tabIndex=0;
    if(r.intersecting||r.full)queueActor();
    else if(r.near&&!reduce.matches&&!navigator.connection?.saveData){
      // Prime one frame with this actor's own buffers before the camera reaches
      // the set. Otherwise the large still and the first draw share one frame.
      // Never start an offscreen loop or present a superseded binding.
      requestAnimationFrame(()=>{
        if(document.hidden||panel.open||r.full||r.intersecting||!r.near||reduce.matches||
           r.generation!==generation||r.loaded!==code||!cast.classList.contains('inStudio'))return;
        renderer.draw({yaw:r.home,pitch:r.pitch,detail:0,beat:0,wave:0,bias:1});
        stand.classList.add('modeled');
      });
    }
  }).catch(reason=>{
    if(!current())return;
    r.loading='';r.loaded='';
    stand.classList.remove('modeled');
    stand.classList.add('flat');
    figure.tabIndex=-1;
    if(!r.renderer&&!window.WebGL2RenderingContext)r.failed=true;
    if(location.search.includes('inspect'))console.warn('YSM',reason.message);
  });
}
function queueActor(){
  const r=rigState;
  if(r.raf||!r.renderer||!r.loaded||document.hidden||(!r.full&&(!r.intersecting||panel.open))||!cast.classList.contains('inStudio'))return;
  r.raf=requestAnimationFrame(drawActor);
}
function drawActor(t){
  const r=rigState;
  r.raf=0;
  if(!r.renderer||!r.loaded||!cast.classList.contains('inStudio')||document.hidden||(!r.full&&(!r.intersecting||panel.open)))return;
  const quiet=reduce.matches;
  if(!quiet&&!r.pointer&&!r.strideDirty&&t-r.last<(r.velocity||r.epoch||r.entrance||r.stride?14:25)){queueActor();return}
  const dt=within(t-r.last,1,47);
  r.last=t;
  if(!r.pointer&&!quiet){
    r.velocity*=Math.exp(-dt*.0087);
    if(Math.abs(r.velocity)<.00001)r.velocity=0;
    r.target+=dt*r.velocity;
  }
  const amount=quiet?1:1-Math.exp(-dt/(r.pointer?23:94));
  r.yaw=mix(r.yaw,r.target,amount);
  r.tilt=mix(r.tilt,r.pitch,amount);
  r.zoom=mix(r.zoom,r.z,quiet?1:1-Math.exp(-dt/119));
  const emote=r.epoch?clamp((t-r.epoch)/2010):0;
  if(emote>=1){r.epoch=0;waveButton.classList.remove('active')}
  const manual=quiet||r.full||r.pointer;
  const shot=!manual&&r.stride?.code===r.loaded?r.stride:null;
  r.strideDirty=false;
  const cameraTurn=manual?0:r.entrance||0;
  let yaw=r.yaw;
  if(shot){
    const turn=cycle(r.yaw-r.home+Math.PI,Math.PI*2)-Math.PI;
    yaw=r.home+turn*shot.relax;
  }
  const shoreMix=!manual&&cuts.lastShore>0&&cuts.lastShore<1?span(cuts.lastShore,0,.23):0;
  r.renderer.draw({yaw:yaw+cameraTurn,pitch:mix(r.tilt,.147,shoreMix),detail:r.zoom*(1-shoreMix),beat:quiet?.046:(t/4570)%1,shot,
    wave:quiet&&r.epoch?.487:emote,bias:r.full?1:Math.max(1,r.bias)});
  waterPass?.reflect(t);
  // Keep the actual idle pose in view until the first real draw.
  if(!stand.classList.contains('modeled'))stand.classList.add('modeled');
  const deg=Math.round(cycle((r.yaw-r.home)*180/Math.PI+180,360)-180);
  if(figure.getAttribute('aria-valuenow')!==String(deg))figure.setAttribute('aria-valuenow',String(deg));
  if(!quiet&&(!shot||shot.relax))queueActor();
}
const angleStep=Math.PI/9;
function turnBy(delta){
  rigState.velocity=0;
  rigState.target+=delta;
  queueActor();
}
function changeZoom(live){
  rigState.z=Number(live);
  dollyButton.setAttribute('aria-pressed',String(!!live));
  dollyButton.setAttribute('aria-label',live?'拉远镜头':'拉近镜头');
  stand.classList.toggle('closeLook',live);
  queueActor();
}
function salute(){
  const r=rigState;
  r.epoch=performance.now();
  waveButton.classList.add('active');
  queueActor();
  setTimeout(()=>{if(r.epoch&&performance.now()-r.epoch>1990)queueActor()},2025);
}
function resetView(){
  const r=rigState;
  r.velocity=0;r.pitch=.147;
  r.target=r.home+2*Math.PI*Math.round((r.yaw-r.home)/(2*Math.PI));
  changeZoom(false);
}
dollyButton.onclick=()=>changeZoom(!rigState.z);
resetFace.onclick=resetView;
waveButton.onclick=salute;
figure.addEventListener('pointerdown',e=>{
  if(e.button!==0||!e.isPrimary)return;
  const r=rigState;
  r.pointer={x:e.clientX,y:e.clientY,px:e.clientX,time:e.timeStamp,angle:r.yaw,tilt:r.tilt,drag:false};
  r.velocity=0;
  figure.setPointerCapture(e.pointerId);
});
figure.addEventListener('pointermove',e=>{
  const r=rigState,c=r.pointer;
  if(!c||!figure.hasPointerCapture(e.pointerId))return;
  const dx=e.clientX-c.x,dy=e.clientY-c.y;
  if(!c.drag&&Math.abs(dx)+Math.abs(dy)<5)return;
  c.drag=true;
  const rate=Math.PI/Math.max(125,figure.clientWidth*.435);
  r.target=c.angle+rate*dx;
  r.pitch=within(c.tilt+dy*.0021,-.12,.38);
  r.velocity=reduce.matches?0:within(.5*r.velocity+.5*rate*(e.clientX-c.px)/Math.max(8,e.timeStamp-c.time),-.0103,.0103);
  c.time=e.timeStamp;c.px=e.clientX;
  queueActor();
});
figure.addEventListener('pointerup',e=>{
  const c=rigState.pointer;
  if(!c||!e.isPrimary)return;
  if(!c.drag)salute();
  if(e.timeStamp-c.time>87)rigState.velocity=0;
  rigState.pointer=null;
});
figure.addEventListener('lostpointercapture',()=>{
  if(rigState.pointer)rigState.velocity=0;
  rigState.pointer=null;
});
figure.addEventListener('keydown',e=>{
  if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown',' ','Enter','Home','End'].includes(e.key))return;
  e.preventDefault();
  e.stopPropagation();
  if(e.key==='ArrowLeft'||e.key==='ArrowRight')turnBy(e.key==='ArrowLeft'?-angleStep:angleStep);
  if(e.key==='ArrowUp'||e.key==='ArrowDown')changeZoom(e.key==='ArrowUp');
  if(e.key===' '||e.key==='Enter')salute();
  if(e.key==='Home')resetView();
  if(e.key==='End'){resetView();turnBy(Math.PI)}
});
function studioActive(live){
  const r=rigState;
  r.intersecting=live;
  if(live){attachRig();queueActor()}
}
// Bind on approach. Continuous animation starts only inside the nearer margin.
new IntersectionObserver(([entry])=>{
  rigState.near=entry.isIntersecting;
  if(rigState.near)attachRig();
},{rootMargin:navigator.connection?.saveData?'0px 0px 130%':'0px 0px 435%'}).observe(castPage);
new IntersectionObserver(([entry])=>studioActive(entry.isIntersecting),{rootMargin:'27% 0px'}).observe(castPage);
new ResizeObserver(rigSize).observe(figure);
figure.addEventListener('webglcontextlost',e=>{
  e.preventDefault();
  rigState.generation++;
  rigState.ready=rigState.renderer=null;
  rigState.loading=rigState.loaded='';
  stand.classList.remove('modeled');
  stand.classList.add('flat');
});
figure.addEventListener('webglcontextrestored',attachRig);
document.addEventListener('visibilitychange',queueActor);
panel.addEventListener('close',queueActor);
function wear(i,immediate=false){
  i=cycle(i,outfits.length);
  const change=i!==actorIndex;
  actorIndex=i;
  const [code,name,en,,tone]=outfits[i];
  const color='#'+tone;
  cast.style.setProperty('--accent',color);
  stand.style.setProperty('--accent',color);
  if(rigState.full){
    panel.style.setProperty('--accent',color);
    $('#panelTitle',panel).textContent=name;
    $('.lookSerial',panel).textContent=pad(i+1)+'　/　'+en;
  }
  $('.billing h3').textContent=name;
  $('.roleCode').textContent=en;
  $('#actorIndex').textContent=pad(i+1);
  $('.echoNumber',stand).textContent=pad(i+1);
  all('button',rack).forEach((el,n)=>el.setAttribute('aria-pressed',String(i===n)));
  if(narrow.matches&&!immediate&&!rigState.full){
    const b=rack.children[i];
    const dx=b.getBoundingClientRect().left+b.offsetWidth*.5-innerWidth*.5;
    rack.scrollBy({left:dx,behavior:reduce.matches?'instant':'smooth'});
  }
  if(change){
    const r=rigState;
    r.loading='';
    if(r.loaded!==code){
      stand.classList.remove('modeled');
      r.loaded='';
      waveButton.classList.remove('active');
    }
    portraitStand.src=img('idle-'+code);
    portraitStand.alt=name;
    if(!reduce.matches&&!immediate)stageBox.animate([{opacity:.21,transform:'translateY(3.5%) scale(.974)'},{opacity:1,transform:'none'}],{duration:418,easing:'cubic-bezier(.19,.83,.15,1)'});
  }
  attachRig();queueActor();
}
rack.innerHTML=outfits.map(([code,name,,short],i)=>
  '<button type="button" aria-label="查看'+name+'" style="--delay:'+i+'"><img src="'+img('cast-'+code)+'" loading="lazy" alt=""><span>'+short+'</span></button>').join('');
all('button',rack).forEach((el,i)=>el.onclick=()=>wear(i));
wear(0,true);

$('#addLook').onclick=()=>{
  const [code]=outfits[actorIndex];
  const mine=state.members.findIndex(slot=>slot.self);
  const slot=mine>=0?mine:Math.max(0,state.members.findIndex(m=>!m.name));
  member(slot,memberCodes.indexOf(code)+1);
};
$('#inspectCast').onclick=()=>{
  rigState.full=true;
  openPanel('<div class="lookLabel"><span class="micro lookSerial"></span><h2 id="panelTitle"></h2></div>'+
    '<div class="lookFull"></div><div class="arrows lookArrows"><button aria-label="上一位">'+icon('arr','prev')+'</button><button aria-label="下一位">'+arrow+'</button></div>','walkIn');
  $('.lookFull').append(stand);
  const step=d=>wear(actorIndex+d);
  all('.lookArrows button').forEach((b,i)=>b.onclick=()=>step(i?1:-1));
  modalCleanup=()=>{
    rigState.full=false;
    panel.style.removeProperty('--accent');
    $('.castingBody').append(stand);
    wear(actorIndex,true);
    rigSize();
  };
  flipKeys(step);
  wear(actorIndex,true);
  rigSize();
};
function showCredits(){
  openPanel(heading('YES STEVE MODEL　/　CREDITS','角色与创作者')+
    '<p>酒狐系列　/　原模型与贴图作者</p>'+
    '<dl>'+outfits.map(([code,name,,,,,authors])=>'<div><dt>'+name+'</dt><dd>'+authors+'</dd></div>').join('')+
    '</dl><p>酒狐模型及相应改编遵循 <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a>。本地非商业预览。详细署名与来源收录于 notices/YSM.md。</p>','castCredits');
}
$('#byline').onclick=showCredits;
$('#artistRoll').onclick=showCredits;
