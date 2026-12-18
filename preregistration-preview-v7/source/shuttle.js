// An optional local read-ahead window for the five reversible cameras.
// One decoder for the page. At most ten display-ready frames. Native video
// owns playback, unsupported devices, file:// pages, and all cutscenes.
const canQueue=!new URLSearchParams(location.search).has('native')&&location.protocol!=='file:'&&'VideoDecoder' in window&&'Worker' in window&&
  !navigator.connection?.saveData&&(navigator.deviceMemory||8)>=4&&(navigator.hardwareConcurrency||8)>=4;
let cacheTrack=null,primeTimer=0,held=null;
// Keep one already painted snapshot while changing decoders, or during
// the short dissolve between the lift and the dock. It owns no VideoFrame.
function holdSurface(screen,crossing){
  releaseHold();
  const {layer,track}=screen;
  held={layer,track,crossing};
  layer.classList.replace('instant','heldExposure');
}
function releaseHold(track){
  if(!held||track&&held.track!==track)return;
  if(track&&track.el.classList.contains('ready')){
    track.el.classList.add('matched');
    requestAnimationFrame(()=>requestAnimationFrame(()=>track.el.classList.remove('matched')));
  }
  held.layer.remove();
  held=null;
}
class FrameWindow{
  constructor(track){
    this.track=track;
    this.mode='opening';
    this.cache=new Map();
    this.groups=[];
    this.current=-1;
    this.direction=1;
    this.present=-1;
    this.limit=(track.last+1)*track.density;
    this.worker=new Worker('assets/reel.js');
    this.deadline=setTimeout(()=>this.retire(true),630);
    this.worker.onerror=e=>{e.preventDefault();this.retire(true)};
    this.worker.onmessage=e=>{
      const {frame,i,ready,failed}=e.data;
      if(this.disposed){frame?.close();return}
      if(failed){this.retire(true);return}
      if(ready){
        this.mode='warming';
        this.hint();
        return;
      }
      if(!this.groups.includes(i-i%5)){frame.close();return}
      this.cache.get(i)?.close();
      this.cache.set(i,frame);
      if(i===this.current)this.display(i);
    };
    this.worker.postMessage({url:new URL(track.source,location.href).href,limit:this.limit});
  }
  trim(){
    for(const [index,frame] of this.cache){
      if(this.groups.includes(index-index%5))continue;
      frame.close();
      this.cache.delete(index);
    }
  }
  hint(){
    if(this.disposed||this.mode==='opening'||this.track.running)return false;
    const n=Math.round(this.track.pending*this.track.density);
    if(n!==this.current){
      this.direction=n>this.current?1:-1;
      this.current=n;
      const key=n-n%5, next=key+5*this.direction;
      if(this.groups[0]!==key||this.groups[1]!==next){
        this.groups=next>=0&&next<this.limit?[key,next]:[key];
        this.trim();
        this.worker.postMessage({groups:this.groups});
      }
      if(this.cache.has(n))this.display(n);
      if(this.mode==='canvas'&&this.present!==n){
        this.stall??=performance.now();
        if(performance.now()-this.stall>129){this.retire(true);return false}
      }
      clearTimeout(this.timer);
      this.timer=setTimeout(()=>{
        if(this.mode==='canvas'&&this.present!==this.current)this.retire(true);
      },125);
    }
    return this.mode==='canvas'&&Math.abs(this.current-this.present)<=5;
  }
  display(n){
    if(this.track.running||this.disposed)return;
    try{
      const video=this.track.el;
      if(!this.layer){
        const layer=this.layer=document.createElement('canvas');
        layer.className=(video.classList.contains('passageFilm')?'passageFilm':'cover')+' ready instant';
        layer.setAttribute('aria-hidden','true');
        const first=this.cache.get(n);
        layer.width=first.displayWidth;layer.height=first.displayHeight;
        this.ctx=layer.getContext('2d',{alpha:false,desynchronized:true});
        layer.addEventListener('contextlost',()=>this.retire(true));
        video.after(layer);
        video.classList.add('behind');
        video.classList.remove('ready');
      }
      this.ctx.drawImage(this.cache.get(n),0,0);
      clearTimeout(this.deadline);
      releaseHold(this.track);
      this.stall=null;
      this.present=n;
      this.shown=n/this.track.density;
      this.mode='canvas';
      this.align();
    }catch{this.retire(true)}
  }
  align(){
    // Passage is the only shot with a dynamic crop on the actual element.
    if(!this.layer||this.track!==bridgeTrack)return;
    const original=this.track.el.style;
    const rules=original.cssText;
    if(this.rules!==rules){this.rules=rules;this.layer.style.cssText=rules}
  }
  retire(failed=false,keep=false,crossing=false){
    if(this.disposed)return;
    this.disposed=true;
    this.worker.terminate();
    clearTimeout(this.deadline);
    clearTimeout(this.timer);
    this.groups=[];
    this.trim();
    if(this.layer&&(failed||keep))holdSurface(this,crossing);
    else this.layer?.remove();
    this.track.el.classList.remove('behind');
    if(this.layer)this.track.el.classList.remove('ready');
    if(failed)this.track.plain=true;
    this.track.screen=null;
    if(failed&&!this.track.running)this.track.frame(this.track.pending,true);
  }
}
function switchReel(y){
  if(!canQueue||panel.open&&!reduce.matches)return;
  const {entry,league,city,lift}=positions;
  const {car,pier,river,h}=cuts;
  const nearPier=Math.abs(y-pier)<.12*h;
  if(held&&(reduce.matches||held.crossing&&!nearPier))releaseHold();
  const next=reduce.matches||document.hidden||ride||tour?null:
    sceneIndex===0&&y>0&&y<entry*.815?bridgeTrack:
    y>car-h*1.18&&y<pier?carTrack:
    y>=pier&&y<league?track:
    y>river-h*.96&&y<city?streamTrack:
    y>lift-h*1.63?liftTrack:null;
  if(held&&!held.crossing&&!document.hidden&&held.track!==next&&held.track!==ride?.track)releaseHold();
  if(next===cacheTrack)return;
  clearTimeout(primeTimer);
  const contact=nearPier&&(next===carTrack&&cacheTrack===track||next===track&&cacheTrack===carTrack);
  cacheTrack?.screen?.retire(false,contact,contact);
  cacheTrack=next;
  if(!next||next.failed||next.plain)return;
  primeTimer=setTimeout(()=>{
    if(next!==cacheTrack)return;
    if(next.running||next.failed||document.hidden||panel.open||reduce.matches||tour){cacheTrack=null;return}
    try{next.screen=new FrameWindow(next)}
    catch{next.plain=true;next.frame(next.pending,true)}
  },10);
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){clearTimeout(primeTimer);cacheTrack?.screen?.retire(false,true);cacheTrack=null}
});
