// One scroll position for the sticky layout, the camera, and all overlays.
// Trackpads, touch, scrollbar drags, assistive tech and keyboard keep their
// native gesture. Shape the separate impulses of a notched wheel only.
const motor={moving:false,pos:0,target:0,speed:0,written:0,clock:0,sign:0};
let precisionUntil=0, lastInput=-Infinity, lastPaint=0, elapsed=16.67, lockMotion=false;
const within=(x,min,max)=>Math.max(min,Math.min(max,x));
function releaseWheel(){
  motor.moving=false;
  motor.speed=0;
}
function onWheel(e){
  if(e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||
     panel.open||document.hidden||reduce.matches||!e.deltaY||!e.cancelable||
     Math.abs(e.deltaX)>=Math.abs(e.deltaY)||
     e.target.closest?.('dialog,input,select,textarea,[contenteditable],[data-native-scroll]')){
    releaseWheel();
    return;
  }
  const time=performance.now();
  const mode=e.deltaMode,dy=e.deltaY;
  const mag=Math.abs(dy), dir=Math.sign(dy);
  // High resolution scroll streams already contain inertia. Don't add a
  // second tail. A fast series of equal integral notches is still a wheel.
  const precise=mode===0 && (mag<42 || e.deltaX!==0 ||
      (Math.abs(dy-Math.round(dy))>.001 && mag<81) ||
      (time-lastInput<31 && mag<96 && !motor.moving));
  lastInput=time;
  if(precise) precisionUntil=time+160;
  if(mode===0 && time<precisionUntil){
    releaseWheel();
    return;
  }
  const d=dy*(mode===1?Math.min(38,innerHeight/18):mode===2?innerHeight*.91:1);
  const at=scrollY;
  if(!motor.moving||dir!==motor.sign||Math.abs(at-motor.written)>1.55){
    motor.pos=motor.target=motor.written=at;
    motor.speed=0;
    motor.sign=dir;
    motor.clock=time-7;
  }
  motor.target=within(motor.target+d,0,max);
  if(Math.abs(motor.target-at)<.5){releaseWheel();return}
  e.preventDefault();
  motor.moving=true;
  requestPaint();
}
function advanceWheel(m,gap,height){
  const ticks=Math.ceil(gap/(1000/120)),dt=gap/ticks;
  for(let k=0;k<ticks;k++){
    const delta=m.pos-m.target;
    // Exact critically damped response for this interval. Recompute the
    // time constant as the camera approaches its resting point.
    const distance=Math.abs(delta);
    const response=distance>height*.39?49:22+35*span(distance,6,42);
    const w=1/response;
    const tail=(m.speed+w*delta)*dt;
    const decay=Math.exp(-w*dt);
    const next=m.target+(delta+tail)*decay;
    m.speed=(m.speed-w*tail)*decay;
    const cap=(height*2.04+Math.max(0,distance-height*.32)*3.15)/1000;
    m.pos+=within(next-m.pos,-dt*cap,dt*cap);
    m.speed=within(m.speed,-cap,cap);
    if(Math.abs(m.target-m.pos)<.42||Math.sign(m.target-m.pos)!==m.sign){
      m.pos=m.target;
      m.speed=0;
      m.moving=false;
      break;
    }
  }
}
function stepWheel(t){
  const m=motor;
  if(!m.moving)return false;
  if(Math.abs(scrollY-m.written)>1.55||panel.open||document.hidden||reduce.matches){
    releaseWheel();
    return false;
  }
  // A native seek can take more than one refresh interval. Integrate the
  // elapsed time in short steps, then commit only one scroll and one paint.
  const gap=within(t-m.clock,1,64);
  m.clock=t;
  advanceWheel(m,gap,innerHeight);
  if(Math.abs(m.pos-m.written)>.32||!m.moving){
    window.scrollTo({top:m.pos,left:0,behavior:'instant'});
    m.written=scrollY;
  }
  if(m.moving)requestPaint();
  return true;
}
function beginTick(t){
  elapsed=lastPaint?within(t-lastPaint,2,46):16.67;
  lastPaint=t;
  lockMotion=stepWheel(t)||!!scrollAnim||!!ride||!!tour;
}
// Manual UI actions have their own duration. Native scroll gets only a very
// short settling filter. A driven camera already follows a smooth path.
function approach(rate,manual=false){
  if(!manual&&lockMotion)return 1;
  return 1-Math.pow(1-rate,(manual?1:1.65)*elapsed/16.667);
}
const positions={};
function collectLayout(){
  Object.assign(positions,{
    bar:topbar.offsetHeight*.48, heroWidth:heroWorld.offsetWidth,heroHeight:heroWorld.offsetHeight,
    entry:Math.max(1,opening.offsetHeight-hero.offsetHeight),
    ink:edition.offsetTop, paper:edition.firstElementChild.offsetHeight,
    printHeight:edition.offsetHeight,
    dark:anchor($('.teamLoot')), city:$('#city').offsetTop,
    dock:expedition.offsetTop, harbor:runwayField(), league:front.offsetTop, arena:battleStage.offsetHeight,
    lastMode:front.offsetTop+Math.max(0,front.offsetHeight-battleStage.offsetHeight),
    models:castPage.offsetTop, media:screening.offsetTop,
    album:anchor(album), square:$('#city').offsetHeight,
    companion:app.offsetTop, phones:app.firstElementChild.offsetHeight, appHeight:app.offsetHeight,
    lift:launch.offsetTop, space:deck.offsetHeight, runway:Math.max(1,launch.offsetHeight-deck.offsetHeight)
  });
  measureCuts();
}


// Preserve the location *in a shot* across orientation and motion changes.
// Browser pixel offsets can otherwise jump half the page when 100svh changes.
// Collapsed intervals (e.g. the reduced-motion lift) land at their next scene.
let routeMap=null, lastViewY=scrollY, resumeAfterSize=0, skippedShot=null;
function mapRoute(){
  const {w,h,car,pier,river,landing,ledge,roll}=cuts;
  const {entry,ink,paper,printHeight,dark,dock,league,models,city,companion,phones,appHeight,media,lift,runway}=positions;
  const still=reduce.matches;
  const stops=[
    0,entry,$('#rewards').offsetTop,ink,ink+Math.max(0,printHeight-paper),$('#squad').offsetTop,dark,
    still?dock:car,still?dock:pier,dock,league,positions.lastMode,models,still?city:river,still?city:landing,
    city,Math.min(companion,ledge),companion,companion+Math.max(0,appHeight-phones),
    media,Math.min(lift,roll),lift,lift+runway,max
  ];
  for(let i=1;i<stops.length;i++)stops[i]=within(stops[i],stops[i-1],max);
  return {w,h,still,stops};
}
function remapScroll(y,old,newer){
  const p=old.stops,q=newer.stops;
  if(y>=p.at(-1)-.51)return q.at(-1);
  let k=Math.max(0,p.findLastIndex(s=>s<=y+.51));
  // Prefer the beginning of the page when restoring a collapsed pin.
  if((k===4||k===17)&&p[k]===p[k-1]&&y-p[k]<1)return q[k-1];
  return mix(q[k],q[k+1],clamp((y-p[k])/Math.max(1,p[k+1]-p[k])));
}
function keepPlace(wasTouring){
  const prior=routeMap;
  routeMap=mapRoute();
  if(!prior||prior.w===routeMap.w&&prior.h===routeMap.h&&prior.still===routeMap.still)return;
  const y=lastViewY;
  const resume=prior.still&&!routeMap.still&&skippedShot&&Math.abs(y-skippedShot.pos)<1.5;
  const target=resume?remapScroll(skippedShot.y,skippedShot.map,routeMap):remapScroll(y,prior,routeMap);
  if(!routeMap.still)skippedShot=null;
  else if(!prior.still)skippedShot={map:prior,y,pos:target};
  else if(skippedShot)skippedShot.pos=target;
  stopTravel();
  tourBookmark=null;
  window.scrollTo({top:target,left:0,behavior:'instant'});
  lastViewY=scrollY;
  if(wasTouring&&!reduce.matches&&target<positions.lift+positions.runway-3){
    resumeAfterSize=requestAnimationFrame(()=>{
      resumeAfterSize=0;
      if(!panel.open&&!document.hidden&&Math.abs(scrollY-target)<1.5)startTour();
    });
  }
}
