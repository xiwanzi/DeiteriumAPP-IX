// The inspector steps through each film at its own cadence. It is opt-in,
// keeps native playback intact and saves the decoded frame at its own size.
// Certain native players change the reported frame size to the size of the
// controls after playback starts. Request a single full-size decode only
// when saving in that situation. Don't upscale an already reduced picture.
function filmStill(v,inspect=false){
  const canvas=document.createElement('canvas');
  canvas.width=v.videoWidth;canvas.height=v.videoHeight;
  const ctx=canvas.getContext('2d',{alpha:inspect});
  ctx.drawImage(v,0,0);
  // Every master here is opaque, including intentional black frames.
  if(inspect&&!ctx.getImageData(0,0,1,1).data[3])return null;
  return canvas;
}
function originalStill(url,time,fps,width,height,signal){
  return new Promise((resolve,reject)=>{
    const source=document.createElement('video');
    source.inert=true;
    source.setAttribute('aria-hidden','true');
    source.muted=source.playsInline=true;
    source.preload='auto';
    // Keep a layout box. A detached video has no drawable frame on WebKit.
    source.style.cssText='position:fixed;inset:0 auto auto 0;max-width:none;visibility:hidden;opacity:0;pointer-events:none;width:'+width+'px;height:'+height+'px';
    let complete=false,retry=0,scheduled;
    const finish=canvas=>{
      if(complete)return;
      complete=true;
      clearTimeout(timer);clearTimeout(scheduled);
      signal.removeEventListener('abort',cancel);
      source.oncanplay=source.onseeked=source.onerror=null;
      source.removeAttribute('src');
      source.load();
      source.remove();
      if(canvas)resolve(canvas);else reject(Error('Frame unavailable'));
    };
    const cancel=()=>finish(null);
    const timer=setTimeout(cancel,6800);
    signal.addEventListener('abort',cancel,{once:true});
    source.onerror=cancel;
    const inspect=()=>{
      if(complete)return;
      clearTimeout(scheduled);
      if(source.seeking||source.readyState<2){
        scheduled=setTimeout(inspect,60);
        return;
      }
      if(source.videoWidth===width&&source.videoHeight===height&&
         Math.abs(source.currentTime-time)<.81/fps){
        try{
          const frame=filmStill(source,true);
          if(frame){finish(frame);return}
        }catch{cancel();return}
      }
      // Some native decoders acknowledge the initial seek at time zero.
      // Reissue the same target once media loading has settled.
      if(++retry>3){cancel();return}
      scheduled=setTimeout(seek,120*retry);
    };
    const seek=()=>{
      if(complete)return;
      source.currentTime=time;
      scheduled=setTimeout(inspect,250);
    };
    source.onseeked=()=>{
      clearTimeout(scheduled);
      scheduled=setTimeout(inspect,36);
    };
    source.oncanplay=()=>{
      source.oncanplay=null;
      scheduled=setTimeout(seek,72);
    };
    document.body.append(source);
    source.src=url;
  });
}
function cinemaTools(video,src){
  const fps=filmRate(src);
  const inspector=$('.freezeFrame');
  const toggle=$('.snapshot');
  const cursor=$('input',inspector),number=$('output',inspector),grab=$('.take',inspector);
  const prev=$('.frameBefore',inspector),next=$('.frameAfter',inspector);
  let target=-1,sent=-1,limit=-1,alive=true;
  const byFile=location.protocol==='file:';
  const cancel=new AbortController();
  const saveLabel=grab.innerHTML;
  let saving=false,originalWidth=0,originalHeight=0;
  const rememberSize=()=>{
    if(video.videoWidth>originalWidth){
      originalWidth=video.videoWidth;
      originalHeight=video.videoHeight;
    }
  };
  video.addEventListener('loadedmetadata',rememberSize);
  rememberSize();
  if(byFile){
    grab.href='assets/'+src+'.mp4';
    grab.target='_blank';
    grab.rel='noopener';
    grab.title='在新标签中打开视频后，可使用播放器另存原片';
    grab.innerHTML='打开原片 '+icon('arr','out');
  }
  function readiness(){
    limit=Math.max(0,Math.round(video.duration*fps)-1);
    toggle.disabled=video.readyState<2||!Number.isFinite(limit)||limit<1;
    if(!toggle.disabled)cursor.max=limit;
  }
  video.addEventListener('loadeddata',readiness);
  video.addEventListener('durationchange',readiness);
  if(video.readyState>=2)readiness();
  function seek(){
    if(video.seeking||inspector.hidden||!alive)return;
    if(target!==sent){
      sent=target;
      video.currentTime=(target+.18)/fps;
    }else if(!byFile&&!saving){
      grab.disabled=false;
    }
  }
  video.addEventListener('seeked',seek);
  function show(n){
    target=Math.min(limit,Math.max(0,n));
    cursor.value=target;
    cursor.style.setProperty('--elapsed',100*target/limit+'%');
    number.textContent=String(target+1).padStart(3,'0')+' / '+(limit+1);
    cursor.setAttribute('aria-valuetext','第 '+(target+1)+' 帧');
    prev.disabled=target<=0;next.disabled=target>=limit;
    if(!byFile)grab.disabled=true;
    seek();
  }
  function back(){
    inspector.hidden=true;
    panel.classList.remove('photography');
    video.controls=true;
    toggle.focus({preventScroll:true});
    if(video.ended||target>=limit)video.currentTime=0;
    video.play().catch(()=>{});
    sent=-1;
  }
  toggle.onclick=()=>{
    video.pause();
    video.controls=false;
    inspector.hidden=false;
    panel.classList.add('photography');
    show(Math.floor(video.currentTime*fps));
    cursor.focus({preventScroll:true});
  };
  $('.continueFilm',inspector).onclick=back;
  prev.onclick=()=>show(target-1);
  next.onclick=()=>show(target+1);
  cursor.oninput=()=>show(Number(cursor.value));
  if(!byFile)grab.onclick=async()=>{
    if(saving||!video.videoWidth||video.seeking||!alive)return;
    const frame=target+1;
    grab.disabled=saving=true;
    grab.setAttribute('aria-busy','true');
    grab.textContent='保存中…';
    let failed=false;
    try{
      const output=originalWidth&&video.videoWidth!==originalWidth?
        await originalStill(video.currentSrc,(frame-1+.18)/fps,fps,originalWidth,originalHeight,cancel.signal):
        filmStill(video);
      const data=await new Promise(done=>output.toBlob(done,'image/png'));
      if(!alive)return;
      if(!data)throw Error('No PNG encoder');
      const link=document.createElement('a');
      link.download='IX-'+src+'-'+String(frame).padStart(3,'0')+'.png';
      link.href=URL.createObjectURL(data);
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      cue('reward');
    }catch{
      failed=true;
    }finally{
      saving=false;
      if(alive){
        grab.removeAttribute('aria-busy');
        grab.innerHTML=failed?'重新保存 '+icon('save'):saveLabel;
        grab.disabled=video.seeking||target!==sent;
      }
    }
  };
  const keys=e=>{
    if(inspector.hidden||e.target===cursor)return;
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();show(target+(e.key==='ArrowRight'?1:-1))}
  };
  panel.addEventListener('keydown',keys);
  return ()=>{
    alive=false;
    cancel.abort();
    video.removeEventListener('loadedmetadata',rememberSize);
    video.removeEventListener('seeked',seek);
    panel.removeEventListener('keydown',keys);
  };
}
function frameTools(){
  return '<div class="freezeFrame" hidden><button class="continueFilm">'+icon('play')+'继续播放</button>'+
    '<div class="frameControl"><button class="frameBefore" aria-label="前一帧">'+icon('arr','prev')+'</button>'+
    '<input type="range" aria-label="逐帧浏览" min="0" step="1"><button class="frameAfter" aria-label="后一帧">'+arrow+'</button></div>'+
    '<output class="mono"></output>'+(location.protocol==='file:'?'<a class="take"></a>':
      '<button class="take" disabled>保存画面 '+icon('save')+'</button>')+'</div>';
}
