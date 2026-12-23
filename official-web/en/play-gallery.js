export function createPlayGalleries({reduced}){
  return [...document.querySelectorAll('#flow-play [data-play-gallery]')].map(gallery=>{
    const slides=[...gallery.querySelectorAll('.gallery-slide')],buttons=[...gallery.querySelectorAll('button')];
    const visual=gallery.querySelector('.gallery-visual'),scan=gallery.querySelector('.gallery-scan');
    const caption=gallery.closest('figure').querySelector('.gallery-caption');
    let index=0,busy=false,generation=0,animations=[],touch=null;
    const normalize=value=>(value%slides.length+slides.length)%slides.length;
    const decode=async slide=>{const img=slide.querySelector('img');img.loading='eager';await img.decode()};
    function setBusy(value){
      busy=value;gallery.dataset.galleryBusy=String(value);gallery.setAttribute('aria-busy',String(value));
      buttons.forEach(button=>button.setAttribute('aria-disabled',String(value)));
    }
    function paint(){
      gallery.dataset.galleryIndex=String(index);
      slides.forEach((slide,i)=>{slide.classList.toggle('is-current',i===index);slide.classList.remove('is-leaving');slide.setAttribute('aria-hidden',String(i!==index))});
      caption.querySelector('[data-gallery-count]').textContent=`${String(index+1).padStart(2,'0')} / ${String(slides.length).padStart(2,'0')}`;
      const mobileCount=gallery.closest('.path-spread').querySelector('[data-gallery-pagination]');
      if(mobileCount)mobileCount.textContent=`${index+1} / ${slides.length}`;
      caption.querySelector('[data-gallery-title]').textContent=slides[index].dataset.title;
      caption.querySelector('[data-gallery-source]').textContent=slides[index].dataset.source;
    }
    function freeze(){
      generation++;animations.forEach(animation=>animation.cancel());animations=[];
      paint();setBusy(false);
    }
    async function select(value){
      if(busy||document.documentElement.dataset.routing==='true')return false;
      const next=normalize(value);if(next===index)return false;
      const token=++generation;setBusy(true);
      try{await decode(slides[next])}catch{
        if(token===generation){setBusy(false);gallery.dispatchEvent(new CustomEvent('gallery-image-error',{detail:{src:slides[next].querySelector('img').src}}))}
        return false;
      }
      if(token!==generation)return false;
      const previous=index,forward=next===normalize(index+1),outgoing=slides[previous],incoming=slides[next];
      index=next;paint();outgoing.classList.add('is-leaving');
      if(reduced()){setBusy(false);outgoing.classList.remove('is-leaving');return true}
      const duration=720,easing='cubic-bezier(.64,0,.18,1)',width=visual.clientWidth;
      animations=[
        incoming.animate([{clipPath:forward?'inset(0 100% 0 0)':'inset(0 0 0 100%)'},{clipPath:'inset(0 0 0 0)'}],{duration,easing,fill:'both'}),
        outgoing.animate([{transform:'translateX(0)'},{transform:`translateX(${forward?-2:2}%)`}],{duration,easing,fill:'both'}),
        scan.animate([{transform:`translateX(${forward?0:width}px)`,opacity:.9},{transform:`translateX(${forward?width:0}px)`,opacity:0}],{duration,easing,fill:'both'}),
        caption.animate([{opacity:.2,transform:'translateY(8px)'},{opacity:1,transform:'translateY(0)'}],{duration:500,easing:'cubic-bezier(.22,.61,.36,1)',fill:'both'}),
      ];
      await Promise.all(animations.map(animation=>animation.finished.catch(()=>{})));
      if(token!==generation)return false;
      animations.forEach(animation=>animation.cancel());animations=[];paint();setBusy(false);return true;
    }
    buttons.forEach(button=>{
      const step=Number(button.dataset.galleryStep);
      button.addEventListener('click',()=>select(index+step));
      const preload=()=>decode(slides[normalize(index+step)]).catch(()=>{});
      button.addEventListener('pointerenter',preload);button.addEventListener('focus',preload);
    });
    gallery.addEventListener('keydown',event=>{
      const target={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:slides.length-1}[event.key];
      if(target===undefined)return;event.preventDefault();event.stopPropagation();select(target);
    });
    visual.addEventListener('touchstart',event=>{touch=event.touches.length===1?{x:event.touches[0].clientX,y:event.touches[0].clientY}:null},{passive:true});
    visual.addEventListener('touchend',event=>{
      if(!touch)return;const end=event.changedTouches[0],dx=end.clientX-touch.x,dy=end.clientY-touch.y;
      if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(dy)*1.5)select(index+(dx<0?1:-1));touch=null;
    },{passive:true});
    visual.addEventListener('touchcancel',()=>{touch=null},{passive:true});
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',()=>{if(reduced())freeze()});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)freeze()});
    const controller={select,freeze,getState:()=>({index,busy,count:slides.length,generation,animations:animations.length})};
    gallery.playGallery=controller;paint();setBusy(false);return controller;
  });
}

// Keep every gameplay spread in document order; only rearrange its mobile rail
// and its existing photo controls. Markers restore the exact desktop structure.
export function createMobilePlayLayout(){
  const section=document.querySelector('#flow-play'),paths=section.querySelector('.paths');
  const query=matchMedia('(max-width:760px)');
  const rail=document.createElement('div');rail.className='mobile-play-heading-rail';rail.setAttribute('aria-hidden','true');rail.innerHTML='<span>GAMEPLAY</span>';section.prepend(rail);
  const items=[...paths.querySelectorAll('.path-spread')].map(article=>{
    const gallery=article.querySelector('.play-gallery'),spine=article.querySelector('.media-spine'),controls=article.querySelector('.gallery-controls');
    const count=document.createElement('span');count.dataset.galleryPagination='';count.setAttribute('aria-hidden','true');controls.insertBefore(count,controls.lastElementChild);
    const state=gallery.playGallery.getState();count.textContent=`${state.index+1} / ${state.count}`;
    const spinePlace=document.createComment('desktop media spine'),controlsPlace=document.createComment('desktop photo controls');
    spine.before(spinePlace);controls.before(controlsPlace);
    controls.setAttribute('role','group');controls.setAttribute('aria-label',article.querySelector('h3').textContent+' image controls');
    controls.addEventListener('keydown',event=>{
      if(!query.matches)return;
      const {index,count}=gallery.playGallery.getState(),next={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:count-1}[event.key];
      if(next===undefined)return;event.preventDefault();event.stopPropagation();gallery.playGallery.select(next);
    });
    return {article,spine,controls,spinePlace,controlsPlace};
  });
  function layout(){
    paths.toggleAttribute('data-mobile-layout',query.matches);
    for(const {article,spine,controls,spinePlace,controlsPlace} of items){
      if(query.matches){article.prepend(spine);article.append(controls)}
      else {spinePlace.after(spine);controlsPlace.after(controls)}
    }
    requestAnimationFrame(()=>{document.querySelector('.home').smoothScroller?.resize();window.ScrollTrigger?.refresh()});
  }
  query.addEventListener('change',layout);layout();
}
