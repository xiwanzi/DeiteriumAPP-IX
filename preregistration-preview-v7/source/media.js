// The static covers share their framing with the phone and launch transitions.
const films=[
  ['reconstruction','于此，重构我们的世界。','公测先导 PV','OFFICIAL TRAILER'],
  ['warden','雾港七号闸','异常远征 · 场景演绎','FOGPORT'],
  ['chase','多人前线','多人前线 · 场景演绎','FRONTLINE'],
  ['canal','河岸午后','居民生活 · 场景演绎','THE ANGLER'],
  ['ark','花海中的方舟','世界留影 · 一昼夜','A DAY AT THE ARK'],
  ['ignition','重返星空','DSA · 场景演绎','LIFTOFF']
];
const reel=$('.reel'),filmViewport=$('.filmViewport');
let mediaIndex=0;
// The reel is a strip of stills. Only the separate controls change its index.
reel.innerHTML=films.map(([cover,title,desc,en],i)=>
  '<figure class="film"><span class="filmStill"><img loading="lazy" draggable="false" src="'+img(cover)+'" alt=""></span>'+
  '<figcaption class="filmInfo"><span class="micro">'+pad(i+1)+'　/　'+en+'</span>'+
  '<b>'+title+'</b><span>'+desc+'</span></figcaption></figure>').join('');
const entries=all('.film',reel);
function selectFilm(n){
  mediaIndex=cycle(n,films.length);
  entries.forEach((el,i)=>{
    // Put the films in a ring so no end position leaves an empty strip.
    let slot=cycle(i-mediaIndex,films.length);
    if(slot===films.length-1)slot=-1;
    const was=Number(el.dataset.slot);
    if(Math.abs(slot-was)>1)el.classList.add('jumpCut');
    el.dataset.slot=slot;
    el.style.setProperty('--slot',slot);
    if(Math.abs(slot-was)>1){
      void el.offsetWidth;
      el.classList.remove('jumpCut');
    }
  });
  $('#archiveIndex').textContent=pad(mediaIndex+1);
  $('.archiveEnd .track div').style.translate=mediaIndex*100+'% 0';
  $('.archiveEnd .track div').style.width=100/films.length+'%';
  if(reel.closest('.threading,.projecting')){cuts.lastScreen=null;requestPaint()}
}
selectFilm(0);
all('.filmControls button').forEach((b,i)=>b.onclick=()=>selectFilm(mediaIndex+(i?1:-1)));
swipe(filmViewport,d=>selectFilm(mediaIndex+d));

const launch=$('#launch'),deck=$('.launchWindow'),endCopy=$('.endCopy'),banners=all('.banners div');
const launchPoster=$('.launchFilm img');
const launchStart=35, launchEnd=719, launchLength=launchEnd-launchStart;
const setLaunchPoster=frame=>stagePoster(launchPoster,
  cuts.portraitFlight?(frame<447?'launch-tall':'orbit-tall'):(frame<447?'launch-pad':'orbit'));
const liftTrack=new FrameTrack($('.launchFilm video'),'liftoff',launchEnd+1,setLaunchPoster);
const flightProgress=n=>clamp((n-launchStart)/launchLength);
let flightNow=-1;
// Scroll and the page-wide tour drive the ascent.
const launchHint=$('.launchHint'),returnToPad=$('#returnToPad');
returnToPad.onclick=()=>travel(launch.offsetTop);
// Target the centre of the lettering, then transfer to the flight deck.
// Values sampled every six frames, including both separation beats.
const launchRail=[38.9,39.432,40.045,40.803,41.811,43.13,44.577,45.953,47.059,47.855,48.473,49.034,49.657,50.455,51.39,52.319,53.099,53.635,54.015,54.24,54.291,53.92,53.271,52.7,52.355,52.105,51.892,51.656,51.339,50.93,50.493,50.1,49.74,49.395,49.129,49.003,49.39,50.508,51.7,52.933,54.358,55.575,56.185,56.186,56.117,55.964,55.7,54.808,53.414,52.216,51.056,50.114,49.347,48.869,48.991,50.077,51.133,51.838,52.435,53.003,53.651,54.405,55.036,55.3,55.286,55.235,55.132,54.96,54.603,53.059,50.961,49.416,48.516,47.94,47.652,47.644,48.22,49.236,50.402,51.429,52.114,52.71,53.071,52.911,52.174,51.358,50.366,50.3,50.3,50.325,50.668,51.324,52.172,53.591,55.632,58.651,62.666,65.947,71.638,80.817,87.285,87.481,86.259,83.385,78.389,72.901,68.179,65.556,65.077,64.841,64.84,64.888,64.925,64.957,64.99];
// The two halves of the exchange sit on the existing date cards.
// Swap the line behind the cut, leaving ascent and the first view of Earth clear.
const flightCall=$('#flightCall');
function paintLaunch(y){
  const h=positions.space;
  const p=clamp((y-positions.lift)/positions.runway);
  const close=y>positions.lift-h*1.56;
  launch.classList.toggle('current',close&&!reduce.matches);
  if(!close){flightNow=-1;return}
  const enter=span(y,cuts.roll+.535*(positions.lift-cuts.roll),positions.lift);
  const target=mix(18,launchStart,enter)+launchLength*span(p,.074,1);
  if(!reduce.matches){
    flightNow=(lockMotion||liftTrack.running||Math.abs(flightNow-target)>54||flightNow<0||Math.abs(target-flightNow)<.25)?target:mix(flightNow,target,approach(.245));
    if(!liftTrack.failed)setLaunchPoster(flightNow);
    liftTrack.frame(flightNow);
    if(flightNow!==target)requestPaint();
  }else{
    liftTrack.el.classList.remove('ready');
    setLaunchPoster(p<.55?launchStart:launchEnd);
  }
  const skyline=reduce.matches?p:flightProgress(flightNow);
  const entering=span(enter,.349,.916);
  const orbit=span(skyline,.841,.996);
  const portrait=cuts.w<h;
  const fade=reduce.matches?1:entering*(1-span(skyline,.005,.077)+span(skyline,.917,.996));
  deck.style.setProperty('--orbit',orbit.toFixed(4));
  const up=span(skyline,.49,.98);
  // Let the last digit clear the lunar limb while keeping the primary
  // action comfortably inside the glass on small landscape screens.
  const drift=mix(.147,.121,span(cuts.w/h,1.09,1.72));
  const offset=portrait?0:-orbit*drift*cuts.w;
  const windowShot=reduce.matches?p>=.55:skyline>.51;
  const line=windowShot?'“地面，三号。我们回来了。”':'“北极星三号，地面呼叫。”';
  if(flightCall.textContent!==line)flightCall.textContent=line;
  deck.classList.toggle('atWindow',!reduce.matches&&windowShot);
  const rise=portrait?.044:mix(.137,.153,span(h,392,646));
  endCopy.style.opacity=fade;
  endCopy.inert=fade<.4;
  endCopy.style.transform=reduce.matches?'none':'translate('+offset.toFixed(2)+'px,'+((1-enter)*95-up*h*rise)+'px) scale('+(1+(1-fade)*.261-up*.14)+')';
  banners.forEach((b,i)=>{
    b.style.transform=reduce.matches?'translateX(-50%)':'translateX('+(-50+(i?-1:1)*((1-enter)*14-skyline*8))+'%)';
  });
  deck.style.setProperty('--mask',fade);
  deck.style.setProperty('--ascent',up);
  if(portrait){
    deck.style.setProperty('--dateTravel',reduce.matches?(p<.55?'0':'1'):span(skyline,.649,.834).toFixed(4));
  }else deck.style.removeProperty('--dateTravel');
  if(cuts.portraitFlight){
    deck.style.setProperty('--shipX','50%');
  }else if(cuts.w<h*16/9){
    const n=(launchRail.length-1)*(reduce.matches?(p<.55?0:1):skyline);
    const i=Math.min(launchRail.length-2,Math.floor(n));
    const mark=mix(launchRail[i],launchRail[i+1],n-i);
    const fraction=cuts.w/(h*16/9);
    // In the window scene, leave room for both the lit horizon and the
    // observer at the right edge on near-square and tablet screens.
    const crop=(mark-fraction*(50+orbit*20.5))/Math.max(1-fraction,.0001);
    deck.style.setProperty('--shipX',mix(44,within(crop,0,100),span(skyline,.02,.184)*span(1-fraction,.04,.326)).toFixed(3)+'%');
  }else deck.style.removeProperty('--shipX');
  const inOrbit=p>.92;
  if(launchHint.hidden!==inOrbit){
    launchHint.hidden=inOrbit;
    returnToPad.hidden=!inOrbit;
  }
}
