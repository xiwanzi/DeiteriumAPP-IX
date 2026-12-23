// Chapter navigation and scheduler.
let requested=false, scrollAnim=0;
function requestPaint(){
  if(requested)return;
  requested=true;
  requestAnimationFrame(paint);
}
function stopTravel(continueTour=false){
  if(resumeAfterSize){cancelAnimationFrame(resumeAfterSize);resumeAfterSize=0}
  if(!continueTour)endTour();
  releaseWheel();
  endRide();
  if(scrollAnim)cancelAnimationFrame(scrollAnim);
  scrollAnim=0;
}
function travel(target,animate=true){
  stopTravel();
  target=Math.max(0,Math.min(target,document.documentElement.scrollHeight-innerHeight));
  const begin=scrollY, diff=target-begin;
  const duration=Math.max(405,Math.min(1260,Math.sqrt(Math.abs(diff))*18));
  if(!animate||reduce.matches||Math.abs(diff)<4){window.scrollTo(0,target);requestPaint();return}
  if(Math.abs(diff)>innerHeight*3.12){
    const jump=()=>{window.scrollTo(0,target); paint()};
    if(document.startViewTransition&&!panel.open){
      document.startViewTransition(jump);
    }else jump();
    return;
  }
  const start=performance.now();
  function move(t){
    const r=clamp((t-start)/duration);
    const easing=1-Math.pow(1-r,4);
    window.scrollTo(0,begin+diff*easing);
    scrollAnim=r<1?requestAnimationFrame(move):0;
  }
  scrollAnim=requestAnimationFrame(move);
}
function anchor(el){
  if(el.matches('main>section')&&el.offsetParent===document.body)return el.offsetTop;
  return el.getBoundingClientRect().top+scrollY;
}
function openAt(id,animate=true){
  const el=document.getElementById(id.replace('#',''));
  if(!el)return;
  travel(anchor(el),animate);
}
document.addEventListener('click',e=>{
  const a=e.target.closest('a[href^="#"]');
  if(a&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey){
    const hash=a.getAttribute('href');
    if(!document.getElementById(hash.slice(1)))return;
    e.preventDefault();
    if(panel.open)panel.close();
    if(location.hash!==hash&&location.protocol!=='file:')history.pushState(null,'',hash);
    if(a.matches('.explore')&&sceneIndex===0&&!bridgeTrack.failed&&!reduce.matches)crossCity();
    else openAt(hash);
  }
  if(e.target.closest('[data-register]'))register();
});
function interruptTravel(event){
  if(event.type!=='wheel'&&motor.moving)releaseWheel();
  if(!ride&&!scrollAnim&&!tour&&!resumeAfterSize)return;
  const direct=event.type!=='wheel'&&(event.type!=='keydown'||event.key==='Enter'||event.key===' ');
  if((tour||ride)&&direct&&(tourControl.contains(event.target)||muteButton.contains(event.target)))return;
  if(tour&&event.type==='keydown'&&event.key===' ')event.preventDefault();
  if(direct&&ride&&(ride.control?.contains(event.target)||muteButton.contains(event.target)))return;
  stopTravel();
}
for(const event of ['wheel','pointerdown','touchstart','keydown'])addEventListener(event,interruptTravel,{passive:event!=='keydown'});
addEventListener('wheel',onWheel,{passive:false});
addEventListener('popstate',()=>{stopTravel();requestAnimationFrame(()=>openAt(location.hash||'#start',false))});
addEventListener('scroll',requestPaint,{passive:true});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopTravel();requestPaint()});
const observer = new IntersectionObserver(entries=>{
  for(const e of entries)if(e.isIntersecting){e.target.classList.add('in');observer.unobserve(e.target)}
},{rootMargin:'0px 0px -5% 0px'});
all('.reveal,.assemble,#perks').forEach(el=>observer.observe(el));
let links, markers, max, prevNav=nav.find(link=>link.hasAttribute('aria-current'));
function measure(){
  const wasTouring=!!(tour||resumeAfterSize);
  links=nav.filter(link=>document.getElementById(link.hash.slice(1)));
  markers=links.map(link=>anchor($(link.hash)));
  max=Math.max(1,document.documentElement.scrollHeight-innerHeight);
  collectLayout();
  contact.marked=false;
  measureEdges();
  keepPlace(wasTouring);
  measureSound();
  lastOpening=-1;
  lastStage=-999;
  lastSpinFrame=-1;
  printSize=null;
  requestPaint();
}
const line=$('#readProgress');
function paint(time=performance.now()){
  requested=false;
  beginTick(time);
  const y=lastViewY=Math.max(0,scrollY);
  if(skippedShot&&Math.abs(y-skippedShot.pos)>1.5)skippedShot=null;
  const stage=y+innerHeight*.37;
  const active=links[Math.max(0,markers.findLastIndex(pos=>stage>=pos))];
  if(prevNav!==active){
    prevNav?.removeAttribute('aria-current');
    prevNav=active;
    active.setAttribute('aria-current','location');
  }
  topbar.classList.toggle('docked',y>50);
  const where=y+positions.bar;
  const threshold=sceneIndex===0&&!reduce.matches&&!bridgeTrack.failed ? .692 : .55;
  const day=(y>positions.entry*threshold&&where<positions.dark)||
    (where>positions.city-(reduce.matches?0:cuts.h*.649)&&where<(reduce.matches?positions.companion:cuts.obsidian));
  topbar.classList.toggle('day',day);
  const filmTop=!day&&((where>=positions.dark&&where<positions.models)||
      (!reduce.matches&&where>=cuts.river&&where<positions.city));
  topbar.classList.toggle('overFilm',filmTop);
  line.style.transform='scaleX('+clamp(y/max)+')';
  switchReel(y);
  paintOpening(y);
  cacheTrack?.screen?.align();
  paintMarker(y);
  paintEdition(y);
  paintFolio(y);
  paintShaft(y);
  paintBoarding(y);
  paintField(y);
  paintFront(y);
  paintLineup(y);
  paintWater(y);
  paintShore(y);
  paintCity(y);
  paintRelay(y);
  paintArchive(y);
  paintLaunch(y);
  paintProjection(y);
  markSound(y,time);
}
refresh();
measure();
addEventListener('resize',measure,{passive:true});
if('ResizeObserver' in window){
  const changes=new ResizeObserver(measure);
  for(const s of all('main>section,footer'))changes.observe(s);
}
systemMotion.addEventListener('change',()=>{if(!customMotion)setMotion(systemMotion.matches,false)});
document.fonts.ready.then(measure);
addEventListener('load',()=>{
  measure();
  if(location.hash)openAt(location.hash,false);
});
