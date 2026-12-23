// The scroll track has two modes. Manual browsing seeks to the latest requested
// frame, dropping obsolete requests. During a ride the video is the clock and
// the scroll position follows the same frames. Both directions share one asset.
// Keeps authored cues in 24 Hz units. The camera films also have real
// exposures at the half ticks for 48 Hz motion.
const filmRate=asset=>['contest','dominion','hotspot'].includes(asset)?60:['passage','transfer','lift-tall','sluice','canal','canal-tall','liftoff','liftoff-tall'].includes(asset)?48:24;
class FrameTrack {
  constructor(video, asset, length, fallback) {
    this.el = video;
    this.source = 'assets/' + asset + '.mp4';
    this.last = length-1;
    this.fps = filmRate(asset);
    this.density = this.fps/24;
    this.pending = 0;
    this.sent = -1;
    this.fail = fallback;
    this.running = false;
    video.addEventListener('loadedmetadata', () => this.seek());
    video.addEventListener('loadeddata', () => this.seek());
    video.addEventListener('seeked', () => {
      if (!video.seeking && (this.running || Math.abs(this.sent - this.pending) < 5)) this.showVideo();
      this.seek();
    });
    video.addEventListener('error', () => {
      this.failed = true;
      this.screen?.retire();
      video.classList.remove('ready');
      releaseHold(this);
      this.fail?.(this.pending);
      if(this.running&&ride?.track===this)resumeFromStill(ride);
    });
  }
  showVideo(){
    this.el.classList.add('ready');
    if(!this.screen)releaseHold(this);
  }
  switchSource(asset){
    const path='assets/'+asset+'.mp4';
    if(this.source===path)return;
    if(this.running)stopTravel();
    if(cacheTrack===this){this.screen?.retire();cacheTrack=null}
    releaseHold(this);
    this.source=path;
    this.sent=-1;
    this.failed=this.plain=false;
    this.el.classList.remove('ready');
    if(this.el.hasAttribute('src')){
      this.el.removeAttribute('src');
      this.el.load();
    }
  }
  frame(i,native=false) {
    if (this.running) return;
    this.pending = Math.max(0, Math.min(this.last, Math.round(i*this.density)/this.density));
    if (this.failed) {this.fail?.(this.pending);return}
    // The manual camera needs only the blocks around the requested time.
    // Don't wake the second decoder or fetch a full film in parallel.
    if(!native&&canQueue&&this.fps===48&&!this.plain&&!tour&&!ride){
      this.screen?.hint();
      return;
    }
    if (!this.el.hasAttribute('src')) {
      this.el.preload = 'auto';
      this.el.src = this.source;
    }
    if (this.sent === this.pending && this.el.readyState >= 2 && !this.el.seeking) this.showVideo();
    this.seek();
  }
  seek(nativeOnly=false) {
    if(!nativeOnly&&this.screen?.hint())return;
    const v = this.el;
    if (this.running || v.readyState < 1 || v.seeking || this.pending === this.sent || this.failed) return;
    this.sent = this.pending;
    v.currentTime = this.pending/24+.17/this.fps;
  }
}

// Ambient effects follow the camera only if the player turned on sound.
// Films in a dialog have independent controls and a separate final mix.
let ride = null;
const stems = {};
function syncStem(force = false) {
  if (!ride) return;
  const {sound, track, fx} = ride;
  const v = track.el;
  if (!soundOn || document.hidden || panel.open || v.paused || v.readyState < 3) {
    fx?.pause();
    return;
  }
  const stem = ride.fx || (ride.fx = stems[sound] || (stems[sound] = new Audio('assets/'+sound+'.mp3')));
  if (stem.paused || force || Math.abs(stem.currentTime-v.currentTime)>.18) {
    stem.currentTime = v.currentTime;
    stem.playbackRate = v.playbackRate;
    stem.volume = .47;
    if (stem.paused) stem.play().catch(()=>{});
  }
}
function endRide(completed=false) {
  if (!ride) return;
  const {track, raf, fx, switchUI, finish} = ride;
  ride = null;
  cancelAnimationFrame(raf);
  fx?.pause();
  const v = track.el;
  v.pause();
  v.playbackRate = 1;
  track.running = false;
  track.sent = track.pending = Math.min(track.last, Math.floor(v.currentTime*track.fps)/track.density);
  switchUI?.(false);
  if(!tour)tourButton(false);
  cuts.lastCabin=cuts.lastRiver=null;
  lastOpening=-1;
  lastStage=-999;
  requestPaint();
  if (completed) finish?.();
}
// A failed or blocked film can fall back to the same scroll interval. Keep
// the current chapter and leave the user free to take control at any point.
function resumeFromStill(run){
  if(run!==ride)return;
  endRide(!run.fallback);
  run.fallback?.();
}
function follow({track, first, last, sound, position, control, switchUI, finish, fallback, pace=1, continuous=false}) {
  stopTravel(continuous);
  if (reduce.matches || track.failed) {finish();return}
  first=Math.min(last,Math.max(0,first));
  const v=track.el;
  track.screen?.retire(false,true);
  track.frame(first,true);
  track.running=true;
  v.muted=true;
  v.currentTime=(first+.05)/24;
  v.playbackRate=pace;
  const run=ride={track, sound, switchUI, finish, fallback, control, raf:0};
  if(track===liftTrack)alignScore();
  switchUI?.(true);
  if(!tour)tourButton(true,true);
  let stamp=performance.now(), prev=-1;
  const frame=()=>{
    if (ride!==run) return;
    if (document.hidden || panel.open) {endRide();return}
    const now=performance.now(), n=Math.max(first,v.currentTime*24);
    if (!v.seeking && v.readyState>=2) {
      track.showVideo();
      const target=position(Math.min(n,last));
      if (Math.abs(scrollY-target)>.57) window.scrollTo(0,target);
      if (n>=last || v.ended) {endRide(true);return}
      if (n!==prev) {stamp=now;prev=n}
    }
    if (now-stamp>2600) {resumeFromStill(run);return}
    syncStem();
    run.raf=requestAnimationFrame(frame);
  };
  run.raf=requestAnimationFrame(frame);
  v.play().catch(()=>resumeFromStill(run));
}
// Inverse of smoothstep, used so scrubbing and film playback reach exactly
// the same launch altitude at the hand-off back to the mouse.
function inverseSmooth(x) {
  return .5+Math.sin(Math.asin(2*clamp(x)-1)/3);
}
