// The runners share the studio's skeleton. Use eye positions measured on
// their film and idle poses, so the focus stays on the same face on
// both sides. Playback stays live while the background fades.
function measureLineup(relative){
  const w=cuts.w,h=positions.arena;
  const height=h*(1-Number(getComputedStyle(plates).getPropertyValue('--crop')||0));
  const pw=Math.max(w,height*16/9),ph=pw*9/16;
  const narrowShot=narrow.matches&&w<h;
  // The two renders share the world-space rail. Their lenses and eye
  // coordinates differ, even though their skeletal poses are identical.
  const portrait=w<=height*.964;
  const aim=narrowShot?[.484,.54,.51]:[.683,.683,.683];
  const lens=leadActors.map(({center:[x,y],negative:[fw,fh]},i)=>{
    const left=within(aim[i]*w-x*pw,w-pw,0);
    // Keep the crown of the jump and the floor contact inside a 2.1:1
    // window, with the navigation and the mode switch still visible.
    const top=within([.404,.448,.476][i]*height-y*ph,height-ph,0);
    const u=pw>w+.5?left/(w-pw):.66,v=ph>height+.5?top/(height-ph):.5;
    battleClips[i].style.setProperty('--framing',(u*100).toFixed(3)+'% '+(v*100).toFixed(3)+'%');
    const unit=Math.max(w/fw,height/fh);
    const print=battleClips[i].firstElementChild;
    const narrow=portrait&&!battleVideos[i].dataset.useWide;
    const path='assets/'+['arena-team','arena-dom','arena-zone'][i]+(narrow?'-tall':'')+'.webp';
    if(print.getAttribute('src')!==path)print.src=path;
    print.style.objectPosition=narrow?'50% 50%':'';
    return {left,top,phoneWidth:fw*unit,phoneHeight:fh*unit};
  });
  const model=relative(figure,cuts.models),base=relative(stand,cuts.models);
  const fit=model.h>0?Math.min(model.h,1.38*model.w):0;
  cuts.lineup={w,h,height,pw,ph,narrowShot,lens,model,base,fit,portrait};
}
let nextExposure=null,shownFrame=null;
function stopLineup(){
  if(nextExposure?.fallback)cancelAnimationFrame(nextExposure.id);
  else if(nextExposure)nextExposure.video.cancelVideoFrameCallback(nextExposure.id);
  nextExposure=shownFrame=null;
}
function registerLineup(p,stamp){
  const {w,h,height,narrowShot,lens,model,base,fit}=cuts.lineup;
  const {film,code,fps,vertical}=leadActors[activeMode];
  const video=battleVideos[activeMode];
  const live=video.classList.contains('ready')&&!video.error;
  const followVideo=live&&!video.paused&&shownFrame?.video===video&&Math.abs(video.currentTime-shownFrame.time)<.105;
  const time=live?(stamp??(followVideo?shownFrame.time:video.currentTime)):0;
  const frame=within(followVideo||stamp!=null?Math.round(time*fps):Math.floor(time*fps+.0005),0,film.length-1);
  const lensNow=lens[activeMode];
  const cropped=live?video.dataset.view==='portrait':cuts.lineup.portrait&&!video.dataset.useWide;
  const mark=i=>(cropped&&i<3?vertical:film)[frame][i]*.00001;
  const pw=cropped?lensNow.phoneWidth:cuts.lineup.pw;
  const ph=cropped?lensNow.phoneHeight:cuts.lineup.ph;
  const x=(cropped?(w-pw)*.5:lensNow.left)+mark(0)*pw;
  const y=(cropped?(height-ph)*.5:lensNow.top)+mark(1)*ph;
  const push=span(p,.034,.433),fill=span(p,.021,.238);
  const focusX=w*(narrowShot?.518:.674),focusY=h*(narrowShot?.398:.371);
  const tilt=[.05,.058,-.049][activeMode]*push;
  const cs=Math.cos(tilt),sn=Math.sin(tilt);
  const area=mix(height,h,fill);
  // Fit the inverse-rotated viewport in the original video frame. Clamp
  // the movement on both axes to prevent revealing an unpainted edge.
  const zoom=Math.max(1+push*(narrowShot?.495:.645)+(h/height-1)*fill,
    (cs*w+Math.abs(sn)*area)/w,(cs*area+Math.abs(sn)*w)/height);
  const destX=mix(x,focusX,push),destY=mix(y,focusY,push);
  const tx=within(cs*destX+sn*destY-zoom*x,cs*w+Math.max(0,sn*area)-zoom*w,Math.min(0,sn*area));
  const ty=within(cs*destY-sn*destX-zoom*y,cs*area+Math.max(0,-sn*w)-zoom*height,Math.min(0,-sn*w));
  plates.style.transform='rotate('+tilt.toFixed(5)+'rad) translate3d('+tx.toFixed(2)+'px,'+ty.toFixed(2)+'px,0) scale('+zoom.toFixed(5)+')';
  const alive=cast.classList.contains('inStudio')&&fit&&model.w&&!rigState.full;
  const matched=alive&&code===outfits[actorIndex][0]&&!rigState.failed&&rigState.z===0;
  if(alive){
    const release=span(p,narrowShot?.516:.472,.892),follow=1-release;
    const txEye=cs*(x*zoom+tx)-sn*(y*zoom+ty),tyEye=sn*(x*zoom+tx)+cs*(y*zoom+ty);
    // The studio frame and the roll of the racing camera separate gently
    // after the light has crossed the face. Leave a hand-rotated view intact.
    const roll=matched?tilt*follow:0;
    const mag=mix(matched?mark(2)*pw*zoom/(fit*.3595):1.72,1,release);
    const ax=model.l+model.w*.5-base.l,ay=model.t+model.h*.32-base.t;
    const dx=mix(txEye-base.l,ax,release)-mag*(ax*Math.cos(roll)-ay*Math.sin(roll));
    const dy=mix(tyEye-base.t,ay,release)-mag*(ax*Math.sin(roll)+ay*Math.cos(roll));
    const glance=span(p,.525,.687)*(1-span(p,.687,.912));
    rigState.entrance=matched?-.31*glance:.63*follow;
    // Let the forearms settle while the camera eases out. At the handoff
    // both pictures still show the exact pose from the film.
    const settle=[span(p,.466,.659),span(p,.478,.691),span(p,.486,.717)];
    const stride=matched&&p<.892?{code,frame,relax:release,settle,x:mark(3),y:mark(4),inverse:mark(5)}:null;
    if(stride?.frame!==rigState.stride?.frame||stride?.code!==rigState.stride?.code||
       (stride&&video.paused&&!release&&settle[0]!==rigState.stride?.settle?.[0]))rigState.strideDirty=true;
    rigState.stride=stride;
    stand.style.transform='translate3d('+dx.toFixed(2)+'px,'+dy.toFixed(2)+'px,0) rotate('+roll.toFixed(5)+'rad) scale('+mag.toFixed(4)+')';
    if(stride&&rigState.strideDirty&&rigState.renderer&&rigState.loaded===code){
      // The native player is presenting this frame now. Submit the matching
      // pose in the same update instead of following one frame behind.
      cancelAnimationFrame(rigState.raf);
      drawActor(performance.now());
    }else if(!stride||release||rigState.strideDirty)queueActor();
  }
  schedulePose();
}
function schedulePose(){
  const video=battleVideos[activeMode],p=cuts.lastRack;
  if(!(p>.005&&p<.67)||nextExposure||video.paused||document.hidden||reduce.matches)return;
  const fallback=!video.requestVideoFrameCallback;
  const update=(_,meta)=>{
    nextExposure=null;
    if(video!==battleVideos[activeMode]||!(cuts.lastRack>.005&&cuts.lastRack<.67)||reduce.matches)return;
    const time=meta?.mediaTime??video.currentTime;
    const fps=leadActors[activeMode].fps;
    if(fallback&&shownFrame?.video===video&&Math.floor(shownFrame.time*fps)===Math.floor(time*fps)){
      schedulePose();
      return;
    }
    shownFrame={video,time};
    registerLineup(cuts.lastRack,time);
  };
  const id=fallback?requestAnimationFrame(update):video.requestVideoFrameCallback(update);
  nextExposure={id,video,fallback};
}
for(const video of battleVideos){
  video.addEventListener('playing',schedulePose);
  for(const type of ['seeked','error','loadeddata','ended'])video.addEventListener(type,()=>{
    if(video===battleVideos[activeMode]&&cuts.lastRack>0&&cuts.lastRack<.67)
      registerLineup(cuts.lastRack,video.currentTime);
  });
  video.addEventListener('pause',()=>{if(nextExposure?.video===video)stopLineup()});
}
