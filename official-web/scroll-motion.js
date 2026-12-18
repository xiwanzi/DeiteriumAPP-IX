const clamp=value=>Math.max(0,Math.min(1,value));
const easing='cubic-bezier(.215,.61,.355,1)';
function keyframes(layer){
  const distance=Math.min(100,innerWidth*.085),end={opacity:layer.opacity,transform:'none',clipPath:'inset(0 0 0 0)'};
  if(layer.type==='mast')return [{opacity:1,transform:`translateX(${innerWidth*.38}px)`},{opacity:1,transform:'none'}];
  if(layer.type==='left')return [{opacity:0,transform:`translateX(${-distance}px)`},end];
  if(layer.type==='right')return [{opacity:0,transform:`translateX(${distance}px)`},end];
  if(layer.type==='image-left')return [{opacity:1,transform:`translateX(${-distance*.7}px)`,clipPath:'inset(0 100% 0 0)'},end];
  if(layer.type==='image-right')return [{opacity:1,transform:`translateX(${distance*.7}px)`,clipPath:'inset(0 0 0 100%)'},end];
  if(layer.type==='signal-up')return [{opacity:1,transform:'translateY(100%)',clipPath:'inset(100% 0 0 0)'},end];
  if(layer.type==='mask')return [{opacity:1,transform:'translateY(48px)',clipPath:'inset(0 0 100% 0)'},end];
  if(layer.type==='line')return [{opacity:layer.opacity,transform:'scaleX(0)'},end];
  if(layer.type==='vertical')return [{opacity:layer.opacity,transform:'scaleY(0)'},end];
  if(layer.type==='fade')return [{opacity:0},end];
  if(layer.type==='scene')return [{opacity:0,transform:'translateY(24px)'},end];
  if(layer.type==='summary-up')return [{opacity:0,transform:'translateY(100px)'},end];
  return [{opacity:0,transform:'translateY(64px)'},end];
}
export function createScrollMotion({container,footer,reduced,isReady}){
  const groups=[],animations=new Set();let frame=0;
  const layer=(element,type='up',from=0,to=.6)=>({element,type,from,to});
  function add(root,plan){
    root.classList.add('scroll-group');root.dataset.scrollState='waiting';
    const layers=plan.filter(l=>l.element).map(l=>{
      l.opacity=Number(getComputedStyle(l.element).opacity);l.animation=null;l.progress=-1;
      l.element.classList.add('scroll-layer');l.element.dataset.scrollType=l.type;l.element.dataset.scrollPhase=String(l.from);
      return l;
    });
    const group={root,layers,progress:0,target:0,engine:!root.matches('[data-lore]')};groups.push(group);
    root.addEventListener('focusin',event=>{
      if(event.target.matches(':focus-visible')&&group.progress<.99){root.scrollIntoView({block:'start',behavior:'instant'});queue()}
    });
  }
  const stage=container.querySelector('[data-lore]'),caption=stage.querySelector('.lore-caption'),detail=stage.querySelector('.lore-detail');
  add(stage,[layer(stage.querySelector('.lore-blueprint'),'image-left',0,.35),layer(stage.querySelector('.lore-cloud-layer'),'scene',0,.42),
    ...[...caption.children].map((e,i)=>layer(e,i+1<3?'left':'up',.08+(i+1)*.045,.42+(i+1)*.06)),
    ...[...detail.children].map((e,i)=>layer(e,i===1?'right':i===2?'line':'up',.18+i*.055,.58+i*.07)),layer(stage.querySelector('.lore-read'),'left',.6,1)]);
  const interfaceLayers=groups[0].layers.filter(l=>l.element.matches('.lore-detail-heading'));
  // The title and subtitle share this layer. Start building when they settle;
  // the selector and remaining information can continue entering.
  const interfaceSettled=.85;
  const interfaceComplete=()=>interfaceLayers.every(l=>l.progress>=interfaceSettled);
  stage.dataset.loreInterfaceReady='false';
  stage.loreInterfaceComplete=()=>{
    const r=stage.getBoundingClientRect(),start=innerHeight*.9,end=Math.max(80,innerHeight*.12);
    return r.width>0&&(reduced()||clamp((start-r.top)/(start-end))>=Math.max(...interfaceLayers.map(l=>l.from+interfaceSettled*(l.to-l.from))))&&interfaceComplete();
  };
  const intro=container.querySelector('.world-intro'),summary=container.querySelector('.world-summary');
  const atmosphere=container.querySelector('.world-cover-atmosphere');
  const fitAtmosphere=()=>{
    const paper=getComputedStyle(summary),scale=parseFloat(paper.zoom)||1;
    atmosphere.style.height=`${intro.offsetHeight+stage.offsetHeight+parseFloat(paper.getPropertyValue('--archive-corner-depth'))*scale}px`;
  };
  fitAtmosphere();const atmosphereSize=new ResizeObserver(fitAtmosphere);atmosphereSize.observe(intro);atmosphereSize.observe(stage);
  add(intro,[layer(intro.querySelector('.world-intro-accent'),'right',0,.16),layer(intro.querySelector('.world-intro-art img'),'intro-scene',.04,.54),layer(intro.querySelector('.world-intro-art figcaption'),'right',.35,.65),
    layer(intro.querySelector('.intro-word-one'),'right',.16,.4),layer(intro.querySelector('.intro-word-two'),'right',.34,.6),
    layer(intro.querySelector('.intro-reflection-one'),'fade',.6,.8),layer(intro.querySelector('.intro-reflection-two'),'fade',.8,1),
    layer(intro.querySelector('.world-intro-note'),'right',.48,.75),layer(intro.querySelector('.world-intro-label'),'right',.62,.9),
    ...[...intro.querySelectorAll('.world-intro-lines i')].map((e,i)=>layer(e,'line',i*.05,.3+i*.05))]);
  add(summary.querySelector('.summary-opening'),[layer(summary.querySelector('.summary-header'),'summary-up',0,.5),layer(summary.querySelector('.summary-heading'),'summary-up',.15,.65)]);
  // Later setting content keeps its original y:100 -> 0, power2.out timing,
  // start "10% 80%", end "bottom bottom", and scrub:1 (expo).
  add(summary,[...[...summary.querySelectorAll('.summary-grid i')].map((e,i)=>layer(e,'summary-up',.1+i*.025,.44+i*.025)),
    layer(summary.querySelector('.summary-background'),'summary-up',.15,.6),
    ...[...summary.querySelectorAll('.summary-columns article')].flatMap(a=>[...a.children].map((e,j)=>layer(e,'summary-up',j===0?.4:.6,j===0?.6:.8))),
    layer(summary.querySelector('.summary-quote'),'summary-up',.6,.8),layer(summary.querySelector('.world-more'),'summary-up',.8,1)]);
  const play=container.querySelector('#flow-play'),head=play.querySelector('.page-head');
  const marquee=play.querySelector('.gameplay-marquee'),mast=marquee.querySelector('.mast-track'),mastItems=[...mast.children];
  const fitMast=()=>marquee.style.setProperty('--title-unit',`${innerWidth/(innerWidth<innerHeight?67.5:160)}px`);fitMast();
  add(marquee,[layer(mast,'mast',0,1)]);
  add(head,[...[...head.children].map((e,i)=>layer(e,'up',.08+(i+1)*.06,.6+(i+1)*.06))]);
  for(const article of play.querySelectorAll('.path-spread')){
    const index=article.querySelector('.path-index'),gallery=article.querySelector('.play-gallery'),media=article.querySelector('.play-media'),figure=article.querySelector('figure'),text=article.querySelector('.path-text');
    const side=article.dataset.mediaSide,other=side==='right'?'left':'right';
    const rule=document.createElement('i');rule.className='motion-section-rule';rule.setAttribute('aria-hidden','true');article.append(rule);
    add(article,[layer(rule,'line',0,.3),layer(index,other,.04,.48),layer(article.querySelector('.path-sketch'),other,.22,.72),layer(text,other,.15,.68)]);
    add(figure,[layer(figure,'picture-block',0,.9)]);
  }
  const faq=container.querySelector('#flow-faq'),faqHead=faq.querySelector('.page-head');
  add(faqHead,[layer(faqHead.querySelector('.page-scene'),'right',0,.8),...['.page-title','.page-en','.page-lead'].map((q,i)=>layer(faqHead.querySelector(q),i===0?'mask':'up',.19+i*.07,.68+i*.08))]);
  const faqBody=faq.querySelector('.flow-faq'),faqFrames=[];
  for(const detail of faq.querySelectorAll('.faq details')){
    const frame=document.createElement('div');frame.className='faq-scroll-frame';detail.before(frame);frame.append(detail);
    faqFrames.push(frame);
  }
  // A single reading block: every question settles with the archive guidance,
  // independent of the last row's distance from the footer.
  const arrival=faq.querySelector('.faq-arrival');
  add(faqBody,[...faqFrames.map(frame=>layer(frame.firstElementChild,'up',.1,.7)),...[...arrival.children].map((e,i)=>layer(e,i===0?'image-right':'right',.1,.7))]);
  groups[groups.length-1].aliases=[arrival,...faqFrames,...faqFrames.map(frame=>frame.firstElementChild)];
  // Footer identity and notices remain visible in normal document flow.
  function seek(l,progress){
    const value=clamp((progress-l.from)/(l.to-l.from));
    if(Math.abs(value-l.progress)<.00001)return;l.progress=value;l.element.dataset.scrollProgress=value.toFixed(4);
    l.element.style.pointerEvents=value===0?'none':'';
    if(value>=1){if(l.animation){l.animation.cancel();animations.delete(l.animation);l.animation=null}return}
    if(!l.animation){l.animation=l.element.animate(keyframes(l),{duration:1000,easing:l.type==='mast'?'linear':easing,fill:'both'});l.animation.pause();animations.add(l.animation)}
    l.animation.currentTime=value*1000;
  }
  const summaryGroup=groups.find(g=>g.root===summary),gsap=window.gsap,ScrollTrigger=window.ScrollTrigger;
  const mobileCopy=[...summary.querySelectorAll('.summary-columns h3,.summary-columns p,.summary-quote,.world-more')];
  let stackedSummary=false;
  let mobileCopyTimelines=[];
  gsap.registerPlugin(ScrollTrigger);
  // Endfield's repeating SVG uses full-document progress: -300p modulo 120%,
  // with copies 120% apart. The extra offscreen copy keeps the right edge filled
  // before the modulo wraps; the phase stays aligned to our reading row.
  let mastPhase=0;
  const mastCenterPercent=()=>{
    const width=mastItems[0].getBoundingClientRect().width,glyphs=mastItems[0].querySelectorAll('g path');
    const letter=innerWidth<innerHeight||reduced()?0:glyphs[6].getBoundingClientRect().left-glyphs[5].getBoundingClientRect().left;
    return 100*((marquee.clientWidth-width)/2+letter)/Math.max(1,width);
  };
  function placeMast(progress){
    if(innerWidth<=760){mastItems.forEach(item=>item.style.transform='none');return;}
    const centered=reduced();
    const cycle=centered?120-mastCenterPercent():((300*progress+mastPhase)%120+120)%120;
    mastItems.forEach((item,i)=>item.style.transform=`translate3d(${i*120-cycle}%,0,0)`);
  }
  function alignMast(){
    fitMast();
    if(!marquee.clientWidth||!mastItems[0].offsetWidth)return;
    const centerScroll=marquee.getBoundingClientRect().top+scrollY+parseFloat(getComputedStyle(marquee).paddingTop)+mast.offsetHeight/2-innerHeight/2;
    mastPhase=120-mastCenterPercent()-300*centerScroll/Math.max(1,ScrollTrigger.maxScroll(window));
    placeMast(marquee.scrollTimeline?.progress()||0);
  }
  function publish(group,timeline){
    const p=timeline.progress();group.progress=p;group.target=timeline.scrollTrigger?.progress||0;
    group.root.dataset.scrollState=p===0?'waiting':p===1?'entered':'entering';group.root.dataset.scrollProgress=p.toFixed(4);
    for(const l of group.layers){
      if(group===summaryGroup&&stackedSummary&&mobileCopy.includes(l.element))continue;
      const value=clamp(((group===summaryGroup?p:timeline.time())-l.from)/(l.to-l.from));
      if(value===l.progress)continue;l.progress=value;l.element.dataset.scrollProgress=value.toFixed(4);
      l.element.style.pointerEvents=value===0?'none':'';
    }
  }
  function bind(group,options){
    let timeline;
    timeline=gsap.timeline({scrollTrigger:{trigger:group.root,start:'top 90%',end:'top 12%',scrub:1,toggleActions:'restart pause resume reverse',invalidateOnRefresh:true,onRefresh:()=>{if(group.root===marquee)alignMast();if(timeline)publish(group,timeline)},...options},onUpdate:()=>{if(timeline)publish(group,timeline)}});
    group.timeline=timeline;group.root.scrollTimeline=timeline;
    for(const alias of group.aliases||[])alias.scrollTimeline=timeline;
    return timeline;
  }
  function nativeLayer(timeline,l){
    if(l.type==='mast'){
      const driver={progress:0};timeline.fromTo(driver,{progress:0},{progress:1,duration:1,ease:'none',onUpdate:()=>placeMast(driver.progress)},0);return;
    }
    if(l.type==='intro-scene'){
      timeline.fromTo(l.element,{x:()=>-Math.min(160,innerWidth*.32),y:0,opacity:l.opacity*.55},{x:0,y:0,opacity:l.opacity,duration:l.to-l.from,ease:'power2.out',force3D:true},l.from);return;
    }
    if(l.type==='picture-block'){
      const side=l.element.closest('.path-spread').dataset.mediaSide;
      timeline.fromTo(l.element,{x:()=>{const r=l.element.getBoundingClientRect(),x=Number(gsap.getProperty(l.element,'x'))||0;return side==='right'?innerWidth-(r.left-x)+24:-(r.right-x+24)},opacity:1},{x:0,opacity:1,duration:.9,ease:'power3.out',force3D:true},0);return;
    }
    const [start,end]=keyframes(l);
    // Explicit polygon coordinates avoid inset() shorthand changing its number
    // of components in computed CSS, which breaks first-pass GSAP interpolation.
    const masks={
      'image-left':'polygon(0% 0%,0% 0%,0% 100%,0% 100%)',
      'image-right':'polygon(100% 0%,100% 0%,100% 100%,100% 100%)',
      mask:'polygon(0% 0%,100% 0%,100% 0%,0% 0%)',
      'signal-up':'polygon(0% 100%,100% 100%,100% 100%,0% 100%)',
    };
    if(masks[l.type]){start.clipPath=masks[l.type];end.clipPath='polygon(0% 0%,100% 0%,100% 100%,0% 100%)'}else delete end.clipPath;
    if(l.type==='down')start.transform='translateY(-50px)';
    const from={...start};if(start.transform)from.transform=()=>l.type==='down'?'translateY(-50px)':keyframes(l)[0].transform;
    timeline.fromTo(l.element,from,{...end,duration:l.to-l.from,ease:['line','vertical','signal-up'].includes(l.type)?'power3.inOut':'power2.out',force3D:true},l.from);
  }
  const motionContext=gsap.matchMedia();
  motionContext.add({motion:'(prefers-reduced-motion: no-preference)',stacked:'(max-width:760px)'},context=>{
    if(!context.conditions.motion)return;
    stackedSummary=context.conditions.stacked;
    const visibleAlpha=e=>Number(getComputedStyle(e).opacity);
    const move=(timeline,elements,position)=>timeline.fromTo(elements,{y:100,opacity:0},{y:0,opacity:1,ease:'power2.out',duration:.5,force3D:true},position);
    // Long archive copy must finish entering before its opening paragraphs scroll past.
    const timeline=bind(summaryGroup,{start:'10% 80%',end:()=>summary.getBoundingClientRect().height>innerHeight?'top 10%':'bottom bottom'});
    // The opening has its own earlier trigger; later content keeps this timeline.
    if(stackedSummary){
      // Follow the single-column reading order: each heading/paragraph enters
      // at its own viewport position, including reverse scrolling.
      for(const element of mobileCopy){
        const sequence=gsap.timeline({scrollTrigger:{trigger:element,start:'top 92%',end:'top 65%',scrub:1,invalidateOnRefresh:true}});
        move(sequence,element,0);mobileCopyTimelines.push(sequence);
      }
    }else{
      move(timeline,[...summary.querySelectorAll('.summary-columns h3')],1);
      move(timeline,[...summary.querySelectorAll('.summary-columns p'),summary.querySelector('.summary-quote')],1.5);
      move(timeline,summary.querySelector('.world-more'),2);
    }
    // Decorative layers join the upward movement without extending the content timeline.
    for(const element of [...summary.querySelectorAll('.summary-grid i'),summary.querySelector('.summary-background')]){
      const alpha=visibleAlpha(element);timeline.fromTo(element,{y:100,opacity:0},{y:0,opacity:alpha,ease:'power2.out',duration:1,force3D:true},0);
    }
    summary.summaryTimeline=timeline;
    for(const group of groups.filter(g=>g.engine&&g!==summaryGroup)){
      if(stackedSummary&&group.root===marquee){
        placeMast(0);group.progress=1;group.target=1;group.root.dataset.scrollState='entered';
        continue;
      }
      const picture=group.layers[0]?.type==='picture-block';
      const options=group.root.classList.contains('summary-opening')?{trigger:summary,start:'top bottom',end:'top 65%'}:picture?{start:'top 105%',end:'bottom top',scrub:false,toggleActions:'play none play reverse'}:group.root===head?{start:'top 98%',end:'top 18%',scrub:.8}:group.root===faqBody?{start:'top 100%',end:'top 70%'}:group.root===intro?{start:'top 90%',end:'bottom 50%'}:group.root===marquee?{trigger:document.documentElement,start:0,end:'max',scrub:true}:group.root===footer?{start:'top bottom',end:'bottom bottom'}:{};
      const sequence=bind(group,options);
      group.layers.forEach(l=>nativeLayer(sequence,l));publish(group,sequence);
      if(picture)group.exitTrigger=ScrollTrigger.create({trigger:group.root,start:'top 90%',end:'bottom top',onLeaveBack:()=>sequence.reverse(),onEnter:()=>sequence.play()});
    }
    ScrollTrigger.refresh();
    return ()=>{mobileCopyTimelines=[];stackedSummary=false;delete summary.summaryTimeline;mastItems.forEach(item=>item.style.transform='');for(const group of groups.filter(g=>g.engine)){delete group.root.scrollTimeline;for(const alias of group.aliases||[])delete alias.scrollTimeline;group.timeline=null;group.exitTrigger=null;group.progress=1;for(const l of group.layers){l.progress=-1;l.element.style.pointerEvents=''}}};
  });
  motionContext.add('(prefers-reduced-motion: reduce)',()=>{
    for(const group of groups.filter(g=>g.engine)){
      gsap.set(group.layers.map(l=>l.element),{clearProps:'transform,opacity,clipPath,pointerEvents'});
      // Keep the final chapter visible when the horizontal prologue is disabled.
      if(group.root===marquee)placeMast(0);
      group.progress=1;group.target=1;group.root.dataset.scrollState='entered';group.root.dataset.scrollProgress='1';
    }
  });
  const menuLine=()=>container.ownerDocument.querySelector('#menuBtn').getBoundingClientRect();
  const introTheme=ScrollTrigger.create({trigger:intro.querySelector('.world-intro-frame'),start:()=>`top ${menuLine().bottom-16}px`,end:()=>`bottom ${menuLine().top+20}px`,onToggle:self=>document.documentElement.classList.toggle('intro-reading',self.isActive&&document.documentElement.dataset.layout==='flow')});
  const paperTheme=ScrollTrigger.create({trigger:summary,start:()=>`top ${menuLine().top+32-parseFloat(getComputedStyle(summary).getPropertyValue('--archive-corner-depth'))}px`,end:()=>`bottom ${menuLine().top+32}px`,onToggle:self=>document.documentElement.classList.toggle('paper-reading',self.isActive&&document.documentElement.dataset.layout==='flow')});
  function refresh(){
    frame=0;if(!isReady()||document.documentElement.classList.contains('menu-visible'))return;
    document.documentElement.classList.toggle('motion-reduced',reduced());
    // Read geometry in one pass before writing animation state.
    const geometry=groups.filter(g=>!g.engine).map(group=>({group,rect:group.root.getBoundingClientRect()}));
    for(const {group,rect} of geometry){
      if(document.documentElement.dataset.layout!=='flow'&&group.root!==footer)continue;
      if(!rect.width||!rect.height)continue;
      const start=group.root===footer?innerHeight:innerHeight*.9;
      const end=group.root===footer?Math.max(0,innerHeight-rect.height):Math.max(80,innerHeight*.12);
      const progress=reduced()?1:clamp((start-rect.top)/(start-end));group.target=progress;group.progress=progress;
      const state=progress===0?'waiting':progress===1?'entered':'entering';if(group.root.dataset.scrollState!==state)group.root.dataset.scrollState=state;
      group.root.dataset.scrollProgress=progress.toFixed(4);group.layers.forEach(l=>seek(l,progress));
      if(group.root===stage){
        const interfaceReady=interfaceComplete(),value=String(interfaceReady);
        if(stage.dataset.loreInterfaceReady!==value){stage.dataset.loreInterfaceReady=value;if(interfaceReady)stage.lorePointcloud?.draw()}
      }
    }
  }
  function queue(){if(!frame)frame=requestAnimationFrame(refresh)}
  addEventListener('scroll',queue,{passive:true});
  addEventListener('resize',()=>{fitMast();for(const g of groups)if(!g.engine)for(const l of g.layers){if(l.animation){l.animation.cancel();animations.delete(l.animation);l.animation=null}l.opacity=Number(getComputedStyle(l.element).opacity);l.progress=-1}if(reduced())placeMast(0);queue()});
  function refreshTriggers(){requestAnimationFrame(()=>{
    container.smoothScroller?.resize();
    for(const timeline of mobileCopyTimelines){if(document.documentElement.dataset.layout==='flow')timeline.scrollTrigger.enable(false,false);else timeline.scrollTrigger.disable(false,false)}
    for(const group of groups.filter(g=>g.engine))for(const trigger of [group.timeline?.scrollTrigger,group.exitTrigger]){if(document.documentElement.dataset.layout==='flow'||group.root===footer)trigger?.enable(false,false);else trigger?.disable(false,false)}
    if(document.documentElement.dataset.layout==='flow'){introTheme.enable(false,false);paperTheme.enable(false,false)}else {introTheme.disable(false,false);paperTheme.disable(false,false);document.documentElement.classList.remove('intro-reading','paper-reading')}
    ScrollTrigger.refresh();
  })}
  new MutationObserver(()=>{queue();refreshTriggers()}).observe(document.documentElement,{attributes:true,attributeFilter:['data-layout']});
  new MutationObserver(records=>{if(records.some(r=>r.target.matches('details')&&!r.target.classList.contains('is-animating')))refreshTriggers()}).observe(faq,{subtree:true,attributes:true,attributeFilter:['class','open']});
  let menuWasVisible=document.documentElement.classList.contains('menu-visible');
  new MutationObserver(()=>{const visible=document.documentElement.classList.contains('menu-visible');queue();if(menuWasVisible&&!visible)refreshTriggers();menuWasVisible=visible}).observe(document.documentElement,{attributes:true,attributeFilter:['class']});
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',queue);
  document.documentElement.classList.add('motion-ready');queue();
  const controller={refresh:queue,refreshHeader:()=>{introTheme.refresh();paperTheme.refresh()},finishVisible:queue,getState:()=>({scrubbed:true,summaryEngine:'GSAP '+gsap.version,activeAnimations:animations.size,groups:groups.map(g=>({name:g.root.dataset.flow||g.root.className,state:g.root.dataset.scrollState,progress:g.progress,target:g.target,engine:g.engine,layers:g.layers.length,phases:g.layers.map(l=>({type:l.type,from:l.from,to:l.to,progress:l.progress}))}))})};
  container.scrollMotion=controller;return controller;
}
