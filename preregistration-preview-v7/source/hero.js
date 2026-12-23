// Opening sequence. The ring in the skyline resolves into the dial.
// Motion always follows native scroll, so history, links and trackpads stay usable.
const opening=$('.opening'), hero=$('.hero'), clockSheet=$('.timer'), heroWorld=$('.heroWorld');
const heroBody=$('.heroBody'), heroFoot=$('.heroFoot');
// Use the same 2048px design width as the official site's smooth-scroll.js.
const syncDesktopScale=()=>heroBody.style.setProperty('--desktop-ui-scale',String(innerWidth/2048));
syncDesktopScale();
window.addEventListener('resize',syncDesktopScale);
$('.hero-copy h1').addEventListener('animationend',()=>heroBody.classList.remove('is-entering'),{once:true});
const panes=all('.pane'), sceneTitles=['返回者','晶光之间','荒野方舟','水乡画卷','镇闸机'];
let sceneIndex=0, playingHero=null;
$('#sceneRail').innerHTML=sceneTitles.map((name,i)=>'<button aria-label="切换到'+name+'" aria-pressed="'+(i===0)+'"></button>').join('');
function scene(index){
  sceneIndex=(index+panes.length)%panes.length;
  const active=panes[sceneIndex];
  const still=$('img',active);
  if(!still.hasAttribute('src'))still.src=img(still.dataset.still);
  $('#sceneNum').textContent=pad(sceneIndex+1);
  $('#sceneName').textContent=sceneTitles[sceneIndex];
  all('#sceneRail button').forEach((el,i)=>el.setAttribute('aria-pressed',String(i===sceneIndex)));
  panes.forEach(el=>el.classList.toggle('live',active===el));
  opening.classList.toggle('still',sceneIndex!==0);
  measure();
}
all('#sceneRail button').forEach((el,i)=>el.onclick=()=>scene(i));
all('.scenes [data-step]').forEach(el=>el.onclick=()=>scene(sceneIndex+Number(el.dataset.step)));
swipe(hero,step=>scene(sceneIndex+step));
const panesRoot=$('.panes');
hero.addEventListener('pointermove',e=>{
  if(!fine.matches||reduce.matches||scrollY>0)return;
  panesRoot.style.setProperty('--x',(0.5-e.clientX/innerWidth)*1.23+'%');
  panesRoot.style.setProperty('--z',(0.5-e.clientY/innerHeight)*1.41+'%');
});
function runHero(visible){
  const video = visible && !reduce.matches && !panel.open && !document.hidden ? $('video',panes[sceneIndex]) : null;
  if(playingHero===video)return;
  if(playingHero)playingHero.pause();
  playingHero=video;
  if(!video)return;
  if(!video.src)video.src='assets/'+video.dataset.src+'.mp4';
  video.play().then(()=>video.classList.add('ready')).catch(()=>{});
}
const clockLabels=['DAYS / 天','HRS / 时','MIN / 分','SEC / 秒'];
const digitMarkup='<div aria-hidden="true" class="digit"><i></i><i></i><i></i><i></i></div>';
let digits=[],timeUnits=[];
function setDigits(len){
  $('#clock').innerHTML=clockLabels.map((label,i)=>'<div class="timeUnit" style="grid-template-columns:repeat('+(i?2:len-6)+',1fr)">'+digitMarkup.repeat(i?2:len-6)+'<small>'+label+'</small></div>').join('');
  $('#clock').style.setProperty('--fit',Math.min(1,8/len));
  digits=all('.digit');
  timeUnits=all('.timeUnit');
}
function tick(){
  const left=Math.max(0,Math.ceil((openingDate-Date.now())/1000));
  const parts=[Math.floor(left/86400),Math.floor(left/3600)%24,Math.floor(left/60)%60,left%60];
  $('#clock').setAttribute('aria-label',parts.map((n,i)=>n+['天','小时','分','秒'][i]).join(''));
  if(!left)$('#timeLabel').textContent='公测已开启';
  const text=parts.map(pad).join('');
  if(digits.length!==text.length)setDigits(text.length);
  digits.forEach((el,i)=>{
    const d=text[i],previous=el.dataset.value;
    if(previous===d)return;
    el.dataset.value=d;
    el.classList.remove('flipping');
    const [base,lower,upper,flap]=el.children;
    base.textContent=flap.textContent=d;
    if(previous&&!clockSheet.inert&&!reduce.matches&&!document.hidden&&scrollY<opening.offsetHeight){
      lower.textContent=upper.textContent=previous;
      void el.offsetWidth;
      el.classList.add('flipping');
    }
  });
}
tick();
setInterval(tick,1000);

const prizes=[
  [1,'credit','居民启程资金','信用点 × 1,000'],
  [10,'ticket-hd','先锋补给箱','限定补给券 × 5'],
  [20,'credit','开拓储备金','信用点 × 5,000'],
  [50,'ticket-limited','前线特批令','限定补给券 × 6'],
  [100,'title-crown','拓荒者永久铭章','限定头衔 · 拓荒者'],
  [150,'ticket-hd','远征补给箱','限定补给券 × 10'],
  [200,'qbz-printstream','彗星印花集','QBZ-191 · 限定外观']
];
const prizePic = id => id==='qbz-printstream'?'<img alt="" loading="lazy" src="assets/edition-17.webp">':'<img alt="" loading="lazy" src="assets/icon-'+id+'.webp">';
$('.meterTicks').innerHTML=prizes.map(([limit])=>'<span style="left:'+(limit===1?0:limit/2)+'%">'+limit+'</span>').join('');
function drawPrizes(n,next){
  $('#prizes').innerHTML=prizes.map(([limit,id,title,item])=>{
    const reached=n!=null&&n>=limit;
    const status=n==null?'待同步':reached?'已达成':limit===next?'还差 '+(limit-n)+' 人':'未达成';
    return '<button class="prize '+(reached?'reached':limit===next?'next':'')+'"><span class="quota">'+limit+'</span><span class="node"></span>'+
      (limit===200?'<div class="prizeHero"><img alt="" src="assets/award.webp" loading="lazy"></div>':prizePic(id))+'<strong>'+title+'</strong><small>'+item+'</small><span class="prizeState">'+icon(reached?'tick':'lock')+status+'</span></button>';
  }).join('');
  all('.prize').forEach((el,i)=>el.onclick=()=>{
    const [limit,id,title,item]=prizes[i];
    openPanel(heading('MILESTONE　/　'+limit+' 人',title)+'<div class="prizeArt">'+prizePic(id)+'</div><h3>'+item+'</h3><p>'+
      (n==null?'暂未取得预约人数':n>=limit?'已达成':"距离目标还差 "+(limit-n)+" 人")+'</p>'+
      (limit===200?'<a href="#print" class="jump">查看限定外观 '+arrow+'</a>':'<button class="jump" data-register>'+(state.player?'查看预约':'立即预约')+arrow+'</button>'),'prizeDialog');
  });
}
let drawnCount;
function refresh(){
  const n=total(),phase=state.campaign?.phase;
  const next=n==null?null:prizes.find(([limit])=>limit>n);
  const label={open:'预约进行中',draft:'即将开放',paused:'暂停预约',frozen:'已截止'}[phase]||'同步中';
  all('[data-total]').forEach(el=>el.textContent=n??'—');
  $('.previewLabel').textContent=label;
  $('#ixCampaignLabel').textContent=phase?(phase==='open'?'公测预约进行中':label):'公测预约';
  $('#cleared').innerHTML=(n==null?'—':prizes.filter(([limit])=>limit<=n).length)+'<small> / '+prizes.length+'</small>';
  $('#nextGoal').innerHTML=n==null?'—':next?next[0]+'<small> 人</small>':'已完成';
  $('.nextPrize').textContent=n==null?'正在同步预约进度':phase==='frozen'?'预约已截止，里程碑已锁定':next?'再有 '+(next[0]-n)+' 人，解锁'+next[2]+'。':'全服里程碑已全部达成';
  document.documentElement.style.setProperty('--progress',Math.min(100,(n||0)/2)+'%');
  const unavailable=phase&&phase!=='open';
  $('.mini').textContent=state.player?'已预约':phase==='frozen'?'已截止':'预约';
  all('.cta').forEach((el,i)=>{
    $('strong',el).textContent=state.player?'查看预约':unavailable?label:(i?'立即预约公测':'立即预约');
    $('small',el).textContent=state.player?'MY RESERVATION':unavailable?'OPEN BETA':'PRE-REGISTER NOW';
  });
  all('[data-label]').forEach(el=>el.textContent=state.player?'查看预约':unavailable?label:el.dataset.label);
  if(drawnCount!==n){
    drawnCount=n;drawPrizes(n,next?.[0]);
    if(cuts.fromBar){measureEdges();requestPaint()}
  }
  drawSquad();
}

const timerContent=$('.timerContent'), dial=$('.dial');
const bridgeFilm=$('.passageFilm'), heroVeil=$('.heroVeil'), crossing=$('#crossing');
const bridgeTrack=new FrameTrack(bridgeFilm,'passage',132,()=>{
  // Stay on the same runway if the browser cannot load the passage.
  lastOpening=-1;
  requestPaint();
});
let lastOpening=-1, crossingFrame=-1;
function crossCity(){
  const runway=()=>opening.offsetHeight-hero.offsetHeight;
  const p=scrollY/runway();
  const first=clamp((p-.031)/.695)*129;
  follow({
    track:bridgeTrack,first,last:128,sound:'wind-shift',control:$('.explore'),
    position:frame=>(.695*frame/129+mix(Math.min(.031,p),.031,span(frame,0,8)))*runway(),
    finish:()=>openAt('#milestones')
  });
}
// Match the foreground from whichever frame of the eight-second idle loop
// the player actually saw, even when they stop in the middle of the handoff.
const arrivalMovie=$('video',panes[0]);
const contact={x:0,y:0,extra:0,px:0,py:0,marked:false,room:0,crop:0};
function registerArrival(){
  const f=cycle(Math.floor(arrivalMovie.currentTime*24),192)/4;
  const k=Math.floor(f),r=f-k;
  const a=holdMarks[k],b=holdMarks[(k+1)%holdMarks.length];
  const x=mix(a[0],b[0],r),y=mix(a[1],b[1],r);
  const w=positions.heroWidth,h=positions.heroHeight;
  const factor=1.026*Math.max(w/1920,h/1080);
  const pan=getComputedStyle(panesRoot).transform;
  const v=pan==='none'||!window.DOMMatrixReadOnly?{e:0,f:0}:new DOMMatrixReadOnly(pan);
  const dx=x*factor,dy=y*factor;
  const room=Math.max(0,h*16/9-w)*.16;
  const extra=clamp((Math.max((Math.abs(dx+v.e)-room)/w,Math.abs(dy+v.f)/h)-.009)*2.14);
  Object.assign(contact,{x:dx,y:dy,extra:Math.min(.061,extra),px:v.e,py:v.f,room,marked:true});
}
function matchLens(p,still){
  const passage=!still&&p>0;
  contact.crop=0;
  if(!passage){
    contact.marked=false;
    panesRoot.style.translate=panesRoot.style.scale='';
    bridgeFilm.style.transform='scale(1.026)';
    bridgeFilm.style.setProperty('--appear',0);
    return;
  }
  if(p>.195){
    bridgeFilm.style.setProperty('--appear',1);
    bridgeFilm.style.transform='none';
    return;
  }
  if(!contact.marked)registerArrival();
  const drift=span(p,.0,.118),gain=span(p,0,.025)*(1-span(p,.028,.15));
  const {x,y,px,py,extra,room}=contact;
  const zoom=extra*gain;
  const scale=1+zoom+.026*(1-span(p,.04,.193));
  const shift=(x,y)=>x.toFixed(2)+'px,'+y.toFixed(2)+'px';
  const tx=(x+px)*(1-drift),ty=(y+py)*(1-drift);
  const pad=(size,value)=>within(value,-(.012+zoom*.5)*size,(.012+zoom*.5)*size);
  const mx=pad(positions.heroWidth,px-(x+px)*drift)-px;
  const my=pad(positions.heroHeight,py-(y+py)*drift)-py;
  panesRoot.style.translate=mx.toFixed(2)+'px '+my.toFixed(2)+'px';
  contact.crop=within(tx/scale,-room,room);
  panesRoot.style.scale=String(1+zoom/1.026);
  bridgeFilm.style.transform='translate3d('+shift(pad(positions.heroWidth,tx-contact.crop*scale),pad(positions.heroHeight,ty))+',0) scale('+scale.toFixed(5)+')';
  bridgeFilm.style.setProperty('--appear',span(p,.006,.042).toFixed(4));
}
function paintOpening(y) {
  const p=clamp(y/positions.entry);
  const still=sceneIndex!==0||reduce.matches||bridgeTrack.failed;
  runHero(p<(still?.71:.00045));
  if(p===lastOpening)return;
  lastOpening=p;
  const reduced=reduce.matches;
  const mobile=narrow.matches;
  const center=mobile?'56% 26%':'64% 36%';
  const target=clamp((p-.031)/.695)*129;
  const jump=crossingFrame<0||Math.abs(crossingFrame-target)>52;
  crossingFrame=lockMotion||bridgeTrack.running||jump||Math.abs(crossingFrame-target)<.19||p===0||p===1?target:mix(crossingFrame,target,approach(.27));
  if(!still&&p<.862&&p>0){
    bridgeTrack.frame(crossingFrame);
    if(crossingFrame!==target){lastOpening=-1;requestPaint()}
  }
  matchLens(p,still);
  const hideHero=still?span(p,.124,.462):span(p,.046,.236);
  const r=still?span(p,.215,.77):span(crossingFrame,105,129);
  hero.inert=p>(still?.43:.212);
  clockSheet.inert=p<(still?.43:.754);
  hero.style.visibility=p>.836?'hidden':'visible';
  clockSheet.style.visibility=r>0?'visible':'hidden';
  const footFade=span(p,.017,still?.206:.095);
  heroFoot.style.opacity=1-footFade;
  heroFoot.inert=footFade>.8;
  heroBody.style.opacity=1-hideHero;
  heroBody.style.transform=reduced?'none':'translateY('+(-63*hideHero)+'px)';


  heroVeil.style.opacity=still?1:1-span(p,.104,.317);
  heroWorld.style.transform=!still||reduced?'none':'scale('+padStyle(1+Math.pow(span(p,0,.81),2.1)*2.5)+')';
  heroWorld.style.transformOrigin=center;
  if(!still&&p<.84){
    bridgeFilm.style.setProperty('--size',span(p,.06,.384).toFixed(4));
    const focus=mobile&&innerHeight>=innerWidth?78.6:70;
    const lens=mix(focus,62.6,span(p,.086,.3))-12.6*span(p,.31,.529);
    bridgeFilm.style.objectPosition=contact.crop?'calc('+lens+'% + '+contact.crop.toFixed(2)+'px) center':lens+'% center';
  }
  const cut=still?0:span(p,.105,.243)*(1-span(p,.56,.677));
  crossing.inert=cut<.38;
  crossing.style.visibility=cut>0?'visible':'hidden';
  crossing.style.opacity=cut;
  // Run the shutter, dial, and the four counter drums off the same scroll
  // position. Each can be stopped and unwound without a queued animation.
  clockSheet.style.opacity=r;
  const settle=still?r:span(p,.578,.926);
  const focus=still?r:span(p,.63,.793);
  dial.style.transform=reduced?'none':'translateY('+(-8.7*(1-settle))+'%) scale('+
    (1+(1-settle)*.312)+') rotate('+(11-38*(1-settle))+'deg)';
  dial.style.opacity=String(.11+.139*(1-settle));
  const shift=still?span(p,.295,.674):span(p,.649,.798);
  timerContent.style.opacity=shift;
  timerContent.style.transform=reduced?'none':'translateY('+((1-focus)*19)+'px) scale('+(1.021-.021*focus)+')';
  timerContent.style.setProperty('--rewardIn',still?1:span(p,.739,.892).toFixed(4));
  for(let i=0;i<timeUnits.length;i++){
    const phase=still?1:span(p,.66+i*.012,.798+i*.012);
    const el=timeUnits[i];
    el.style.opacity=String(phase);
    el.style.transform=phase===1?'none':'perspective(900px) translateY('+((1-phase)*.32).toFixed(4)+'em) rotateX('+(-28*(1-phase)).toFixed(2)+'deg)';
  }
  hero.style.opacity=reduced?1-r:1;
}
