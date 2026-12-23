function cycle(n,len){return (n%len+len)%len}
const edition=$('.edition'), sculpture=$('.sculpture'), table=$('.turntable');
const angleButtons=all('.angles button'), pictures=angleButtons.map(b=>Number(b.dataset.angle));
const printStill=$('img',table);
const detailLayer=$('.collectorScene'),detailVideo=$('video',detailLayer);
const artTrack=new FrameTrack(detailVideo,'pearlescent',84,()=>{detailLayer.style.opacity=0;requestPaint()});
let pushFrame=0, layerOpacity=0, printSize=null;
const editionFoot=$('.editionFoot'), editionHeader=$('.editionHeader');
// Compensate for the shorter side of a portrait viewport at oblique angles.
function collectorFit(frame) {
  const turn=Math.abs(Math.sin(frame*Math.PI/36));
  const portrait=narrow.matches&&innerHeight>=innerWidth;
  return 1-.126*turn+(portrait ? .179*span(turn,.45,1) : 0);
}
function measureArt(){
  const width=edition.clientWidth,h=edition.firstElementChild.offsetHeight;
  printSize={top:sculpture.offsetTop+table.offsetTop,width,raw:table.offsetWidth,mid:h*.47,
    goal:Math.max(width*1.077,h*1.86),roll:parseFloat(getComputedStyle(table).rotate)||0};
}
function showArt(pos,frame){
  const near=1-span(Math.abs(cycle(frame-128+72,144)-72),2,13);
  const inactive=reduce.matches||artTrack.failed||!manual||pos<-.4||pos>.92;
  const amount=manual?.art?near:0;
  const want=inactive?0:amount;
  if(inactive){
    pushFrame=0;
    layerOpacity=0;
    detailLayer.style.opacity=0;
    editionFoot.style.setProperty('--close',0);
    editionHeader.style.opacity=1;
    return;
  }
  if(want===0&&layerOpacity===0&&pushFrame===0)return;
  if(!printSize)measureArt();
  const {top,width,raw,mid,goal,roll}=printSize;
  const glide=(from,to,delta,speed)=>Math.abs(from-to)<delta?to:mix(from,to,approach(speed,true));
  pushFrame=glide(pushFrame,amount*83,.204,.094);
  layerOpacity=glide(layerOpacity,want,.004,.195);
  if(pushFrame!==amount*83||layerOpacity!==want)requestPaint();
  const p=pushFrame/83;
  const detent=collectorFit(128);
  const factor=mix(raw*detent,goal,span(p,0,.729))/width;
  const center=mix(top,mid,span(p,0,.417));
  detailVideo.style.transform='translateY(-50%) translateY('+center.toFixed(1)+'px) rotate('+(roll*(1-span(p,0,.853))).toFixed(2)+'deg) scale('+factor.toFixed(4)+')';
  if(layerOpacity>0)artTrack.frame(pushFrame);
  detailLayer.style.opacity=layerOpacity.toFixed(3);
  editionFoot.style.setProperty('--close',(layerOpacity*span(p,.103,.47)).toFixed(3));
  editionHeader.style.opacity=String(1-layerOpacity*span(p,.024,.236));
}
const turnTrack=new FrameTrack($('video',table),'printstream',144,frame=>{
  const a=closestAngle(frame);
  if(!printStill.src.endsWith('edition-'+a+'.webp'))printStill.src=img('edition-'+a);
});
function closestAngle(frame){
  const gap=f=>Math.abs(cycle(frame-f+72,144)-72);
  return pictures.reduce((best,f)=>gap(best)<gap(f)?best:f);
}
let dragging=null, manual=null, spinNow=13, zoomNow=1, lastSpinFrame=-1;
function setPose(angle,scale=1,art=false){
  manual={angle,scale,lockAt:scrollY,art};
  requestPaint();
}
function indexPose(index){
  const target=pictures[index];
  setPose(spinNow + cycle(target-spinNow+72,144)-72,index===3&&(reduce.matches||artTrack.failed)?1.68:1,index===3);
}
angleButtons.forEach((el,index)=>el.onclick=()=>indexPose(index));
sculpture.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0)return;
  dragging={x:e.clientX,start:spinNow};
  sculpture.setPointerCapture(e.pointerId);
});
sculpture.addEventListener('pointermove',e=>{
  if(!dragging||!sculpture.hasPointerCapture(e.pointerId))return;
  setPose(dragging.start+(e.clientX-dragging.x)*144/Math.max(390,sculpture.clientWidth*.81));
});
sculpture.addEventListener('lostpointercapture',()=>{dragging=null});
sculpture.addEventListener('keydown',e=>{
  if(e.key==='Home'||e.key==='End'){
    e.preventDefault();
    indexPose(e.key==='Home'?0:2);
  }else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
    e.preventDefault();
    setPose((manual?.angle??spinNow)+(e.key==='ArrowRight'?4:-4));
  }
});
function paintEdition(y){
  const h=positions.paper;
  const pos=(y-positions.ink)/h;
  // The page is a single spread. Only a drag, key press or angle button
  // ever requests a video. Moving down leaves the chosen view intact.
  if(manual&&(pos<-.094||pos>=.96||Math.abs(y-manual.lockAt)>.94*h))manual=null;
  if(pos < -1.1||pos>1.1)return;
  if(!manual&&lastSpinFrame===13&&!table.classList.contains('inspecting'))return;
  const angle=manual?manual.angle:13,scale=manual?manual.scale:1;
  const blend=(!manual||dragging||reduce.matches)?1:approach(.235,true);
  spinNow=mix(spinNow,angle,blend);
  zoomNow=mix(zoomNow,scale,blend);
  if(Math.abs(spinNow-angle)<.074)spinNow=angle;
  if(Math.abs(zoomNow-scale)<.001)zoomNow=scale;
  if(spinNow!==angle||zoomNow!==scale)requestPaint();
  const frame=cycle(Math.round(spinNow),144);
  const maxZoom=narrow.matches?1.63:2.16;
  const offset=narrow.matches&&innerHeight>=innerWidth?-3.8*(1-span(Math.abs(Math.sin(frame*Math.PI/72)),.01,.7)):0;
  table.style.transform='translateX('+offset.toFixed(3)+'vw) scale('+(Math.min(zoomNow,maxZoom)*collectorFit(frame)).toFixed(4)+')';
  showArt(pos,frame);
  if(lastSpinFrame===frame&&!!manual===table.classList.contains('inspecting'))return;
  lastSpinFrame=frame;
  table.classList.toggle('inspecting',!!manual);
  if(manual)turnTrack.frame(frame);
  else{
    turnTrack.el.classList.remove('ready');
    if(printStill.getAttribute('src')!==img('edition-13'))printStill.src=img('edition-13');
  }
  const closest=closestAngle(frame);
  angleButtons.forEach((b,i)=>b.setAttribute('aria-pressed',String(closest===pictures[i])));
  sculpture.setAttribute('aria-valuenow',Math.round(frame*2.5));
  sculpture.setAttribute('aria-valuetext',Math.round(frame*2.5)+' 度');
}

// The four shots are the same four outfits aboard the lift and in the group still.
// The first four indices preserve older local squads.
const memberCodes=['03','20','16','02','04','11','22','21'];
const portrait = n => '<img class="face face'+n+'" alt="" src="'+img('cast-'+memberCodes[n-1])+'" loading="lazy">';
const perks=[
  ['credit','双人集结','信用点 × 5,000'],
  ['xp-ultimate','三人同行','高级武器经验卡 × 10'],
  ['pass-advanced','全员到齐','进阶通行证'],
  ['xp-advanced','四人同行','中级武器经验卡 × 20']
];
$('#perks').innerHTML=perks.map(([id,name,item])=>'<div class="perk">'+prizePic(id)+'<b>'+name+'</b><small>'+item+'</small></div>').join('');
function drawSquad(){
  const me=state.me,leader=me?.leader,request=reservationUI.incoming();
  const preview=request?.preview,info=preview?.name?preview:null;
  const players=info?emptySquad():state.members;
  if(info)players[0]={name:info.name,avatar:info.avatar};
  const count=info?.size??players.filter(m=>m.name).length;
  const full=count>=4,open=state.campaign?.phase==='open';
  const canShare=!!(leader&&me.shareToken&&open&&!full);
  const fallback=$('#ixShareURL');
  if(!canShare||!fallback.value.endsWith('#invite='+me.shareToken)){
    fallback.hidden=true;fallback.value='';
  }
  $('#size').textContent=request&&!info?'—':count;
  $('#slots').innerHTML=players.map((m,i)=>'<i class="'+(i<count?'full':'')+'"></i>').join('');
  // Keep mounted portraits stable when a public count or another seat changes.
  const row=$('#members');
  players.forEach(({name,avatar,self},i)=>{
    const key=JSON.stringify([name,avatar,self,canShare,open,!!info&&i<count]);
    const existing=row.children[i];
    if(existing?.dataset.slot===key)return;
    const holder=document.createElement('template');
    holder.innerHTML=card();
    const el=holder.content.firstElementChild;
    el.dataset.slot=key;
    if(existing){
      if(row.closest('.assemble.in'))el.classList.add('updated');
      existing.replaceWith(el);
    }else row.append(el);
    function card(){
      if(name)return '<button class="member" '+(self&&open?'':'disabled')+'><figure>'+portrait(avatar)+'</figure><span class="slotTop"><b>'+pad(i+1)+'</b><em>'+(i?'队员':'队长')+'</em></span><span class="identity"><strong></strong><small>'+(self?'YOU':'PLAYER '+pad(i+1))+'</small></span></button>';
      const filled=info&&i<count;
      const caption=filled?'已入队':!i?'队长席':'队员席';
      return '<button class="member empty" '+(canShare?'aria-label="复制小队链接"':'disabled')+'><figure aria-hidden="true">'+portrait(i+1)+'</figure><b class="ixSeat">'+pad(i+1)+'</b><span>'+(canShare?icon('plus'):'')+caption+'</span></button>';
    }
    const label=$('strong',el);
    if(label)label.textContent=name;
    el.onclick=label?()=>member(i):reservationUI.share;
  });
  const main=$('#teamAction'),secondary=$('#invite');
  const title=$('#squadTitle'),line=$('.squadCopy p'),note=$('.localNote');
  title.textContent=request?'小队邀请':'公测小队';
  secondary.hidden=!request&&!me?.squadId;
  secondary.textContent=request?'暂不加入':leader?'解散小队':'退出小队';
  secondary.onclick=request?reservationUI.dismissInvite:()=>reservationUI.confirmExit(leader?'disband':'leave');
  note.textContent='每人限加入一支小队';
  main.hidden=false;
  if(request){
    line.textContent=info?info.name+' 邀请你加入公测小队。':preview?.error?'邀请信息暂时无法加载。':request.signedIn?'正在读取小队信息…':'登录官网账号，查看队长发来的邀请。';
    note.textContent=full?'小队已满，暂时无法加入':info?'当前账号　'+me.gameId:'';
    const label=!request.signedIn?'登录或注册':preview?.error||full?'重新查看':!info?'查看邀请':state.player?'接受邀请':'预约并加入';
    main.innerHTML=label+arrow;
    main.onclick=reservationUI.accept;
  }else if(!me?.squadId){
    line.textContent='创建小队，把链接分享给三位好友。';
    main.innerHTML=(state.player?'创建小队':'预约并组队')+arrow;
    main.onclick=()=>reservationUI.register(true);
  }else{
    line.textContent=full?'四人到齐，拍张合影吧。':leader?'还差 '+(4-count)+' 人，就能拍小队合影了。':'四人到齐后，即可拍摄小队合影。';
    note.textContent=canShare?'可将同一链接发给多位好友':'';
    main.innerHTML=canShare?'分享链接'+icon('copy'):'更换形象'+arrow;
    main.onclick=canShare?reservationUI.share:()=>member(state.members.findIndex(m=>m.self));
  }
  if(!open&&state.campaign){
    main.hidden=true;secondary.hidden=!request;
    note.textContent={paused:'预约已暂停',draft:'预约即将开放',frozen:'小队名单已锁定'}[state.campaign.phase]||'';
  }
  updateEnsemble();
}
