(() => {
  'use strict';
  const $ = (selector, context = document) => context.querySelector(selector);
  const $$ = (selector, context = document) => [...context.querySelectorAll(selector)];
  const root = document.documentElement;
  const cfg = window.SITE_CONFIG || {};
  const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
  const reduced = () => motionQuery.matches;
  const wait = ms => new Promise(resolve => setTimeout(resolve, reduced() ? 0 : ms));
  const main = $('#main');
  let smoothScroll;
  const header = $('#topline');
  let headerMotion,headerLastY=scrollY,headerDirection=0,headerGate=0,headerTimer;
  function showHeader(visible){
    if(!headerMotion)return;
    root.dataset.headerState=visible?'visible':'hidden';
    header.inert=!visible;
    if(reduced())headerMotion.progress(visible?1:0).pause();else visible?headerMotion.play():headerMotion.reverse();
  }
  function trackHeader(){
    const position=Math.max(0,scrollY),delta=position-headerLastY;headerLastY=position;
    if(root.dataset.viewportResizing==='true'){clearTimeout(headerTimer);return}
    if(Math.abs(delta)>1)headerDirection=delta>0?1:-1;
    if(!ready||menuOpen||lightboxOpen||position<=24||header.contains(document.activeElement)){clearTimeout(headerTimer);showHeader(true);return}
    const elapsed=performance.now()-headerGate;
    const apply=()=>{headerGate=performance.now();showHeader(headerDirection<0)};
    if(elapsed>=500){clearTimeout(headerTimer);apply()}else {clearTimeout(headerTimer);headerTimer=setTimeout(apply,500-elapsed)}
  }
  const setHeaderLinksInert = value => $$('a', header).forEach(link => { link.inert = value; });
  const syncHeader = () => {
    root.classList.toggle('is-scrolled', scrollY > 24);
    if (current === '') updateFlowState();
    const stage=$('.lore-stage');
    root.classList.toggle('lore-reading',root.dataset.page==='world'&&stage.getBoundingClientRect().bottom<=$('#menuBtn').getBoundingClientRect().top+32);
    trackHeader();
  };
  addEventListener('scroll', syncHeader, { passive:true });
  const menu = $('#siteMenu');
  const menuButton = $('#menuBtn');
  headerMotion=window.gsap.timeline({paused:true,onComplete:()=>$('.home')?.scrollMotion?.refreshHeader(),onReverseComplete:()=>$('.home')?.scrollMotion?.refreshHeader()})
    .fromTo(header,{yPercent:-100},{yPercent:0,duration:.45,ease:'power3.inOut'},0)
    .fromTo(menuButton,{y:()=>-header.offsetHeight},{y:0,duration:.45,ease:'power3.inOut'},0).progress(1);
  header.addEventListener('focusin',()=>showHeader(true));
  addEventListener('resize',()=>{const p=headerMotion.progress(),active=headerMotion.isActive(),backward=headerMotion.reversed();headerMotion.invalidate().progress(p);if(!active)headerMotion.pause();else backward?headerMotion.reverse():headerMotion.play()});
  motionQuery.addEventListener('change',()=>showHeader(root.dataset.headerState!=='hidden'));
  const views = Object.fromEntries($$('#main > .view[data-route]').map(view => [view.dataset.route, view]));
  const flowSections = { '': $('#hero'), ...Object.fromEntries($$('[data-flow]').map(section => [section.dataset.flow, section])) };
  let activeFlow = '';
  let footerOpen = false;
  root.dataset.menuVariant = 'left';
  requestAnimationFrame(() => {
    void $('.menu-panel').offsetWidth;
    requestAnimationFrame(() => root.classList.remove('menu-initializing'));
  });
  // Text moves inside its own frame; the photograph and navigation stay stable.
  $$('.page-title, .page-en').forEach(element => {
    const text = document.createElement('span');
    text.className = element.classList.contains('page-title') ? 'title-text' : 'title-subtext';
    text.textContent = element.textContent;
    element.replaceChildren(text);
  });
  const routeMeta = {
    '': ['00', 'Home', 'HOME'], world: ['01', 'World', 'CHRONICLE'], play: ['02', 'Gameplay', 'FOUR PATHS'], faq: ['03', 'FAQ', 'FAQ'],
    map: ['04', 'World Map', 'ATLAS'], rules: ['05', 'Resident Charter', 'CHARTER'],
    about: ['06', 'About Us', 'OUR STORY'], portal: ['07', 'Resources', 'RESOURCES'],
  };
  let current = '';
  let ready = false;
  let busy = false;
  let transitionTarget = null;
  let navigationTransition = null;
  let navigationFade = null;
  const scrollPositions = new Map();
  history.scrollRestoration = 'manual';
  let menuOpen = false;
  let lightboxOpen = false;
  let toastTimer;
  let menuCloseTimer;

  const toast = text => {
    const element = $('#toast');
    element.textContent = text;
    element.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove('show'), 3500);
  };

  // The V4 launch state is preserved. Empty URLs never become pretend downloads.
  $$('[data-link]').forEach(link => {
    const url = cfg[link.dataset.link];
    if (url) { link.href = url; return; }
    link.href = '#';
    link.removeAttribute('target');
    link.setAttribute('aria-disabled', 'true');
    link.classList.add('is-pending');
    link.addEventListener('click', event => {
      event.preventDefault();
      toast(link.dataset.pendingMessage || (['wikiUrl','communityUrl','appUrl'].includes(link.dataset.link) ? 'Coming soon' : link.dataset.link === 'mapUrl' ? 'The live map will be available after launch.' : 'This service will be available at launch.'));
    });
  });
  $$('[data-unavailable]').forEach(link => link.addEventListener('click', event => {
    event.preventDefault();
    toast('Coming soon');
  }));
  if (cfg.serverAddress) $$('[data-address]').forEach(el => { el.textContent = cfg.serverAddress; });
  $$('[data-copy-address]').forEach(button => button.addEventListener('click', async () => {
    if (!cfg.serverAddress) { toast('The server address will be announced at launch. Join the QQ group for updates.'); return; }
    try { await navigator.clipboard.writeText(cfg.serverAddress); toast('Server address copied.'); }
    catch { toast(cfg.serverAddress); }
  }));
  const download = $('#dlBtn');
  if (cfg.launcherUrl) {
    $('span', download).textContent = 'Download DLauncher';
    download.addEventListener('click', () => { location.href = cfg.launcherUrl; });
  } else {
    download.setAttribute('aria-disabled', 'true');
    download.addEventListener('click', () => toast('The client is still in development. Download announcements will be posted in the Deuterium · Yu QQ group.'));
  }
  $$('.hero-download').forEach(button => {
    const ink = document.createElement('span');
    ink.className = 'button-ink';
    ink.setAttribute('aria-hidden', 'true');
    ink.innerHTML = button.innerHTML;
    button.append(ink);
  });

  // Keep native details semantics while animating both opening and closing.
  $$('.faq details').forEach((detail,index) => {
    const summary=$('summary',detail),answer=$('.faq-answer',detail);
    if(!answer)return;
    answer.id=`faq-answer-${index}`;
    summary.setAttribute('aria-controls',answer.id);
    summary.setAttribute('aria-expanded',String(detail.open));
    let desired=detail.open,generation=0,animations=[];
    summary.addEventListener('click',async event => {
      event.preventDefault();
      desired=!desired;
      const version=++generation,opening=desired,wasOpen=detail.open;
      const startHeight=detail.getBoundingClientRect().height;
      const answerStyle=getComputedStyle(answer);
      const startOpacity=wasOpen?answerStyle.opacity:'0';
      const startTransform=wasOpen?answerStyle.transform:'translateY(10px)';
      animations.forEach(animation=>animation.cancel());
      summary.setAttribute('aria-expanded',String(opening));
      answer.inert=!opening;
      if(!opening&&answer.contains(document.activeElement))summary.focus({preventScroll:true});
      if(reduced()){
        detail.open=opening;detail.style.height='';
        detail.classList.remove('is-animating','is-closing');animations=[];return;
      }
      detail.style.height='';detail.open=true;
      const naturalHeight=detail.getBoundingClientRect().height,style=getComputedStyle(detail);
      const closedHeight=summary.getBoundingClientRect().height+parseFloat(style.borderTopWidth)+parseFloat(style.borderBottomWidth);
      detail.classList.add('is-animating');detail.classList.toggle('is-closing',!opening);
      detail.style.height=`${startHeight}px`;
      const duration=opening?420:340;
      animations=[
        detail.animate([{height:`${startHeight}px`},{height:`${opening?naturalHeight:closedHeight}px`}],{duration,easing:'cubic-bezier(.19,1,.22,1)',fill:'forwards'}),
        answer.animate([{opacity:startOpacity,transform:startTransform},{opacity:opening?1:0,transform:opening?'translateY(0)':'translateY(-4px)'}],{duration:opening?380:240,easing:'cubic-bezier(.19,1,.22,1)',fill:'forwards'}),
      ];
      const owned=animations.slice();
      await Promise.race([Promise.all(owned.map(animation=>animation.finished.catch(()=>{}))),wait(duration+180)]);
      if(version!==generation)return;
      detail.open=opening;detail.style.height='';detail.classList.remove('is-animating','is-closing');
      owned.forEach(animation=>animation.cancel());animations=[];
    });
  });

  const readingAnimations = new Set();
  let scrollMotion;
  function settleReadingMotion() {
    readingAnimations.forEach(animation => animation.cancel());
    readingAnimations.clear();
    scrollMotion?.finishVisible();
    $$('#flow-play [data-play-gallery]').forEach(gallery=>gallery.playGallery?.freeze());
  }
  function readingMotion(element, keyframes, duration=680, delay=0) {
    const section=element.closest('[data-atmosphere=play],[data-atmosphere=world]');
    const animation=element.animate(keyframes,{duration,delay,easing:section?'cubic-bezier(.22,.61,.36,1)':'cubic-bezier(.19,1,.22,1)',fill:'backwards'});
    readingAnimations.add(animation);
    animation.finished.then(()=>readingAnimations.delete(animation),()=>readingAnimations.delete(animation));
  }
  function revealContent(element, stagger=0) {
    element.classList.add('in');
    revealObserver.unobserve(element);
    if(reduced()||root.dataset.routing==='true'||menuPhase!=='closed')return;
    const visible=target=>{const rect=target.getBoundingClientRect();return rect.bottom>0&&rect.top<innerHeight};
    const rise=(target,index=0)=>{
      if(visible(target))readingMotion(target,[{opacity:.12,transform:'translateY(22px)'},{opacity:1,transform:'translateY(0)'}],680,stagger+index*65);
    };
    if(element.matches('.path > figure')){
      const rule=$('.path-rule',element.parentElement);
      if(rule&&visible(rule))readingMotion(rule,[{transform:'scaleX(0)'},{transform:'scaleX(1)'}],1100,stagger);
      readingMotion(element,[{opacity:.15,transform:'translateY(30px)'},{opacity:1,transform:'translateY(0)'}],1050,stagger);
      const spine=$('.media-spine',element);
      if(spine)readingMotion(spine,[{transform:'scaleY(0)'},{transform:'scaleY(1)'}],900,stagger+120);
    }else if(element.matches('.chapter,.path-text')){
      [...element.children].forEach((target,index)=>rise(target,index));
    }else rise(element);
  }
  const revealObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if(entry.isIntersecting)revealContent(entry.target);
    });
  }, { rootMargin:'0px 0px -24px 0px', threshold:.04 });
  motionQuery.addEventListener('change',()=>{if(reduced()){settleReadingMotion();navigationTransition?.skipTransition();navigationFade?.finish()}});

  const slides = $$('.hero-slide');
  const hero = $('#hero');
  const slideInterval = 10000;
  hero.style.setProperty('--hero-slide-interval', `${slideInterval}ms`);
  const dots = $('#slideDots');
  let slideIndex = 0;
  let slideTimer;
  let slideBusy = false;
  let slideReveal;
  let queuedSlide = null;
  let userPaused = reduced();
  const slideButtons = slides.map((slide, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', `Photo ${index + 1}`);
    button.innerHTML = '<span></span>';
    button.addEventListener('click', () => showSlide(index));
    dots.append(button);
    return button;
  });
  function paintDots() {
    slideButtons.forEach((button, index) => {
      button.classList.remove('active');
      button.setAttribute('aria-pressed', String(index === slideIndex));
    });
    void dots.offsetWidth;
    slideButtons[slideIndex].classList.add('active');
  }
  function syncSlideshow() {
    clearTimeout(slideTimer);
    const paused = userPaused || current !== '' || activeFlow !== '' || !ready || menuOpen || lightboxOpen || document.hidden || reduced();
    hero.classList.toggle('paused', paused);
    if (!paused) slideTimer = setTimeout(() => showSlide(slideIndex + 1), slideInterval);
  }
  async function showSlide(next) {
    next = (next + slides.length) % slides.length;
    if (slideBusy) {
      queuedSlide = next;
      slideReveal?.updatePlaybackRate(2);
      return;
    }
    if (next === slideIndex) return;
    slideBusy = true;
    clearTimeout(slideTimer);
    const outgoing = slides[slideIndex];
    const incoming = slides[next];
    const image = $('img', incoming);
    image.loading = 'eager';
    await Promise.race([image.decode().catch(() => {}), wait(2500)]);
    slides.forEach(slide => slide.classList.remove('departing', 'entering'));
    outgoing.classList.remove('active');
    outgoing.classList.add('departing');
    incoming.classList.add('active');
    const forward = next === (slideIndex + slides.length - 1) % slides.length ? false : true;
    const duration = reduced() ? 0 : 640;
    const reveal = incoming.animate([
      { clipPath: forward ? 'inset(0 100% 0 0)' : 'inset(0 0 0 100%)' },
      { clipPath: 'inset(0 0 0 0)' },
    ], { duration, easing:'cubic-bezier(.64,0,.18,1)', fill:'both' });
    slideReveal = reveal;
    slideIndex = next;
    $('#slideNumber').textContent = String(next + 1).padStart(2, '0');
    $('.carousel-number').setAttribute('aria-label', `Photo ${next + 1} of ${slides.length}`);
    if (!reduced()) $('.carousel-number').animate([
      { transform:'translateY(4px)' }, { transform:'translateY(0)' },
    ], { duration:300, easing:'cubic-bezier(.22,1,.36,1)' });
    paintDots();
    await reveal.finished.catch(() => {});
    reveal.cancel();
    outgoing.classList.remove('departing');
    incoming.classList.remove('entering');
    slideBusy = false;
    slideReveal = null;
    if (queuedSlide !== null) {
      const target = queuedSlide;
      queuedSlide = null;
      if (target !== slideIndex) { showSlide(target); return; }
    }
    syncSlideshow();
  }
  function paintSlideshowControl() {
    $('#slidePause').setAttribute('aria-label', userPaused ? 'Play slideshow' : 'Pause slideshow');
    $('#slidePause').setAttribute('title', userPaused ? 'Play slideshow' : 'Pause slideshow');
    $('#slidePause').innerHTML = userPaused ? '<svg viewBox="0 0 24 24"><path d="m8 4 11 8-11 8Z"/></svg>' : '<svg><use href="#i-pause"/></svg>';
  }
  $('#slidePause').addEventListener('click', () => {
    userPaused = !userPaused;
    paintSlideshowControl();
    syncSlideshow();
  });
  paintSlideshowControl();
  document.addEventListener('visibilitychange', syncSlideshow);
  motionQuery.addEventListener('change', () => { if (reduced()) userPaused = true; paintSlideshowControl(); syncSlideshow(); });
  paintDots();

  const menuPhotos = {
    '': ['/assets/20261202-2k/hero-1-water-town.webp', 'Water-Town Courtyard'], world: ['sketch-city.webp', 'Worldbuilding · Concept Sketch'],
    play: ['/assets/20261202-2k/leisure-1-huizhou-build.webp', 'Courtyard Town · Build Scene'], map: ['world-map-reference.jpg', 'World Map · Reference'], faq: ['scene-cafe.png','Before You Set Out'],
    rules: ['scene-cafe.png', 'Waiting for Clear Skies'],
    about: ['friends-close.webp', 'Along the Way'], portal: ['slide-friends.webp', 'Resources'],
  };
  const previewFigure = $('#menuImage').parentElement;
  const previewImages = {};
  Object.entries(menuPhotos).forEach(([key,[file,title]],index) => {
    const image=index===0?$('#menuImage'):new Image();
    image.classList.add('menu-preview-image');
    image.dataset.preview=key||'home';
    image.src=file.startsWith('/')?file:`https://xiwanzi.cn-nb2.rains3.com/deuterium-official/r82-e455d305512e/assets/${file}`;image.alt=`Resident scene: ${title}`;image.decoding='async';
    if(index===0)image.classList.add('on');else previewFigure.insertBefore(image,$('.menu-image-corners',previewFigure));
    previewImages[key]=image;
  });
  let previewGeneration = 0;
  async function updatePreview(key) {
    const version = ++previewGeneration;
    if(!Object.hasOwn(menuPhotos,key))key='';
    const [,title]=menuPhotos[key],image=previewImages[key];
    image.loading='eager';
    await image.decode().catch(()=>{});
    if (version !== previewGeneration) return;
    previewFigure.dataset.preview=key||'home';
    Object.values(previewImages).forEach(layer=>{
      const selected=layer===image;
      layer.classList.toggle('on',selected);
      if(selected)layer.id='menuImage';else layer.removeAttribute('id');
    });
    $('#menuImageTitle').textContent = title;
  }
  $$('.menu-index a').forEach((link, index) => {
    link.style.setProperty('--i', index);
    const title=$('b',link),frame=document.createElement('span');
    frame.className='menu-title';title.replaceWith(frame);frame.append(title);
    link.addEventListener('mouseenter', () => updatePreview(link.dataset.key));
    link.addEventListener('focus', () => updatePreview(link.dataset.key));
  });
  const menuPanel = $('.menu-panel');
  const menuLayer = $('.menu-layer');
  const shellMotion={duration:900,easing:'cubic-bezier(.76,0,.24,1)',layerGap:130};
  root.style.setProperty('--page-shell-duration',`${shellMotion.duration}ms`);
  root.style.setProperty('--page-shell-gap',`${shellMotion.layerGap}ms`);
  root.style.setProperty('--page-shell-ease',shellMotion.easing);
  let menuGeneration = 0;
  let menuAnimations = [];
  let menuPhase = 'closed';
  function fitMenuToViewport() {
    menu.style.width='100vw';menu.style.height='100dvh';
    const rect=menu.getBoundingClientRect(),style=getComputedStyle(menu);
    const scaleX=rect.width/(parseFloat(style.width)||innerWidth)||1;
    const scaleY=rect.height/(parseFloat(style.height)||innerHeight)||1;
    menu.style.width=`${innerWidth/scaleX}px`;
    menu.style.height=`${innerHeight/scaleY}px`;
  }
  const settleAnimation = (animation, maximum) => Promise.race([
    animation.finished.catch(() => {}),
    new Promise(resolve => setTimeout(resolve, maximum)),
  ]);
  function requestMenu(open) {
    if (!ready) return Promise.resolve();
    if (open) settleReadingMotion();
    fitMenuToViewport();
    const generation = ++menuGeneration;
    const wasVisible = menuPhase !== 'closed';
    const starts = [menuPanel, menuLayer].map(element => wasVisible ? getComputedStyle(element).transform : 'translateX(-100%)');
    menuAnimations.forEach(animation => animation.cancel());
    menuAnimations = [];
    menuOpen = open;
    menuPhase = open ? 'opening' : 'closing';
    root.dataset.menuState = menuPhase;
    root.classList.toggle('menu-open', open);
    root.classList.add('menu-visible', 'lock');
    clearTimeout(headerTimer);showHeader(true);
    menu.classList.toggle('closing', !open);
    menu.style.visibility = 'visible';
    menu.inert = !open;
    menu.setAttribute('aria-hidden', String(!open));
    menuButton.setAttribute('aria-expanded', String(open));
    menuButton.setAttribute('aria-label', open ? 'Close full navigation' : 'Open full navigation');
    $('small', menuButton).textContent = open ? 'CLOSE' : 'MENU';
    main.inert = true;
    $('#siteFooter').inert = true;
    setHeaderLinksInert(true);
    if (open) updatePreview(current || activeFlow);
    if (!open && menu.contains(document.activeElement)) menuButton.focus({preventScroll:true});
    const target = open ? 'translateX(0)' : 'translateX(-100%)';
    [menuPanel, menuLayer].forEach((element,index) => {
      element.style.transform = starts[index];
      menuAnimations.push(element.animate([{transform:starts[index]},{transform:target}], {
        duration:reduced()?0:shellMotion.duration,
        delay:reduced()?0:open?(wasVisible?0:index===0?shellMotion.layerGap:0):(index===1?100:0),
        easing:shellMotion.easing,fill:'forwards',
      }));
    });
    const animations = menuAnimations.slice();
    const completion = Promise.all(animations.map(animation => settleAnimation(animation,1500))).then(() => {
      if (generation !== menuGeneration) return;
      [menuPanel,menuLayer].forEach(element => {element.style.transform=target});
      animations.forEach(animation=>animation.cancel());
      menuAnimations=[];
      menuPhase=open?'open':'closed';
      root.dataset.menuState=menuPhase;
      if (!open) {
        menu.style.visibility='hidden';
        menu.classList.remove('closing');
        root.classList.remove('menu-visible');
        if (!lightboxOpen) root.classList.remove('lock');
        main.inert=footerOpen||lightboxOpen;
        $('#siteFooter').inert=lightboxOpen;
        setHeaderLinksInert(false);
      }
      syncSlideshow();
    });
    if (open) requestAnimationFrame(() => {
      if (generation===menuGeneration&&menuOpen) ($('.menu-index a.current')||$('.menu-index a')).focus({preventScroll:true});
    });
    syncSlideshow();
    return completion;
  }
  function openMenu(){return requestMenu(true)}
  function closeMenu(){return menuPhase==='closed'?Promise.resolve():requestMenu(false)}
  menuButton.addEventListener('click',()=>requestMenu(!menuOpen));
  $$('[data-menu-close]').forEach(button=>button.addEventListener('click',closeMenu));


  let lightboxReturn;
  let currentShot = -1;
  let lightboxCloseTimer;
  const lightbox = $('#lightbox');
  const shots = $$('.shot');
  function openLightbox(source, caption, trigger) {
    clearTimeout(lightboxCloseTimer);
    lightboxReturn = trigger;
    lightboxOpen = true;
    $('img', lightbox).src = source;
    $('img', lightbox).alt = caption;
    $('#lightboxCaption').textContent = caption;
    lightbox.hidden = false;
    main.inert = true;
    menuButton.inert = true;
    $('#topline').inert = true;
    root.classList.add('lock');
    requestAnimationFrame(() => lightbox.classList.add('show'));
    $('.lightbox-close').focus({ preventScroll: true });
    syncSlideshow();
  }
  function closeLightbox(restore = true) {
    if (!lightboxOpen) return;
    lightboxOpen = false;
    lightbox.classList.remove('show');
    root.classList.remove('lock');
    main.inert = false;
    menuButton.inert = false;
    $('#topline').inert = false;
    lightboxCloseTimer = setTimeout(() => { lightbox.hidden = true; }, reduced() ? 0 : 220);
    if (restore && lightboxReturn?.isConnected && !lightboxReturn.closest('[hidden]')) lightboxReturn.focus({ preventScroll: true });
    syncSlideshow();
  }
  shots.forEach((shot, index) => shot.addEventListener('click', () => {
    currentShot = index;
    openLightbox($('img', shot).src, $('span', shot).textContent, shot);
  }));
  lightbox.addEventListener('click', event => { if (event.target === lightbox || event.target.closest('.lightbox-close')) closeLightbox(); });

  const flowOrder=['','world','play','faq','ending'];
  const footer=$('#siteFooter');
  let navigationGeneration=0;
  const maximumScroll=()=>Math.max(0,document.documentElement.scrollHeight-innerHeight);
  function parseRoute(){
    let key=location.hash.startsWith('#/')?location.hash.slice(2).split(/[/?]/)[0]:location.pathname.replace(/^\/en\/?/,'').split('/')[0];
    if(key==='download')key='portal';
    return Object.hasOwn(views,key)||flowOrder.includes(key)?key:'';
  }
  const layoutFor=route=>flowOrder.includes(route)?'':route;
  const activeTarget=()=>current||activeFlow;
  function paintNavigation(route){
    root.dataset.page=route||'home';root.dataset.activeFlow=current===''?route||'home':'';
    root.classList.toggle('is-home',current===''&&route==='');
    root.classList.toggle('terminal-open',current===''&&route==='ending');
    $('#pageCrumb').textContent=route==='ending'?'OUR WORLD':route?routeMeta[route][2]:'OFFICIAL WEBSITE';
    document.title=route&&route!=='ending'?`${routeMeta[route][1]} · Deuterium IX`:'Deuterium IX — Our World. Reconstructed.';
    const selected=route==='ending'?'faq':route;
    $$('.menu-index a').forEach(link=>{const on=link.dataset.key===selected;link.classList.toggle('current',on);if(on)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current')});
  }
  function updateFlowState(){
    if(current!=='')return;
    const line=Math.min(innerHeight*.38,Math.max(header.offsetHeight+80,innerHeight*.26));
    let next='';
    for(const key of ['world','play','faq'])if(flowSections[key].getBoundingClientRect().top<=line)next=key;
    if(footer.getBoundingClientRect().top<=line)next='ending';
    const changed=next!==activeFlow;activeFlow=next;
    paintNavigation(activeFlow);
    if(changed){syncSlideshow();if(next==='world')loreModel.draw()}
    if(ready&&!busy){
      scrollPositions.set(activeFlow,scrollY);
      history.replaceState({route:activeFlow,scroll:scrollY},'', '#/'+activeFlow);
    }
  }
  function applyView(route){
    current=layoutFor(route);root.dataset.layout=current||'flow';root.dataset.footerMode='inline';
    Object.entries(views).forEach(([key,view])=>view.hidden=key!==current);
    Object.values(flowSections).forEach(section=>section.hidden=false);
    footerOpen=false;footer.hidden=false;footer.style.transform='';main.style.transform='';
    root.classList.remove('terminal-open','route-changing');
    if(current===''){activeFlow=route;views[''].setAttribute('aria-label','Deuterium IX: world, gameplay, and frequently asked questions')}
    root.classList.toggle('is-scrolled',scrollY>24);
    main.inert=menuPhase!=='closed'||lightboxOpen;footer.inert=menuPhase!=='closed'||lightboxOpen;
    paintNavigation(current||activeFlow);syncSlideshow();
  }
  function targetPosition(route,restore=false){
    const saved=restore?history.state?.scroll:undefined;
    if(Number.isFinite(saved))return Math.min(saved,maximumScroll());
    if(route==='ending')return maximumScroll();
    if(flowOrder.includes(route))return route?Math.max(0,flowSections[route].getBoundingClientRect().top+scrollY-(route==='world'?0:header.offsetHeight)):0;
    return 0;
  }
  function enterView(route,delay=0){
    revealObserver.disconnect();
    if(current===''){
      views[''].classList.add('shown');Object.values(flowSections).forEach(section=>section.classList.add('shown'));
      scrollMotion?.refresh();return;
    }
    const context=views[current];context.classList.add('shown');
    let stagger=0;
    $$('[data-reveal]',context).forEach(element=>{
      const rect=element.getBoundingClientRect();if(element.classList.contains('in'))return;
      if(rect.top<innerHeight&&rect.bottom>0){revealContent(element,stagger);stagger+=65}else revealObserver.observe(element);
    });
    if(!reduced())$$('.title-text,.title-subtext',context).filter(e=>e.getBoundingClientRect().top<innerHeight).forEach((text,i)=>readingMotion(text,[{transform:'translateY(115%)'},{transform:'translateY(0)'}],620,delay+i*60));
  }
  async function go(route,restore=false){
    if(!ready)return;
    const generation=++navigationGeneration,fromMenu=menuOpen,changingView=layoutFor(route)!==current;
    navigationTransition?.skipTransition();navigationFade?.cancel();
    navigationTransition=null;navigationFade=null;
    busy=true;transitionTarget=route;root.dataset.routing='true';
    settleReadingMotion();if(lightboxOpen)closeLightbox(false);
    const commit=()=>{
      if(generation!==navigationGeneration)return;
      applyView(route);
      const position=targetPosition(route,restore),immediate=changingView||reduced()||restore;
      if(smoothScroll)smoothScroll.scrollTo(position,{immediate});else scrollTo({top:position,behavior:immediate?'instant':'smooth'});
      root.dataset.routing='false';
      if(!fromMenu)enterView(route);
    };
    if(fromMenu){
      commit();await closeMenu();
      if(generation===navigationGeneration)enterView(route);
    }else if(changingView&&!reduced()&&document.startViewTransition){
      const transition=document.startViewTransition(commit);navigationTransition=transition;
      transition.ready.catch(()=>{});
      await transition.finished.catch(()=>{});
      if(navigationTransition===transition)navigationTransition=null;
    }else if(changingView&&!reduced()){
      const outgoing=main.animate([{transform:'translateX(0)'},{transform:'translateX(-100vw)'}],{duration:shellMotion.duration,easing:shellMotion.easing,fill:'forwards'});
      navigationFade=outgoing;await outgoing.finished.catch(()=>{});
      if(generation!==navigationGeneration)return;
      commit();outgoing.cancel();
      const incoming=main.animate([{transform:'translateX(100vw)'},{transform:'translateX(0)'}],{duration:shellMotion.duration,easing:shellMotion.easing});
      navigationFade=incoming;await incoming.finished.catch(()=>{});
      if(navigationFade===incoming)navigationFade=null;
    }else commit();
    if(generation!==navigationGeneration)return;
    busy=false;transitionTarget=null;root.dataset.routing='false';
    scrollMotion?.refresh();syncHeader();
    if(!menuOpen)main.focus({preventScroll:true});
  }
  function fromLocation(){const route=parseRoute();if(route!==transitionTarget)go(route,true)}
  addEventListener('popstate',fromLocation);addEventListener('hashchange',fromLocation);
  $$('a[href^="#/"]').forEach(link=>{
    link.addEventListener('click',async event=>{
      if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
      event.preventDefault();const route=link.getAttribute('href').slice(2)==='download'?'portal':link.getAttribute('href').slice(2);
      if(!Object.hasOwn(views,route)&&!flowOrder.includes(route))return;
      history.replaceState({route:activeTarget(),scroll:scrollY},'',location.href);
      if(location.hash!=='#/'+route)history.pushState({route},'','#/'+route);
      go(route);
    });
  });
  $$('[data-anchor]').forEach(link=>link.addEventListener('click',event=>{
    event.preventDefault();const target=link.getAttribute('href');
    if(target==='#flow-world'||target==='#flow-play'){go(target.slice(6),false,{direction:1});return}
    const element=$(target);if(!element)return;
    if(smoothScroll)smoothScroll.scrollTo(Math.max(0,element.getBoundingClientRect().top+scrollY-(parseFloat(getComputedStyle(element).scrollMarginTop)||0)),{immediate:reduced()});
    else element.scrollIntoView({behavior:reduced()?'instant':'smooth',block:'start'});
  }));
  addEventListener('resize',()=>{
    fitMenuToViewport();
    if(footerOpen)main.style.transform=`translateY(${-footer.getBoundingClientRect().height}px)`;
    if(menuPhase==='opening'||menuPhase==='closing')requestMenu(menuOpen);
  });

  const ruleObserver = new IntersectionObserver(entries => entries.forEach(entry => {
    if (!entry.isIntersecting) return;
    $$('.charter-toc a').forEach(link => link.classList.toggle('on', link.getAttribute('href') === `#${entry.target.id}`));
  }), { rootMargin: '-20% 0px -60% 0px' });
  $$('.charter-body section').forEach(section => ruleObserver.observe(section));

  function trapFocus(event, container, extra = []) {
    const focusables = [...extra, ...$$('a[href],button:not([disabled]),summary,[tabindex="0"]', container)].filter(el => !el.inert && el.getClientRects().length);
    const index = focusables.indexOf(document.activeElement);
    if (event.shiftKey && index <= 0) { event.preventDefault(); focusables.at(-1)?.focus(); }
    else if (!event.shiftKey && (index === focusables.length - 1 || index === -1)) { event.preventDefault(); focusables[0]?.focus(); }
  }
  addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      if (!ready) return;
      if (lightboxOpen) closeLightbox();
      else if (menuOpen) closeMenu();
      return;
    }
    if (event.key === 'Tab') {
      if (lightboxOpen) trapFocus(event, lightbox);
      else if (menuOpen) trapFocus(event, menu, [menuButton]);
      else if (!ready) event.preventDefault();
    }
    if (lightboxOpen && currentShot >= 0 && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      currentShot = (currentShot + (event.key === 'ArrowRight' ? 1 : shots.length - 1)) % shots.length;
      $('img', lightbox).src = $('img', shots[currentShot]).src;
      $('img', lightbox).alt = $('span', shots[currentShot]).textContent;
      $('#lightboxCaption').textContent = $('span', shots[currentShot]).textContent;
    } else if (current === '' && activeFlow === '' && !menuOpen && !lightboxOpen && ready && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault(); showSlide(slideIndex + (event.key === 'ArrowRight' ? 1 : -1));
    }
  });
  // Only horizontal gestures change the photograph. Vertical scrolling is native.
  let touch;
  hero.addEventListener('touchstart', event => {
    touch = event.target.closest('button,a') ? null : event.touches[0];
  }, { passive: true });
  hero.addEventListener('touchend', event => {
    if (!touch || !ready || busy || menuOpen || lightboxOpen) return;
    const end = event.changedTouches[0];
    const dx = end.clientX - touch.clientX, dy = end.clientY - touch.clientY;
    if (Math.abs(dx) > 75 && Math.abs(dx) > Math.abs(dy) * 1.5) showSlide(slideIndex + (dx < 0 ? 1 : -1));
    touch = null;
  }, { passive: true });

  let loreController;
  import('/smooth-scroll.js').then(({createSmoothScroll})=>{smoothScroll=createSmoothScroll({root,menu,lightbox,reduced,isReady:()=>ready})});
  import('/scroll-motion.js').then(({createScrollMotion})=>{scrollMotion=createScrollMotion({container:views[''],footer,reduced,isReady:()=>ready});scrollMotion.refresh()});
  import('./play-gallery.js').then(({createPlayGalleries,createMobilePlayLayout})=>{createPlayGalleries({reduced});createMobilePlayLayout()});
  const loreModel={draw:()=>loreController?.draw(),freeze:()=>loreController?.freeze()};
  import('./lore-pointcloud.js').then(({createLorePointcloud})=>{
    loreController=createLorePointcloud({
      stage:$('.lore-replica'),reduced,
      isActive:()=>ready&&current===''&&menuPhase==='closed'&&!lightboxOpen,
    });
    loreController.draw();
  }).catch(error=>{
    $('.lore-replica').dataset.pointState='error';
    $('.lore-render-status').textContent='Point-cloud loading failed';console.error(error);
  });

  const boot = $('#boot');
  let bootFrame;
  let bootFinishing = false;
  let seenOpening = false;
  try { seenOpening = sessionStorage.getItem('deuterium-intro-seen') === 'true'; } catch {}
  function startBoot() {
    ready = false;
    syncSlideshow();
    main.inert = true;
    menuButton.inert = true;
    $('#topline').inert = true;
    let loaded = false;
    Promise.all([
      $('img', slides[0]).decode().catch(() => {}),
      $('.boot-emblem img').decode().catch(() => {}),
      document.fonts.ready.catch(() => {}),
    ]).then(() => { loaded = true; });
    const start = performance.now();
    let shown = 0;
    function progress(time) {
      if (bootFinishing) return;
      const elapsed = Math.max(0, time - start);
      const minimum = reduced() ? 1 : seenOpening ? 650 : 2100;
      const target = loaded || elapsed > 8000 ? Math.min(100, elapsed / minimum * 100) : Math.min(90, elapsed / 2100 * 90);
      shown = reduced() ? target : shown + (target - shown) * .16;
      if (shown > 99.7) shown = 100;
      boot.style.setProperty('--progress', String(shown.toFixed(2)));
      $('#bootCount').textContent = String(Math.floor(shown)).padStart(2, '0');
      if (shown === 100) finishBoot(); else bootFrame = requestAnimationFrame(progress);
    }
    bootFrame = requestAnimationFrame(progress);
  }
  async function finishBoot() {
    if (ready || bootFinishing) return;
    bootFinishing = true;
    cancelAnimationFrame(bootFrame);
    boot.style.setProperty('--progress', '100');
    $('#bootCount').textContent = '100';
    $('#bootState').textContent = 'Ready';
    const initialRoute = parseRoute();
    applyView(initialRoute);
    scrollTo({ top:targetPosition(initialRoute), behavior:'instant' });
    syncHeader();
    history.replaceState({ route:initialRoute, scroll:scrollY }, '', '/en/#/' + initialRoute);
    await wait(180);
    root.classList.remove('is-loading');
    root.classList.add('is-entering');
    boot.classList.add('exit');
    enterView(current, 400);
    const duration=reduced()?0:shellMotion.duration;
    const withdrawal=[$('.boot-sheet'),$('.boot-echo')].map((surface,index)=>surface.animate([
      {transform:'translateX(0)'},{transform:'translateX(100%)'},
    ],{duration,delay:reduced()?0:index*shellMotion.layerGap,easing:shellMotion.easing,fill:'forwards'}));
    await Promise.all(withdrawal.map(animation=>settleAnimation(animation,duration+shellMotion.layerGap+300)));
    boot.classList.add('finished');
    boot.inert = true;
    boot.setAttribute('aria-hidden', 'true');
    withdrawal.forEach(animation=>animation.cancel());
    root.classList.remove('is-entering');
    root.classList.add('is-ready');
    main.inert = footerOpen;
    menuButton.inert = false;
    $('#topline').inert = false;
    ready = true;
    paintDots();
    syncSlideshow();
    bootFinishing = false;
    try { sessionStorage.setItem('deuterium-intro-seen', 'true'); } catch {}
  }
  applyView(parseRoute());
  startBoot();
})();
