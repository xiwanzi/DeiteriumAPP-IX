// Fogport. Film timings in source frames. Boundaries follow the physical
// camera move: embark, focus on valve, rising shutter, close approach.
const expedition=$('#expedition'), fieldView=$('.fieldView'), stageVideo=$('.fieldFrame video');
const route=[
  {tab:'货运气闸',title:'雾港七号闸',at:0,frame:33,desc:'七号闸，四人下井。',item:0},
  {tab:'集水泵房',title:'集水泵房',at:.326,frame:115,desc:'七号泵，试转正常。',item:1},
  {tab:'主闸开启',title:'主闸开启',at:.651,frame:192,desc:'井上，谁给主井送的电？',item:3},
  {tab:'镇闸机',title:'镇闸机',at:.793,frame:234,desc:'主井没送电。',item:4}
];
// The factory's request on the envelope is answered only after reading
// all five objects. The original receipt and test sheet remain in paper.js.
const fieldNotes=[
  ['letter','货运气闸','货运信封','铸造车间寄给泵房夜班的附言。','“试车的时候打个电话来。师傅想听听。”'],
  ['wheel','集水泵房','旁通阀站','七号泵试车记录　22:10','换上第三炉铸的叶轮。第二次试转，异响消失。'],
  ['relay','配电所','二号断路器','配电所值班簿　22:14','仅泵房送电。主井回路断开，钥匙留在值班室。'],
  ['ledger','档案库','检修记录','夜班交接簿　22:17','镇闸机自行启动。复核两次，主井仍未送电。'],
  ['call','应急井','升井呼叫器','应急井通话记录　22:36','“听筒搁在泵旁边了。劳驾，接铸造车间。”']
];
const fieldFrame=$('.fieldFrame'), frameStill=$('img',fieldFrame), fieldStory=$('.fieldStory');
const gauge=$('.route'), mark=$('.propMarker'), flare=$('.flare');
const stageFallback=['sluice','pump','gate','warden'];
const track=new FrameTrack(stageVideo,'sluice',288,i=>fallbackPlate(i<81?0:i<163?1:i<202?2:3));
gauge.innerHTML=route.map(s=>'<button type="button"><i aria-hidden="true"></i>'+s.tab+'</button>').join('');
const routeLinks=all('button',gauge);
const breaks=[0,.197,.498,.693,.927];
const runwayField=()=>Math.max(1,expedition.offsetHeight-fieldView.offsetHeight);
const fieldPoint=p=>expedition.offsetTop+p*runwayField();
let draggingRoute=null, suppressTap=false;
routeLinks.forEach((el,index)=>el.onclick=e=>{
  if(suppressTap&&e.detail)return;
  travel(fieldPoint(route[index].at));
});
gauge.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0)return;
  suppressTap=false;
  draggingRoute={x:e.clientX,y:e.clientY};
});
gauge.addEventListener('pointermove',e=>{
  if(!draggingRoute||!e.isPrimary)return;
  if(!suppressTap&&Math.abs(e.clientX-draggingRoute.x)<6)return;
  if(!suppressTap&&Math.abs(e.clientY-draggingRoute.y)>Math.abs(e.clientX-draggingRoute.x)){
    draggingRoute=null;return;
  }
  if(!suppressTap){
    suppressTap=true;
    gauge.classList.add('seeking');
    gauge.setPointerCapture(e.pointerId);
  }
  const bounds=routeLinks.map(el=>el.getBoundingClientRect());
  const i=Math.max(0,bounds.findLastIndex(rect=>rect.left<=e.clientX));
  const amount=clamp((e.clientX-bounds[i].left)/bounds[i].width);
  window.scrollTo(0,fieldPoint(mix(breaks[i],breaks[i+1],amount)));
});
function clearGrip(){
  gauge.classList.remove('seeking');
  draggingRoute=null;
}
for(const event of ['pointerup','pointercancel','lostpointercapture'])addEventListener(event,clearGrip,{passive:true});
const transmission=$('.transmission span',fieldStory);
let fieldIndex=-1, nearFrame=0, lastStage=-999,radioChange=null;
function fallbackPlate(i){
  const still=img(stageFallback[i]);
  if(frameStill.getAttribute('src')!==still)frameStill.src=still;
}
// A small, entirely optional side story told through the five MMO props.
// A saved index is local to the current browser, independent of registration.
const archiveKey='deuterium-ix.fogport.v1';
const fullArchive=(1<<fieldNotes.length)-1;
const readShelf=()=>{
  try{return Number(localStorage.getItem(archiveKey))&fullArchive}
  catch{return 0}
};
let shelf=readShelf();
const seen=i=>Boolean(shelf&(1<<i));
function showCounter(){
  const n=fieldNotes.reduce((sum,_,i)=>sum+Number(seen(i)),0);
  const brief=$('#brief');
  $('.noteCount',brief).textContent=n+' / '+fieldNotes.length;
  brief.setAttribute('aria-label','调查物件，已查看 '+n+' 件，共 '+fieldNotes.length+' 件');
  brief.classList.toggle('allFound',shelf===fullArchive);
}
showCounter();
addEventListener('storage',e=>{
  if(!e.key||e.key===archiveKey){shelf=readShelf();showCounter()}
});
function reunion(){
  if(shelf!==fullArchive)return;
  openPanel('<div class="endPlate"><img alt="远征归来，四名小队成员重返观景台" src="'+img('reunion')+'">'+
    '<div class="returnQuote"><div class="eyebrow">雾港铸造车间　/　22:37</div>'+
    '<h2 id="panelTitle">“别挂。让师傅再听一会儿。”</h2></div></div>'+
    '<div class="lightCaption"><div><b>七号闸夜班　下井 4 人，升井 4 人</b><span>'+(received?'回执已签收　·　':'')+'远征合影　/　4K</span></div>'+
    '<a class="simple" href="'+img('reunion')+'" download="Deuterium-IX-Reunion-4K.webp">保存合影 '+icon('save')+'</a></div>','theater epilogue');
  prepareDownload($('a[download]',inside),'reunion');
  cue('reward');
}
function openNote(index){
  shelf|=readShelf()|(1<<index);
  try{localStorage.setItem(archiveKey,String(shelf))}catch{}
  showCounter();
  const [file,location,name,caption,quote]=fieldNotes[index];
  const enabled=shelf===fullArchive;
  const tabs=fieldNotes.map((piece,i)=>'<button class="fileSlot'+(seen(i)?' read':'')+'" aria-label="'+piece[2]+(seen(i)?'，已查看':'，未查看')+
    '" aria-pressed="'+String(i===index)+'"><img src="'+img('prop-'+piece[0])+'" alt=""><span>'+pad(i+1)+'</span></button>').join('');
  const openPaper=(index===0||index===3)?'<button id="unseal">'+(index===0?'展开信件':'翻阅附页')+icon('arr','out')+'</button>':'';
  openPanel('<div class="detailPhoto"><img alt="'+name+'场景演绎" src="'+img('prop-'+file)+'">'+openPaper+'</div>'+
    '<div class="finding">'+heading('七号闸　/　'+location,name)+'<p>'+caption+'</p><blockquote>'+quote+'</blockquote>'+
    '<div class="fileNav" role="group" aria-label="现场档案">'+tabs+'</div>'+
    '<div class="evidenceNav"><small>雾港夜班记录　/　剧情演绎</small><div class="arrows">'+
    '<button aria-label="前一件">'+icon('arr','prev')+'</button><button aria-label="后一件">'+arrow+'</button></div></div>'+
    (enabled?'<button class="jump" id="answer">'+icon('radio')+'接通铸造车间'+arrow+'</button>':
      '<small class="listenHint">'+icon('radio')+'看完五件物品后可接通车间</small>')+'</div>','notebook dossiers');
  if(openPaper)$('#unseal').onclick=()=>paperwork(index);
  const moveNote=n=>openNote(cycle(index+n,fieldNotes.length));
  all('.fileSlot',inside).forEach((btn,i)=>btn.onclick=()=>openNote(i));
  all('.arrows button',inside).forEach((btn,i)=>btn.onclick=()=>moveNote(i?1:-1));
  if(enabled)$('#answer').onclick=reunion;
  swipe($('.detailPhoto'),moveNote);
  const keydown=e=>{
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();moveNote(e.key==='ArrowRight'?1:-1)}
  };
  panel.addEventListener('keydown',keydown);
  modalCleanup=()=>panel.removeEventListener('keydown',keydown);
}

$('#brief').onclick=mark.onclick=()=>openNote(route[Math.max(0,fieldIndex)].item);

function setStage(i){
  if(fieldIndex===i)return;
  const data=route[i];
  // Only the transmission changes between rooms. Never animate the
  // controls under the pointer, even while dragging across several cuts.
  radioChange?.cancel();
  if(fieldIndex!==-1&&!reduce.matches){
    radioChange=transmission.animate([{opacity:.12,transform:'translateY(4px)'},{opacity:1,transform:'none'}],
      {duration:285,easing:'cubic-bezier(.19,.71,.19,1)'});
  }
  fieldIndex=i;
  $('#missionTitle').textContent=data.title;
  transmission.textContent=data.desc;
  routeLinks.forEach((btn,k)=>btn.setAttribute('aria-pressed',String(i===k)));
  $('.propMarker em').textContent=fieldNotes[data.item][2];
  mark.setAttribute('aria-label','调查'+fieldNotes[data.item][2]);
  fieldView.dataset.chapter=i;
  if(reduce.matches||track.failed)fallbackPlate(i);
}
const knots=[[-.246,0],[0,31],[.123,53],[.24,90],[.344,117],[.476,151],[.557,174],[.634,187],[.72,214],[.818,240],[.909,260],[.973,284],[1,287]];
function filmPosition(p){
  if(p<0&&!reduce.matches)return 31*clamp(1+p*positions.harbor/(cuts.h*DOCK_LEAD));
  for(let i=1;i<knots.length;i++){
    const [b,y]=knots[i], [a,x]=knots[i-1];
    if(p<=b)return mix(x,y,clamp((p-a)/(b-a)));
  }
  return 287;
}
function fieldFromFrame(frame){
  if(frame<31&&!reduce.matches)return (frame/31-1)*cuts.h*DOCK_LEAD/positions.harbor;
  for(let i=1;i<knots.length;i++){
    const [b,y]=knots[i],[a,x]=knots[i-1];
    if(frame<=y)return mix(a,b,clamp((frame-x)/(y-x)));
  }
  return 1;
}
const front=$('.front'), battleStage=$('.battleStage');
// Centre of the brass wheel on a 480 × 270 review print, sampled every
// four editorial frames. The plane shares object-fit and object-position
// with both the video and the manual canvas, even on an ultrawide screen.
const valvePins=[
  [365,198],[368,180],[372,173],[373,162],[371,149],
  [365,138],[365,136],[368,135],[372,135],[377,136],
  [381,137],[384,135],[382,133],[374,132],[363,131]
];
function alignValve(frame,visible){
  const position=clamp((frame-88)/56)*(valvePins.length-1);
  const index=Math.min(Math.floor(position),valvePins.length-2);
  const fade=visible?span(frame,88,99)*(1-span(frame,132,144)):0;
  mark.hidden=fade===0;
  if(!fade)return;
  const a=valvePins[index],b=valvePins[index+1],t=position-index;
  mark.style.opacity=fade.toFixed(3);
  mark.style.left=(mix(a[0],b[0],t)/4.8)+'%';
  mark.style.top=(mix(a[1],b[1],t)/2.7)+'%';
  mark.inert=fade<.4;
}
function paintField(y){
  const length=positions.harbor;
  const p=Math.max(-.48,Math.min(1,(y-positions.dock)/length));
  if(lastStage===p)return;
  const jumped=Math.abs(lastStage-p)>.37;
  lastStage=p;
  const choice=p<.197?0:p<.498?1:p<.693?2:3;
  const target=filmPosition(p);
  const dissolve=reduce.matches?span(p,.926,.984):span(p,.953,.995);
  if(p>-.47&&p<1){
    if(!reduce.matches){
      const lag=Math.abs(target-nearFrame);
      nearFrame=lockMotion||track.running||suppressTap&&draggingRoute||jumped||p>.924||lag<.31?target:mix(nearFrame,target,approach(lag>36?.38:.23));
      if(!track.failed)stagePoster(frameStill,nearFrame<13?'pier':stageFallback[choice]);
      track.frame(nearFrame);
      if(nearFrame!==target){lastStage=p+.00000001;requestPaint()}
    }else{
      stageVideo.classList.remove('ready');
      fallbackPlate(choice);
    }
    setStage(choice);
    const f=reduce.matches||track.failed?route[choice].frame:nearFrame;
    // Clear the opening credit as the lift passes the stencil on the door.
    const credit=choice===0?(reduce.matches?1:1-span(f,50,79)):0;
    fieldStory.style.setProperty('--credit',credit.toFixed(3));
    routeLinks.forEach((node,i)=>{
      const a=breaks[i],b=breaks[i+1];
      node.style.setProperty('--read',clamp((p-a)/(b-a)).toFixed(3));
    });
    const pumpFrame=reduce.matches||track.failed?120:f;
    alignValve(pumpFrame,choice===1);
    const veil=reduce.matches?1-span(p,.883,.947):span(y,positions.dock-.34*cuts.h,positions.dock-.06*cuts.h)*(1-span(p,.883,.947));
    fieldView.style.setProperty('--veil',veil);
    const mobileX=69.6+9.4*span(f,0,36)-12*span(f,41,76)-13*span(f,134,163)+13*span(f,185,217)-16*span(f,255,274);
    const followHub=span(f,72,99)*(1-span(f,130,161));
    fieldFrame.style.setProperty('--focus',mix(mobileX,81,followHub).toFixed(3)+'%');
  }
  // The two planes always cover the viewport. The light of the gate
  // carries into the practical orange sources in the station.
  const wipe=!reduce.matches&&p<1&&dissolve>0;
  const flash=span(p,.941,.971)*(1-span(p,.971,.997));
  if(narrow.matches){
    fieldView.style.setProperty('--fullHeight',reduce.matches?0:Math.max(1-span(y,positions.dock-.38*cuts.h,positions.dock),span(p,.864,.947)));
    battleStage.style.setProperty('--fullHeight',reduce.matches?0:1-span(dissolve,.26,1));
  }
  flare.style.opacity=reduce.matches?0:flash*.48;
  fieldView.style.visibility=p===1?'hidden':'visible';
  fieldView.inert=p>.935||(reduce.matches?p<-.221:y<positions.dock-cuts.h*.265);
  front.style.visibility=dissolve===0?'hidden':'visible';
  front.inert=p<.982;
  front.style.opacity=dissolve;
  front.style.transform=wipe?'translate3d(0,'+((p-1)*length).toFixed(2)+'px,0)':'';
  battleStage.style.setProperty('--afterglow',reduce.matches?0:flash.toFixed(4));
  battleStage.style.setProperty('--veil',reduce.matches?1:span(dissolve,.33,.97));
  battleStage.style.setProperty('--gateZoom',reduce.matches?1:padStyle(1+(1-dissolve)*.135));
}

// The location names belong to the three promotional shots. Keep the
// objectives independent of any one map's team size or score limit.
const modes=[
  {title:'团队死斗',place:'九号站台',symbol:'duel',rule:'每淘汰一人，队伍得 1 分。'},
  {title:'征服',place:'海港',symbol:'sector',rule:'守住的据点越多，得分越快。'},
  {title:'热点争夺',place:'涡轮大厅',symbol:'zone',rule:'热点每分钟转移，守住一秒得一分。'}
];
const modeMenu=$('#modes'), modeTitle=$('.modeBeat'), battleClips=all('.combatShot');
const battleVideos=all('.battlePlates video');
modeMenu.innerHTML=modes.map(({title,symbol})=>'<button type="button">'+icon(symbol)+'<b>'+title+'</b></button>').join('');
let activeMode=-1,chosenByHand=false,modeEntrance=null,stageTimer=0;
function setMode(i,manual=true,compact=false){
  if(manual)chosenByHand=true;
  i=cycle(i,modes.length);
  if(manual&&!reduce.matches){
    pausedAtPlate=null;
    const view=battleVideos[i];
    rollingCues.delete(view);
    if(view.src&&view.currentTime>.01)view.currentTime=0;
    if(i===activeMode){
      battleStage.classList.remove('inPlay');
      if(view===inFront&&view.paused&&!panel.open&&!document.hidden)view.play().catch(()=>{});
    }
  }
  if(i===activeMode)return;
  const {title,place,rule}=modes[i];
  clearTimeout(stageTimer);
  // An accelerated scroll enters during the action. Let the small label
  // carry that edit immediately. A late entrance animation would cover the
  // second actor and then disappear in one frame at the end of its fill.
  modeEntrance?.cancel();
  battleStage.classList.toggle('inPlay',compact);
  $('.modeLine b',battleStage).textContent=title;
  $('.modeLine span',battleStage).textContent=place;
  $('.establishing',modeTitle).textContent=place;
  $('#modeTitle').textContent=title;
  $('.objective p',battleStage).textContent=rule;
  all('button',modeMenu).forEach((node,k)=>node.setAttribute('aria-pressed',String(i===k)));
  battleClips.forEach((el,k)=>{
    el.classList.toggle('tail',k===activeMode&&!reduce.matches);
    el.classList.toggle('chosen',i===k);
  });
  if(activeMode!==-1&&!reduce.matches&&!compact){
    modeEntrance=modeTitle.animate([{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'none'}],
      {duration:268,easing:'cubic-bezier(.23,.74,.17,1)'});
  }
  if(activeMode!==-1)requestPaint();
  if(activeMode!==-1&&cast.classList.contains('inStudio'))wear([0,4,5][i],true);
  activeMode=i;
}
all('button',modeMenu).forEach((b,i)=>b.onclick=()=>setMode(i));
setMode(0,false);
swipe(battleStage,dir=>setMode(activeMode+dir));
let inFront=null,cutTail=0,arenaMotion=null,pausedAtPlate=null;
function pausePlate(){
  if(!inFront)return;
  pausedAtPlate={video:inFront,y:scrollY};
  inFront.pause();
  syncArenaSound();
}
const rollingCues=new Map();
// At 120/240 Hz a single rounded CSS pixel can arrive within a fraction
// of a millisecond. Measure net travel, including small reversals, instead.
function rollingForward(y,now,h){
  const samples=arenaMotion;
  if(!samples||now-samples[samples.length-1].now>160){
    arenaMotion=[{y,now}];
    return false;
  }
  while(samples.length>1&&now-samples[1].now>88)samples.shift();
  const {y:start,now:at}=samples[0];
  if(now!==samples[samples.length-1].now)samples.push({y,now});
  return (y-start)*1000>h*Math.max(47,now-at)*.37;
}
// Decoded ambience is opt-in, with one active room at a time. The video is
// still the clock, including on a loop or when moving back from the studio.
const arenaBeds=new Map();
function syncArenaSound(){
  const live=(soundOn&&!reduce.matches&&!panel.open&&!document.hidden&&
    inFront&&!inFront.paused&&!inFront.seeking&&inFront.readyState>=3)?inFront:null;
  for(const [v,a] of arenaBeds)if(v!==live&&!a.paused)a.pause();
  if(!live)return;
  let bed=arenaBeds.get(live);
  if(!bed){
    bed=new Audio('assets/'+live.dataset.src+'-amb.mp3');
    bed.volume=live===battleVideos[1]?.344:.292;
    arenaBeds.set(live,bed);
  }
  if(Math.abs(bed.currentTime-live.currentTime)>.072)bed.currentTime=live.currentTime;
  if(bed.paused&&!bed.ended&&!bed.blocked){
    bed.play().catch(e=>{if(e.name!=='AbortError')bed.blocked=true});
  }
}
// Move the opening credit out of the way before a second performer
// enters the left third. A loop stays clear until another mode is chosen.
const modeIntroSeconds=[1.20,1.23,.82];
function clearStage(video){
  if(video!==battleVideos[activeMode]||video.seeking||video.readyState<2||
     battleStage.classList.contains('inPlay')||video.error)return;
  // timeupdate alone can be a quarter second late. Check the media clock
  // once more at the planned exit, and recheck if decoding stalled.
  clearTimeout(stageTimer);
  const remain=modeIntroSeconds[activeMode]-video.currentTime;
  if(remain<=.002)battleStage.classList.add('inPlay');
  else if(!video.paused)stageTimer=setTimeout(()=>clearStage(video),Math.max(24,remain*1000));
}
for(const video of battleVideos){
  for(const type of ['timeupdate','seeked','playing'])video.addEventListener(type,()=>clearStage(video));
  video.addEventListener('error',()=>{if(video===battleVideos[activeMode])battleStage.classList.remove('inPlay')});
  // A resolved play() promise is not a reliable description of the visible
  // plate. A pause, a mode change or a seek can happen before that promise.
  const reveal=()=>{if(video.readyState>=2)video.classList.add('ready')};
  for(const type of ['loadeddata','playing','seeked'])video.addEventListener(type,reveal);
  for(const type of ['error','emptied'])video.addEventListener(type,()=>video.classList.remove('ready'));
  video.addEventListener('error',()=>{
    if(video.dataset.view!=='portrait'||video.dataset.useWide)return;
    video.dataset.useWide='1';
    const i=battleVideos.indexOf(video);
    const print=battleClips[i].firstElementChild;
    print.src=print.getAttribute('src').replace('-tall.webp','.webp');
    print.style.objectPosition='';
    loadMode(i);
    if(video===inFront&&video.paused&&!panel.open&&!document.hidden&&!reduce.matches)
      video.play().catch(()=>{});
  });
  for(const type of ['playing','pause','timeupdate','waiting','seeking','seeked']){
    video.addEventListener(type,()=>{if(video===inFront)syncArenaSound()});
  }
}
function loadMode(i){
  const shot=battleVideos[i];
  const tall=cuts.lineup?.portrait&&!shot.dataset.useWide;
  const view=tall?'portrait':'wide';
  if(!shot.src||shot.dataset.view!==view){
    // Device rotation can change the negative. Carry the time through
    // the switch, including during the live transition to the turntable.
    const time=shot.currentTime,playing=shot===inFront&&!shot.paused;
    shot.classList.remove('ready');
    shot.dataset.view=view;
    shot.preload='auto';
    shot.src='assets/'+shot.dataset.src+(tall?'-tall':'')+'.mp4';
    if(time>.001)shot.currentTime=time;
    if(playing)shot.play().catch(()=>{});
  }
  return shot;
}
// Give a continuous wheel or touch pass an active first beat. Only seek
// the *next*, still-hidden film, never scrub or retime a visible player.
function preRoll(next,fast,now){
  const shot=loadMode(next);
  if(!shot.paused||battleClips[next].classList.contains('tail')||shot.error)return;
  if(rollingCues.has(shot)){
    if(fast)rollingCues.set(shot,now);
    else if(now-rollingCues.get(shot)>480){
      rollingCues.delete(shot);
      shot.currentTime=0;
    }
    return;
  }
  if(!fast||shot.currentTime>.012)return;
  const at=[0,33,54][next]/60;
  if(!at)return;
  shot.currentTime=at;
  rollingCues.set(shot,now);
}
// The outgoing strip stops contributing at the last opacity key. Let the
// browser release its decoder immediately, even before the cleanup timer
// removes the layer. Keeping it playing under a fully opaque strip wastes
// several hardware frames on each cut.
battleClips.forEach((el,i)=>el.addEventListener('transitionend',event=>{
  if(event.target!==el||event.propertyName!=='opacity'||i!==activeMode||
      inFront!==battleVideos[i]||!el.classList.contains('chosen'))return;
  battleVideos.forEach((v,j)=>{
    if(i!==j&&!v.paused&&battleClips[j].classList.contains('tail'))v.pause();
  });
}));
function trimModes(){
  battleVideos.forEach((shot,k)=>{
    if(shot!==inFront){
      shot.pause();
      if(!inFront)rollingCues.delete(shot);
      if(!rollingCues.has(shot)&&k!==activeMode&&shot.readyState>=2&&shot.currentTime>.015)shot.currentTime=0;
    }
    battleClips[k].classList.remove('tail');
  });
}
// Start the clock only once the gate has exposed the plate. A paused
// frame can be primed earlier, but a hidden loop loses its opening frames
// and plays the next room's sound over the previous scene.
function arenaEntry(){return positions.dock+positions.harbor*.958}
function paintFront(y){
  const f=positions.league, h=positions.arena;
  const end=positions.lastMode, fraction=clamp((y-f)/Math.max(1,end-f));
  // Keep direct selections until the player returns through the gate. Normal
  // scrolling always plays three distinct beats, in either direction.
  if(y<f-.46*h)chosenByHand=false;
  const releaseAt=reduce.matches?f+h:mix(end,cuts.models,.546);
  const enabled=!reduce.matches&&!panel.open&&!document.hidden;
  const entry=arenaEntry();
  // Keep the plate and titles on the same layers until completely offscreen.
  // Rebuilding them just as the last gate frame dissolves can stall that edit.
  front.classList.toggle('staged',!reduce.matches&&y>f-.91*h&&y<cuts.models+.08*h);
  const visible=enabled&&y>=entry&&y<releaseAt;
  const now=performance.now();
  const riding=visible&&!tour&&!chosenByHand&&!scrollAnim;
  if(!riding)arenaMotion=null;
  const fast=riding&&rollingForward(y,now,h);
  const change=!reduce.matches&&y>f-.46*h&&y<=end+h*.12&&!chosenByHand;
  const next=change?(fraction>=.665?2:fraction>=.34?1:0):activeMode;
  const video=visible?loadMode(next):null;
  let compact=false;
  if(video&&rollingCues.has(video)){
    compact=riding&&now-rollingCues.get(video)<=480;
    if(!compact)video.currentTime=0;
    rollingCues.delete(video);
  }
  if(next!==activeMode)setMode(next,false,compact);
  if(enabled&&!navigator.connection?.saveData){
    // Pre-decode the first exposure before the gate fills the screen.
    if(y>f-1.66*h&&y<entry)loadMode(0);
    if(visible&&!chosenByHand&&activeMode<2&&fraction>(activeMode?.38:.033))preRoll(activeMode+1,fast,now);
    if(visible&&activeMode>0&&fraction<.84)loadMode(activeMode-1);
  }
  // A cut during a loop must never pair the last close-up with the first
  // wide pose. Hold the final exposure until the viewer returns to the
  // arena. Direct visitors can still watch the same mode on repeat.
  let restart=false;
  if(pausedAtPlate&&(tour||reduce.matches||Math.abs(y-pausedAtPlate.y)>1.5||
       (video&&pausedAtPlate.video!==video))){
    restart=pausedAtPlate.video===video&&video.paused;
    pausedAtPlate=null;
  }
  if(video){
    const repeat=!pausedAtPlate&&y<=end&&(!tour||chosenByHand);
    if(video.loop!==repeat){
      restart=restart||(repeat&&video.ended);
      video.loop=repeat;
    }
  }
  if(inFront===video){
    if(restart)video.play().catch(()=>{});
    return;
  }
  const previous=inFront;
  inFront=video;
  syncArenaSound();
  clearTimeout(cutTail);
  if(!video){trimModes();return}
  if(previous){
    // A short photographic dissolve. Only the two frames at this edit may run.
    for(const v of battleVideos)if(v!==video&&v!==previous)v.pause();
    cutTail=setTimeout(trimModes,185);
  }else trimModes();
  if(!pausedAtPlate&&(!video.ended||video.loop))video.play().catch(()=>{});
}
