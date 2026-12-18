export function createSmoothScroll({root,menu,lightbox,reduced,isReady}){
  let lenis=null,frame=0;
  const desktop=()=>innerWidth>=1200&&innerWidth/innerHeight>=1.2;
  const syncDesktopScale=()=>root.style.setProperty('--desktop-ui-scale',String(innerWidth/2048));
  syncDesktopScale();
  // Keep the same reading position when the effective CSS viewport changes.
  const readingSections=[...document.querySelectorAll('#hero,.world-intro,.lore-stage,.world-summary,#flow-play,#flow-faq,#siteFooter')];
  let viewport={width:innerWidth,height:innerHeight,desktop:desktop()},readingAnchor=null,resizeFrame=0;
  function rememberReadingPosition(){
    if(resizeFrame||innerWidth!==viewport.width||innerHeight!==viewport.height||!isReady()||root.dataset.layout!=='flow')return;
    const visible=readingSections.map(element=>({element,rect:element.getBoundingClientRect()})).filter(item=>item.rect.height>0);
    const item=visible.find(item=>item.rect.top<=1&&item.rect.bottom>1);
    readingAnchor=item?{element:item.element,fraction:Math.max(0,-item.rect.top/item.rect.height)}:null;
  }
  addEventListener('scroll',rememberReadingPosition,{passive:true});
  addEventListener('resize',()=>{
    const preserve=viewport.desktop&&desktop()&&isReady()&&root.dataset.layout==='flow'&&!root.classList.contains('menu-visible')&&!root.classList.contains('lock');
    if(preserve)root.dataset.viewportResizing='true';
    syncDesktopScale();cancelAnimationFrame(resizeFrame);
    resizeFrame=requestAnimationFrame(()=>{
      resizeFrame=requestAnimationFrame(()=>{
        resizeFrame=0;resize();
        if(preserve&&readingAnchor){
          const {element,fraction}=readingAnchor,rect=element.getBoundingClientRect();
          const progress=element.matches('.lore-stage')&&fraction<.025?0:fraction;
          const target=element.matches('.lore-stage')&&progress===0?Math.floor(rect.top+scrollY):rect.top+scrollY+rect.height*progress;
          if(lenis&&!reduced())lenis.scrollTo(target,{immediate:true,force:true});
          else window.scrollTo({top:target,behavior:'instant'});
          window.ScrollTrigger?.update();
        }
        viewport={width:innerWidth,height:innerHeight,desktop:desktop()};
        resizeFrame=requestAnimationFrame(()=>{
          resizeFrame=0;delete root.dataset.viewportResizing;rememberReadingPosition();
        });
      });
    });
  });
  for(const element of [menu,lightbox,...document.querySelectorAll('.atlas-map')])if(element)element.setAttribute('data-lenis-prevent','');
  function raf(time){frame=0;if(!lenis)return;lenis.raf(time);frame=requestAnimationFrame(raf)}
  function reset(){lenis?.scrollTo(scrollY,{immediate:true,force:true})}
  function resize(){
    if(!lenis)return;lenis.resize();
    if(lenis.targetScroll>lenis.limit||lenis.animatedScroll>lenis.limit)reset();
  }
  function sync(){
    if(reduced()){
      if(lenis){lenis.destroy();lenis=null;cancelAnimationFrame(frame);frame=0}
      return;
    }
    if(!lenis){
      // Girls' Frontline 2 uses Lenis 1.0.27 with these default settings.
      lenis=new window.Lenis({lerp:.1,smoothWheel:true,smoothTouch:false,syncTouch:false,wheelMultiplier:1,touchMultiplier:1,normalizeWheel:false});
      lenis.on('scroll',()=>window.ScrollTrigger?.update());
      frame=requestAnimationFrame(raf);
    }
    const locked=!isReady()||root.classList.contains('lock')||root.classList.contains('menu-visible');
    if(locked&&!lenis.isStopped){reset();lenis.stop()}
    else if(!locked&&lenis.isStopped){lenis.start();resize();reset()}
  }
  new MutationObserver(sync).observe(root,{attributes:true,attributeFilter:['class']});
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',sync);
  addEventListener('keydown',event=>{
    if(!lenis||!['Home','End','PageUp','PageDown','ArrowUp','ArrowDown',' '].includes(event.key))return;
    const target=event.target;
    if(target instanceof Element&&(target.closest('input,textarea,select,button,a,summary,[contenteditable],[data-play-gallery]')))return;
    // Let the browser handle keyboard scrolling without a pending wheel target.
    reset();
  },{capture:true});
  sync();
  const controller={
    resize,
    scrollTo(target,{immediate=false}={}){
      if(lenis&&!reduced()){resize();lenis.scrollTo(target,{immediate,force:true})}
      else window.scrollTo({top:target,behavior:immediate||reduced()?'instant':'smooth'});
    },
    getState:()=>lenis?{version:window.lenisVersion,active:!lenis.isStopped,actual:lenis.actualScroll,animated:lenis.animatedScroll,target:lenis.targetScroll,limit:lenis.limit,lerp:lenis.options.lerp,smoothWheel:lenis.options.smoothWheel,smoothTouch:lenis.options.smoothTouch,scrolling:lenis.isScrolling}:{active:false,reduced:reduced()},
  };
  document.querySelector('.home').smoothScroller=controller;rememberReadingPosition();return controller;
}
