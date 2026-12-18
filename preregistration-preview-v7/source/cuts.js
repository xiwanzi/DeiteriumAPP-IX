// The last pose of the freight lift is the first pose of the Fogport dolly.
// End the river dolly by matching its last exposure to the fishing photograph.
const shaft=$('.freight'), cabin=$('.cabin'), bank=$('.waterfront'), gateView=$('.waterGate');
const carFilm=$('video',cabin),waterFilm=$('video',gateView);
const city=$('#city'), postcard=album.children[1];
const carTrack=new FrameTrack(carFilm,'transfer',54,()=>shaft.classList.add('noFilm'));
const streamTrack=new FrameTrack(waterFilm,'canal',168,()=>bank.classList.add('noFilm'));
const cuts={};
const riverType=document.createElement('div');
riverType.className='cardInk';
riverType.setAttribute('aria-hidden','true');
riverType.append($('.storyCopy',postcard).cloneNode(true));
gateView.append(riverType);
const DOCK_LEAD=.475;
const liftPoster=$('img',cabin),riverPoster=$('img',gateView);
function stagePoster(cover,name){
  const path=img(name);
  if(cover.getAttribute('src')!==path)cover.src=path;
}
function measureCuts(){
  const h=cabin.offsetHeight||positions.space;
  const w=document.documentElement.clientWidth;
  const tall=w/h<=.582;
  if(cuts.tall!==tall){
    cuts.tall=tall;
    shaft.classList.remove('noFilm');
    carTrack.switchSource(tall?'lift-tall':'transfer');
    stagePoster(liftPoster,tall?'lift-tall':'transfer');
  }
  const portraitWater=w/h<=9/16;
  if(cuts.portraitWater!==portraitWater){
    cuts.portraitWater=portraitWater;
    bank.classList.remove('noFilm');
    gateView.classList.toggle('riverPortrait',portraitWater);
    streamTrack.switchSource(portraitWater?'canal-tall':'canal');
  }
  const portraitFlight=w/h<=.818;
  if(cuts.portraitFlight!==portraitFlight){
    cuts.portraitFlight=portraitFlight;
    liftTrack.switchSource(portraitFlight?'liftoff-tall':'liftoff');
    stagePoster($('img',liftoffStill),portraitFlight?'ignition-tall':'ignition');
    setLaunchPoster(liftTrack.pending);
  }
  const rel=(node,base=positions.city)=>{
    let x=0,y=0;
    for(let el=node;el;el=el.offsetParent){x+=el.offsetLeft;y+=el.offsetTop}
    return {l:x,t:y-base,w:node.offsetWidth,h:node.offsetHeight};
  };
  Object.assign(cuts,{h,w,card:rel(postcard), models:castPage.offsetTop, car:shaft.offsetTop, pier:positions.dock-h*DOCK_LEAD,
    river:bank.offsetTop, landing:positions.city-.746*h, full:Math.max(w,h*16/9)});
  const roll=Math.max(positions.media,positions.media+screening.offsetHeight-h*.975);
  Object.assign(cuts,{roll,lens:rel(liftoffStill,roll)});
  measureRelay(rel);
  measureShore(rel);
  measureLineup(rel);
  cuts.lastCabin=cuts.lastRiver=cuts.lastRack=cuts.lastScreen=null;
}
function paintShaft(y){
  const {h,car,pier}=cuts;
  const q=(y-positions.dock)/h;
  const p=reduce.matches||q>=0?2:y<car-h*1.82?-2:clamp((y-car)/(pier-car));
  const state=Math.abs(p)===2?p:y;
  if(state===cuts.lastCabin)return;
  cuts.lastCabin=state;
  if(Math.abs(p)===2){
    shaft.style.visibility='hidden';
    fieldView.style.transform='none';
    fieldView.style.opacity='1';
    return;
  }
  const frame=p*53;
  stagePoster(liftPoster,p>.74&&!carTrack.failed?'pier':cuts.tall?'lift-tall':'transfer');
  carTrack.frame(frame);
  const join=span(q,-DOCK_LEAD-.043,-DOCK_LEAD+.064);
  const reveal=span(y,car-h*.76,car-h*.23);
  const crop=mix(50,69.6,span(frame,15,50));
  const aperture=cuts.tall?1:mix(Math.min(1,1.117*cuts.w/h),1,span(frame,11,30));
  cabin.style.setProperty('--iris',(aperture*100).toFixed(3)+'%');
  shaft.style.visibility=join===1?'hidden':'visible';
  cabin.style.setProperty('--sight',crop.toFixed(2)+'%');
  cabin.style.setProperty('--shutter',((1-reveal)*.71).toFixed(3));
  cabin.style.opacity=(1-join).toFixed(4);
  const cue=carTrack.running&&!tour?1:1-span(p,.129,.45);
  cabin.style.setProperty('--signal',cue.toFixed(3));
  fieldView.style.transform=q>-.65?'translate3d(0,'+(q*h).toFixed(2)+'px,0)':'none';
  fieldView.style.opacity=q<-.61?'0':'1';
}
function paintWater(y){
  const {w,h,full,river,landing,card}=cuts;
  const finish=positions.city;
  const mark=reduce.matches||y>=finish?2:y<river-h*1.62?-2:clamp((y-river)/(landing-river));
  const state=Math.abs(mark)===2?mark:y;
  if(state===cuts.lastRiver)return;
  cuts.lastRiver=state;
  if(Math.abs(mark)===2){
    bank.style.visibility='hidden';
    city.style.transform='none';
    city.classList.remove('docking','arrived');
    return;
  }
  const frame=mark*166;
  stagePoster(riverPoster,mark<.43&&!streamTrack.failed?'bobber':'canal');
  streamTrack.frame(frame);
  const uncover=span(y,river-h*.78,river);
  const fold=span(y,landing,finish);
  const final=span(fold,.995,.9998);
  const shrink=fold>0&&fold<1;
  const l=card.l*fold, t=card.t*fold;
  const width=mix(w,card.w,fold),height=mix(h,card.h,fold);
  const zoom=1+.22*(1-uncover);
  const actual=zoom*Math.max(width,height*16/9);
  // The float, the leap on its left, and the pair on the right span
  // more than three phone widths. Anticipate the splash before tracking
  // back along the line, easing the pan out on wider screens.
  const aim=.498+.042*span(frame,0,17)-.247*span(frame,17,32)
    +.251*span(frame,32,51)-.044*span(frame,51,71)
    +.274*span(frame,66,96)-.094*span(frame,93,115)-.111*span(frame,110,168);
  // 0.592 is also the final lens center in streamphone.blend, measured
  // across the horizontal slack. The photograph has room on both sides.
  const gateCenter=.5+.092*span(frame,105,166);
  if(cuts.portraitWater){
    gateView.style.setProperty('--frameLeft',(gateCenter*((16/9)**2-1)*100).toFixed(5)+'%');
    gateView.style.setProperty('--riverLive',(1-span(frame,164.5,166)).toFixed(4));
  }
  const crop=cuts.portraitWater?gateCenter:.5+(aim-.5)/Math.max(.72,1-width/actual);
  const subject=mix(crop,.56,fold);
  const offX=l+(width-actual)*subject;
  const offY=t+(height-actual*.5625)*.5;
  const cue=streamTrack.running&&!tour?1:1-span(mark,.228,.414);
  bank.style.visibility=final===1?'hidden':'visible';
  if(shrink||y>=landing-.174*h){
    city.classList.add('docking');
    city.classList.toggle('arrived',fold>.893);
    city.style.transform='translate3d(0,'+(y-finish).toFixed(2)+'px,0)';
  }else{
    city.classList.remove('docking','arrived');
    city.style.transform='none';
  }
  gateView.style.clipPath=shrink?'inset('+[t,w-l-width,h-t-height,l].map(x=>x.toFixed(2)+'px').join(' ')+')':'none';
  gateView.style.opacity=String(1-final);
  riverType.style.opacity=String(span(fold,.77,.989));
  if(shrink){
    riverType.style.transform='translate3d('+l.toFixed(2)+'px,'+t.toFixed(2)+'px,0)';
    riverType.style.width=width.toFixed(2)+'px';
    riverType.style.height=height.toFixed(2)+'px';
  }
  gateView.style.setProperty('--surface',full.toFixed(3)+'px');
  gateView.style.setProperty('--panorama','translate3d('+offX.toFixed(2)+'px,'+offY.toFixed(2)+'px,0) scale('+(actual/full).toFixed(6)+')');
  gateView.style.setProperty('--shutter',((1-uncover)*.63).toFixed(3));
  gateView.style.setProperty('--signal',cue.toFixed(3));
}


// Match the character's pose across both renderers. Fade the set out of
// focus and let the studio contribute the same figure underneath.
const plates=$('.battlePlates');
function paintLineup(y){
  const begin=positions.lastMode, len=Math.max(1,cuts.models-begin);
  const p=reduce.matches?-1:clamp((y-begin)/len);
  if(p===cuts.lastRack)return;
  const was=cuts.lastRack;
  cuts.lastRack=p;
  if(p<=0||p>=1){
    if(front.classList.contains('leaving')||was===null||p===0){
      castPage.classList.remove('exposed');
      front.classList.remove('leaving');
      castPage.classList.remove('developing');
      plates.style.transform='';
      castPage.style.transform='';
      stand.style.transform='';
      castPage.style.removeProperty('--copy');
      if(y>=positions.league){front.style.transform='';front.style.opacity=1;front.inert=y>=cuts.models}
      stopLineup();
      rigState.stride=null;
      rigState.entrance=0;
      queueActor();
    }
    return;
  }
  const fade=span(p,.042,.224),crop=span(p,.301,.526), flash=span(p,.235,.39)*(1-span(p,.398,.556));
  const studio=cast.classList.contains('inStudio');
  front.classList.add('leaving');
  front.style.transform='translate3d(0,'+(y-begin).toFixed(1)+'px,0)';
  front.inert=fade>.72;
  front.style.setProperty('--out',(1-fade).toFixed(3));
  front.style.setProperty('--pop',flash.toFixed(3));
  front.style.opacity=(1-crop).toFixed(4);
  castPage.classList.add('developing');
  castPage.classList.toggle('exposed',p>.849);
  castPage.style.transform='translate3d(0,'+(y-cuts.models).toFixed(2)+'px,0)';
  castPage.style.setProperty('--copy',span(p,.612,.964).toFixed(4));
  if(studio&&p>.13&&!rigState.intersecting)studioActive(true);
  registerLineup(p);
}

// Carry the sixth projection from the rotating reel into a full-screen
// launch. Geometry is measured only on resize. Cards keep the previous
// index so a reverse scrub restores the user's chosen place in the reel.
const screening=$('#media'), projection=$('.launchFilm'), liftoffStill=$('.filmStill',entries[5]);
function paintProjection(y){
  const {h,w,roll,lens,portraitFlight}=cuts;
  const aspect=portraitFlight?9/16:16/9;
  const full=Math.max(w,h*aspect);
  const p=reduce.matches?-1:clamp((y-roll)/(positions.lift-roll));
  if(p===cuts.lastScreen)return;
  const prev=cuts.lastScreen;
  cuts.lastScreen=p;
  if(p<=0||p>=1){
    if(prev===null||screening.classList.contains('projecting')){
      for(const el of entries){
        el.style.removeProperty('--travel');
        el.style.removeProperty('opacity');
      }
      screening.classList.remove('projecting');
      deck.classList.remove('entering');
      screening.style.transform=deck.style.transform=deck.style.clipPath=deck.style.opacity='';
      if(!screening.classList.contains('threading'))screening.inert=false;
      deck.inert=false;
      projection.style.transform=projection.style.width=projection.style.height='';
    }
    return;
  }
  const align=span(p,.036,.331), vanish=span(p,.27,.475), fill=span(p,.333,.83);
  const dist=Number(entries[5].dataset.slot);
  const path=(dist>3?dist-entries.length:dist)*align;
  screening.classList.add('projecting');
  screening.style.transform='translate3d(0,'+(y-roll).toFixed(2)+'px,0)';
  screening.style.setProperty('--dim',(1-vanish).toFixed(4));
  screening.style.setProperty('--lower',(1-span(p,.023,.224)).toFixed(4));
  screening.inert=p>.158;
  for(let i=0;i<entries.length;i++){
    const el=entries[i];
    let slot=Number(el.dataset.slot)-path;
    if(slot<-1.06)slot+=entries.length;
    if(slot>4.94)slot-=entries.length;
    el.style.setProperty('--travel',slot.toFixed(5));
    el.style.opacity=((1-.47*span(slot,1,2))*(1-(i===5?span(p,.354,.446):vanish))).toFixed(4);
  }
  const l=lens.l*(1-fill),t=lens.t*(1-fill);
  const sw=mix(lens.w,w,fill),sh=mix(lens.h,h,fill);
  const size=Math.max(sw,sh*aspect);
  const left=l+(sw-size)*(portraitFlight?.5:.44);
  const top=t+(sh-size/aspect)*.5;
  deck.classList.add('entering');
  deck.inert=p<.881;
  deck.style.opacity=String(span(p,.302,.35));
  deck.style.setProperty('--cue',span(p,.827,.985).toFixed(4));
  deck.style.transform='translate3d(0,'+(y-positions.lift).toFixed(2)+'px,0)';
  deck.style.clipPath=fill===1?'none':'inset('+[t,w-l-sw,h-t-sh,l].map(v=>v.toFixed(2)+'px').join(' ')+')';
  projection.style.width=full.toFixed(3)+'px';
  projection.style.height=(full/aspect).toFixed(3)+'px';
  projection.style.transform='translate3d('+left.toFixed(2)+'px,'+top.toFixed(2)+'px,0) scale('+(size/full).toFixed(6)+')';
}
