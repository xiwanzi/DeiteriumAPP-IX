// Optional continuous tour. Each filmed section keeps its own video clock.
// The rest of the page travels on a short cue sheet defined in scroll units.
// No synthetic input, timer-based scrolling, or automatic restarts.
const tourControl=$('#oneTake');
const tourTitle=$('.tourLabel',tourControl);
let tour=null,tourBookmark=null;
function tourButton(on,single=false){
  tourControl.setAttribute('aria-pressed',String(on));
  tourControl.title=on?(single?'暂停当前镜头':'暂停一镜到底'):'一镜到底，从当前进度连续播放';
  tourControl.setAttribute('aria-label',tourControl.title);
  $('.lensIcon',tourControl).innerHTML=icon(on?'pause':'play');
  tourTitle.textContent=on?'暂停播放':'一镜到底';
  document.documentElement.classList.toggle('touring',on&&!single);
}
function endTour(){
  if(!tour)return;
  const {raf,id,clock}=tour;
  tourBookmark={y:scrollY,width:cuts.w,id,clock};
  tour=null;
  cancelAnimationFrame(raf);
  tourButton(false);
  if(inFront&&!inFront.loop)requestPaint();
}
function tourCues(){
  const {entry,ink,league,models,city,square,
    companion,phones,appHeight,lift,runway,dock,harbor,media}=positions;
  const {car,pier,river,landing,roll,h}=cuts;

  const cards=anchor($('#rewards')),members=anchor($('#squad'));
  const out=[];
  let a=0;
  const move=(b,seconds,ease=smooth,extra={})=>{
    b=Math.max(a,Math.min(b,max));
    if(b-a>=.6)out.push({a,b,ms:seconds*1000,ease,...extra});
    a=b;
  };
  const hold=(seconds,event)=>out.push({a,b:a,ms:seconds*1000,ease:smooth,event});
  const play=(track,sound,from,last,position,pace=1)=>{
    move(position(last),(last-from)/(24*pace),x=>x,{track,sound,from,last,position,pace});
  };
  const arrive=t=>1-(1-t)**2;
  const depart=t=>t*t;
  // Dawn and the passage through the ring
  hold(2.46);
  if(sceneIndex===0&&!bridgeTrack.failed){
    move(.031*entry,.48,depart);
    play(bridgeTrack,'wind-shift',0,128,f=>(.031+.695*f/129)*entry);
    move(.964*entry,1.31,arrive);
  }else move(entry,2.8);
  hold(1.83);
  move(cards,1.86);hold(1.67);
  // One spread. Both inspection tracks are available by explicit input.
  move(ink,1.49,x=>.48*x+.52*smooth(x));hold(.93);
  move(members,1.42);hold(1.86);
  move(positions.dark-.096*h,1.45);hold(1.21);
  // The outgoing pose of the lift and first Fogport pose coincide.
  move(car,1.86);hold(.64);
  play(carTrack,'lift-amb',0,53,f=>mix(car,pier,f/53));
  play(track,'field-amb',0,286.95,n=>dock+fieldFromFrame(n)*harbor,.84);
  move(league,.13,arrive);
  // Cut on the last accelerating stride and the pivot out of the square.
  // Allow for the station's short lead-in behind the gate, then land the
  // two edits at ~5.82 and 6.20 s with room for the outgoing exposure.
  hold(.20);
  move(mix(league,positions.lastMode,.34),5.065,t=>t,{plate:0,cutAt:5.82});
  move(mix(league,positions.lastMode,.665),6.20,t=>t,{plate:1,cutAt:6.20});
  move(positions.lastMode,4.27,t=>t,{plate:2,cutAt:4.27});
  hold(.16);
  move(models,2.92);
  hold(2.92,()=>{if(cast.classList.contains('inStudio'))salute()});
  if(river-models>1.26*h){
    move(river-h,1.22);hold(.81);
  }
  move(river,2.16,x=>.58*x+.42*smooth(x));hold(.33);
  play(streamTrack,'river-amb',0,166,f=>mix(river,landing,f/166));
  move(city,1.47);hold(1.92);
  if(square>1.29*h){
    move(cuts.ledge,1.35);hold(1.03);
  }
  else{move(cuts.ledge,.93);hold(.39)}
  move(companion,2.72);
  hold(1.02);
  move(companion+appHeight-phones,5.26,x=>x*.69+.31*smooth(x));
  hold(.71);move(media,2.36,x=>.33*smooth(x)+.67*x);hold(1.75);
  move(roll,Math.max(.33,(roll-media)/h*1.74));
  move(lift,3.68);hold(2.34);
  move(lift+runway*.074,.76,depart);
  play(liftTrack,'launch-amb',launchStart,launchEnd,n=>lift+runway*(.074+.926*inverseSmooth(flightProgress(n))),1);
  hold(.84);
  return out;
}
function startTour(restart=false){
  if(reduce.matches||document.hidden||panel.open)return;
  stopTravel();
  restart=restart||scrollY>=positions.lift+positions.runway-3;
  if(restart||scrollY<positions.entry*.25){
    if(sceneIndex!==0)scene(0);
    if(restart)window.scrollTo(0,0);
  }
  measure();
  const steps=tourCues();
  // A selected film loops independently of the wheel. Rejoin its actual
  // running frame inside the pinned stage, including after a manual cut.
  // Only the scroll coordinate moves. The visible movie is never sought.
  const resume=!restart&&inFront&&inFront===battleVideos[activeMode]&&
    scrollY>=positions.league-1&&scrollY<=positions.lastMode+1&&
    steps.find(step=>step.plate===activeMode);
  if(resume){
    const remain=Math.max(.17,resume.cutAt-inFront.currentTime);
    const dst=mix(resume.a,resume.b,clamp(1-remain*1000/resume.ms));
    window.scrollTo({top:within(dst,resume.a+2,resume.b-3),behavior:'instant'});
    resume.remaining=remain*1000;
    chosenByHand=false;
    requestPaint();
  }
  const y=scrollY;
  const saved=!resume&&!restart&&tourBookmark&&tourBookmark.width===cuts.w&&Math.abs(y-tourBookmark.y)<2&&steps[tourBookmark.id]?tourBookmark:null;
  const id=saved?saved.id:steps.findIndex(({a,b})=>b-y>1||a===b&&Math.abs(b-y)<1.3);
  if(id<0)return;
  const run=tour={steps,id,clock:saved?.clock||0,raf:0};
  tourBookmark=null;
  if(restart||y<positions.league)chosenByHand=false;
  alignScore();
  tourButton(true);
  tourControl.focus({preventScroll:true});
  function advance(){
    if(run!==tour)return;
    run.id++;run.clock=0;
    if(run.id>=steps.length){endTour();tourBookmark=null;return}
    playStep();
  }
  function playStep(useStills=false){
    if(run!==tour)return;
    const {a,b,ms,ease,track,sound,from,last,position,pace,event}=steps[run.id];
    if(a!==b&&scrollY>b-1){advance();return}
    if(event&&!run.clock)event();
    const origin=scrollY;
    let first=from;
    if(track){
      // Invert the original camera path for playback AND stepped fallback.
      // A fraction of the scroll distance isn't a fraction of flight time.
      let hi=last;
      for(let k=0;k<17;k++){
        const n=(first+hi)*.5;
        if(position(n)<origin)first=n;
        else hi=n;
      }
      if(!track.failed&&!useStills){
        follow({track,sound,first,last,pace,position,control:tourControl,continuous:true,finish:advance,fallback:()=>playStep(true)});
        return;
      }
    }
    const fraction=track?clamp((first-from)/(last-from)):b===a?0:clamp((origin-a)/(b-a));
    const interval=steps[run.id].remaining??Math.max(170,ms*(1-fraction));
    const passed=run.clock&&b===a?run.clock:0;
    let now=performance.now();
    run.clock=passed;
    const tick=t=>{
      if(run!==tour)return;
      if(document.hidden||panel.open){stopTravel();return}
      const dt=within(t-now,0,54);
      now=t;
      run.clock=Math.min(interval,run.clock+dt);
      if(b!==a){
        const target=track?position(mix(first,last,run.clock/interval)):mix(origin,b,ease(run.clock/interval));
        if(Math.abs(target-scrollY)>.44)window.scrollTo({top:target,behavior:'instant'});
      }
      if(run.clock>=interval){advance();return}
      run.raf=requestAnimationFrame(tick);
    };
    run.raf=requestAnimationFrame(tick);
  }
  playStep();
}
tourControl.onclick=()=>{
  if(tour||ride){
    if(tour)pausePlate();
    stopTravel();
  }else startTour();
};
