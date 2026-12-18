// Sound is opt-in. All page motion shares the same soundtrack.
const audio=$('#theme'), muteButton=$('#audio');
const sounds={};
let soundOn=false, lastCue=-1e3;
const scoreLevel=.395;
let scoreRamp=0;
audio.volume=scoreLevel;
// Only re-cue on explicit playback. Free browsing never scrubs the music.
function alignScore(){
  if(!soundOn)return;
  // At 82.35 s in the assembled score the original recording is at
  // 256.25 s. The next brass entrances coincide with the flight cues.
  const flight=ride?.track===liftTrack;
  let target;
  if(flight)target=82.35+liftTrack.el.currentTime;
  else{
    if(!tour)return;
    const {steps,id,clock}=tour;
    const step=steps[id];
    if(!step)return;
    const seconds=steps.slice(0,id).reduce((t,v)=>t+v.ms,0)/1000;
    const part=step.a===step.b?clock/1000:step.ms*clamp((scrollY-step.a)/(step.b-step.a))/1000;
    target=seconds+part;
  }
  if(Math.abs(target-audio.currentTime)<(flight?.154:1.65))return;
  cancelAnimationFrame(scoreRamp);
  if(audio.paused){
    audio.currentTime=target;
    audio.volume=scoreLevel;
    return;
  }
  const start=performance.now(),initial=audio.volume;
  let aligned=false;
  const fade=t=>{
    if(!soundOn||(!tour&&!flight)||document.hidden){audio.volume=scoreLevel;return}
    const age=t-start;
    if(age<162)audio.volume=initial*(1-span(age,0,162));
    else{
      if(!aligned){audio.volume=0;audio.currentTime=flight?82.35+liftTrack.el.currentTime:target+age/1000;aligned=true}
      audio.volume=scoreLevel*span(age,162,683);
    }
    if(age<683)scoreRamp=requestAnimationFrame(fade);
  };
  scoreRamp=requestAnimationFrame(fade);
}
function paintAudio(){
  muteButton.setAttribute('aria-pressed',String(soundOn));
  muteButton.title=soundOn?'关闭声音':'开启声音';
  muteButton.setAttribute('aria-label',muteButton.title);
}
function syncSound(){
  syncArenaSound();
  if(!soundOn||document.hidden){audio.pause();hush();return}
  audio.play().catch(error=>{
    if(error.name==='AbortError')return;
    soundOn=false;
    syncArenaSound();
    paintAudio();
    toast('无法播放音乐，请检查浏览器的声音权限');
  });
}
function cue(name){
  if(!soundOn||document.hidden)return;
  const now=performance.now();
  if(name==='tap'&&now-lastCue<95)return;
  lastCue=now;
  const s=sounds[name]||(sounds[name]=new Audio('assets/ui-'+name+'.mp3'));
  s.volume={tap:.18,reward:.34,open:.27,close:.24}[name]??.18;
  s.currentTime=0;
  s.play().catch(()=>{});
}
muteButton.onclick=()=>{
  soundOn=!soundOn;
  if(soundOn){primeAccents();alignScore()}
  syncSound();
  syncStem(true);
  paintAudio();
};
panel.addEventListener('close',()=>cue('close'));
document.addEventListener('click',e=>{
  const target=e.target.closest('a,button');
  if(!target||target===muteButton||target.matches('.exit,[type=submit],#modes button,.turntable button'))return;
  cue(target.matches('[data-register],.prize,#brief,.propMarker,.member,#directory')?'open':'tap');
},{capture:true});
document.addEventListener('visibilitychange',()=>{
  syncSound();
});

// Five quiet cues on the way in. Silence takes precedence over every
// transition. A short reverse drag can never retrigger a sound repeatedly.
const accents=new Map();
let cutTimes=[],pastSoundPosition=0,pastSoundTime=-1e4;
function measureSound(){
  const {ink,models,companion,lift}=positions;
  const {w,h,endMeter,liftFromStage,river,ledge,roll}=cuts;
  const leaf=Math.max(endMeter,ink-h);
  cutTimes=[
    ['fold',mix(leaf,ink,.381),.137],
    ['shutter',mix(positions.lastMode,models,.242),.113],
    ['pool',mix(liftFromStage,river,.297),.117],
    ['light',mix(ledge,companion,.632),.077],
    ['lens',mix(roll,lift,.338),.198]
  ];
  pastSoundPosition=scrollY;
}
function primeAccents(){
  if(!soundOn||reduce.matches||navigator.connection?.saveData)return;
  for(const [name] of cutTimes){
    if(accents.has(name))continue;
    const el=new Audio('assets/join-'+name+'.mp3');
    el.preload='auto';
    accents.set(name,{el,last:-10000});
  }
}
function hush(){
  for(const {el} of accents.values())el.pause();
  for(const clip of Object.values(sounds))clip.pause();
}
function markSound(y,time){
  const prev=pastSoundPosition,last=pastSoundTime;
  pastSoundPosition=y;pastSoundTime=time;
  if(!soundOn||reduce.matches||document.hidden||panel.open||scrollAnim||
    y<=prev||y-prev>cuts.h*.26||time-last>264)return;
  for(const [name,at,level] of cutTimes){
    if(at>y||at<=prev)continue;
    let sound=accents.get(name);
    if(!sound){
      sound={el:new Audio('assets/join-'+name+'.mp3'),last:-10000};
      accents.set(name,sound);
    }
    if(time-sound.last<4800)return;
    sound.last=time;
    const el=sound.el;
    el.volume=level;
    el.currentTime=0;
    el.play().catch(()=>{});
    return;
  }
}
