// Leave the water town on the lock screen, then uncover the real app image.
const kiosk=app.firstElementChild;
const glass=document.createElement('div');
glass.className='homeGlass';
glass.setAttribute('aria-hidden','true');
glass.innerHTML='<img loading="lazy" alt="" src="'+cityStories[3].plate+'"><div class="homeClock"><span>12 月 31 日　星期四</span><strong>12:00</strong></div><i></i>';
screens.append(glass);
function measureRelay(rel){
  const {h}=cuts;
  const edge=positions.companion;
  const ledge=Math.max(positions.city+Math.min(.14*h,Math.max(positions.square-h,0)),positions.city+positions.square-.885*h);
  const photo=rel(album.children[3],ledge);
  let x=0,y=0;
  for(let el=screens;el&&el!==kiosk;el=el.offsetParent){x+=el.offsetLeft;y+=el.offsetTop}
  const dockX=x+screens.offsetWidth*.5,dockY=y+screens.offsetHeight*.5;
  const device=phones[0];
  const screenHeight=Math.min(device.offsetHeight,(device.offsetWidth||screens.offsetWidth*.47)*2751/1291);
  const screenWidth=screenHeight*1291/2751;
  positions.album=rel(album,0).t;
  cuts.firstFilm=rel(entries[0].firstElementChild,positions.media);
  Object.assign(cuts,{photo,ledge,obsidian:mix(ledge,edge,.31),dockX,dockY,screenHeight,screenWidth,lastCall:null});
}
function paintRelay(y){
  const {h,w,photo,ledge,dockX,dockY,screenHeight,screenWidth}=cuts;
  const reach=positions.companion;
  const p=reduce.matches?-1:clamp((y-ledge)/Math.max(1,reach-ledge));
  if(p===cuts.lastCall)return;
  cuts.lastCall=p;
  if(p<=0||p>=1||!screenHeight){
    if(app.classList.contains('receiving')){
      city.style.translate=kiosk.style.transform='';
      city.classList.remove('calling');
      app.classList.remove('receiving','openSignal');
      kiosk.inert=false;
      city.inert=false;
      glass.style.cssText='';
    }
    return;
  }
  const fade=span(p,.035,.181);
  const dim=span(p,.115,.406);
  const morph=span(p,.13,.603);
  const turn=span(p,.392,.698);
  const show=span(p,.558,.917);
  const unlock=span(p,.614,.845);
  const wake=span(p,.333,.521)*(1-span(p,.582,.725));
  // The app pin is already in its final position. Match the card in the
  // same perspective as the handset to avoid a snap between the two.
  city.classList.add('calling');
  city.style.translate='0 '+(y-ledge).toFixed(2)+'px';
  city.inert=fade>.86;
  city.style.setProperty('--strip',String(1-fade));
  app.classList.add('receiving');
  app.classList.toggle('openSignal',show>.72);
  kiosk.inert=show<.75;
  kiosk.style.transform='translate3d(0,'+(y-reach).toFixed(2)+'px,0)';
  kiosk.style.setProperty('--dim',dim.toFixed(4));
  kiosk.style.setProperty('--enter',show.toFixed(4));
  kiosk.style.setProperty('--spread',span(p,.657,.932).toFixed(4));
  const focus=span(p,.206,.484)*(1-span(p,.491,.692));
  const scale=1+focus*(narrow.matches?.34:.217);
  const wm=mix(photo.w,screenWidth*scale,morph),hm=mix(photo.h,screenHeight*scale,morph);
  const cx=mix((photo.l+photo.w*.5-dockX)*(1-morph)-.13*wm*turn,w*.5-dockX,focus);
  const cy=mix((photo.t+photo.h*.5-dockY)*(1-morph)-.01*hm*turn,h*.535-dockY,focus);
  const leap=Math.sin(morph*Math.PI)*.056*h*(1-focus);
  const lift=unlock*.135*hm;
  const accent=wm*.123*morph;
  glass.style.width=wm.toFixed(2)+'px';
  glass.style.height=hm.toFixed(2)+'px';
  glass.style.setProperty('--wake',wake.toFixed(4));
  glass.style.setProperty('--zoom',scale.toFixed(4));
  glass.style.setProperty('--arc',morph.toFixed(4));
  glass.style.setProperty('--homePan',(cityPan(ledge)*(1-morph)).toFixed(4));
  glass.style.opacity=(span(p,.074,.138)*(1-span(unlock,.81,1))).toFixed(4);
  glass.style.clipPath='inset(0 0 '+(unlock*89).toFixed(3)+'% 0 round '+accent.toFixed(2)+'px)';
  glass.style.transform='translate3d('+cx.toFixed(3)+'px,'+(cy-leap-lift).toFixed(3)+'px,0) rotateY('+(turn*12).toFixed(3)+'deg) rotateZ('+(-7*turn).toFixed(3)+'deg)';
}

// The little reservation marker leaves the counter and drops into its
// next milestone. The intervening page still scrolls at its natural speed.
const token=document.createElement('i'), meterBar=$('.meter .bar'), awards=$('#rewards');
token.className='meterLink';token.hidden=true;
token.setAttribute('aria-hidden','true');
document.body.append(token);
function measureEdges(){
  const loc=(el,stop)=>{
    let x=0,y=0;
    for(let n=el;n&&n!==stop;n=n.offsetParent){x+=n.offsetLeft;y+=n.offsetTop}
    return {x,y,width:el.offsetWidth,height:el.offsetHeight};
  };
  cuts.fromBar=loc(meterBar,hero.parentElement);
  const small=$('.prizeHero img');
  const style=getComputedStyle(small);
  const badge=loc(small),sheet=loc(table);
  // Read only untransformed geometry. The 200-player artwork is a
  // transparent version of frame 13 on the collector's contact sheet.
  cuts.print={
    source:{x:badge.x+badge.width*.5,y:badge.y+badge.height*.5,
      w:badge.width*(parseFloat(style.scale)||1),angle:parseFloat(style.rotate)||0},
    dest:{x:sheet.x,y:sheet.y-positions.ink,w:sheet.width*collectorFit(13),angle:parseFloat(getComputedStyle(table).rotate)||0}
  };
  cuts.lastPage=null;
  const node=$('.prize.next .node');
  cuts.toNode=node?loc(node):null;
  cuts.endMeter=awards.offsetTop;
  cuts.lastToken=cuts.lastFold=null;
}
function paintMarker(y){
  const {h,fromBar,toNode,endMeter}=cuts;
  const p=reduce.matches?0:clamp((y-positions.entry)/Math.max(1,endMeter-positions.entry));
  if(p===cuts.lastToken)return;
  cuts.lastToken=p;
  if(p<=0||p>=1||!toNode){
    meterBar.classList.remove('carrying');
    awards.classList.remove('inTransit');
    token.hidden=true;
    return;
  }
  const wide=!narrow.matches, q=span(p,.035,.93);
  const x0=fromBar.x+fromBar.width*clamp(total()/200), x1=toNode.x+toNode.width*.5;
  const y0=positions.entry+fromBar.y+fromBar.height*.5, y1=toNode.y+toNode.height*.5;
  const arc=Math.sin(q*Math.PI);
  const margin=Math.max(9,Math.min(18,fromBar.x*.54));
  const left=wide?mix(x0,x1,span(p,.04,.962))-.032*cuts.w*arc:
    mix(mix(x0,margin,span(p,.032,.177)),x1,span(p,.489,.592));
  const top=mix(y0,y1,wide?q:span(p,.182,.933))-y+(wide?.093:.063*span(p,.177,.323))*h*arc;
  const size=wide?1+arc*.47:1-.31*span(p,.091,.202)+.32*span(p,.501,.668);
  meterBar.classList.toggle('carrying',p>.052);
  awards.classList.toggle('inTransit',p<.934);
  token.hidden=false;
  token.style.transform='translate3d('+left.toFixed(3)+'px,'+top.toFixed(3)+'px,0) translate(-50%,-50%) rotate('+(45+180*q).toFixed(2)+'deg) scale('+size.toFixed(4)+')';
  token.style.opacity=(span(p,.015,.052)*(1-span(p,.904,.949))).toFixed(4);
}

// The active handset turns into a landscape player. Keep the real bezel
// through the turn, then uncrop the selected still into its exact reel cell.
const pocket=document.createElement('div');
pocket.className='pocketCinema';
pocket.setAttribute('aria-hidden','true');
pocket.hidden=true;
pocket.innerHTML='<div class="handset"><img class="shell" alt=""><div class="display"><img alt=""></div></div>';
document.body.append(pocket);
const handset=$('.handset',pocket),shell=$('.shell',handset);
const pocketDisplay=$('.display',handset),previewStill=$('img',pocketDisplay);
function paintArchive(y){
  const {h,w,dockX,dockY,screenHeight:long,screenWidth:short,firstFilm:cell}=cuts;
  const p=reduce.matches?1:clamp(1-(positions.media-y)/h);
  if(p===cuts.lastFold&&appIndex===cuts.handset&&mediaIndex===cuts.movie)return;
  cuts.lastFold=p;
  cuts.handset=appIndex;
  cuts.movie=mediaIndex;
  const on=p>0&&p<1&&long>0;
  if(!on){
    if(!pocket.hidden){
      pocket.hidden=true;
      app.classList.remove('departing');
      screening.classList.remove('threading');
      app.inert=screening.inert=false;
    }
    return;
  }
  app.classList.add('departing');
  screening.classList.add('threading');
  app.inert=p>.19;
  screening.inert=p<.854;
  stagePoster(shell,features[appIndex][0]);
  stagePoster(previewStill,films[mediaIndex][0]);
  pocket.hidden=false;
  const take=span(p,.006,.044),leave=span(p,.036,.294);
  const drift=span(p,.042,.45),turn=span(p,.091,.486);
  const settle=span(p,.494,.857),unmask=span(p,.519,.775);
  const reveal=span(p,.795,.975),blend=span(p,.901,.97);
  const moving=Math.sin(turn*Math.PI);
  const cross=span(p,.018,.229);
  const x=mix(mix(dockX,w*.5,narrow.matches?span(p,.041,.284):drift),cell.l+cell.w*.5,settle);
  const y0=dockY-p*h*(1-cross);
  const cy=mix(mix(y0,h*.534,drift),cell.t+cell.h*.5+h*(1-p),settle);
  const size=Math.min(h*1.119,w*(narrow.matches?.907:.683));
  const enlarge=span(p,.257,.51);
  const scale=mix(mix(long,size,enlarge),cell.w,settle)/long;
  const rad=4*(1-turn);
  const offX=-.13*short*(1-drift),offY=-.01*long*(1-drift);
  const pos=(a,b)=>'translate3d('+a.toFixed(3)+'px,'+b.toFixed(3)+'px,0)';
  const angle=(axis,n)=>' rotate'+axis+'('+n.toFixed(3)+'deg)';
  app.style.setProperty('--back',leave.toFixed(4));
  app.style.setProperty('--surrender',(1-span(p,.037,.064)).toFixed(4));
  screening.style.setProperty('--room',reveal.toFixed(4));
  screening.style.setProperty('--match',span(p,.86,.89).toFixed(4));
  handset.style.width=short.toFixed(3)+'px';
  handset.style.height=long.toFixed(3)+'px';
  handset.style.transform=pos(x-short*.5,cy-long*.5)+angle('Z',rad)+
    ' perspective(1400px) '+pos(offX,offY)+angle('Y',12*(1-turn)-21*moving)+
    angle('X',-7*moving)+angle('Z',-7-turn*83)+' scale('+scale.toFixed(6)+')';
  handset.style.opacity=(take*(1-blend)).toFixed(4);
  shell.style.opacity=(1-span(p,.54,.656)).toFixed(4);
  pocketDisplay.style.width=(long*mix(.974,1,unmask)).toFixed(3)+'px';
  pocketDisplay.style.height=mix(short*.944,long*cell.h/cell.w,unmask).toFixed(3)+'px';
  pocketDisplay.style.borderRadius=(.096*short*(1-unmask)).toFixed(3)+'px';
  pocketDisplay.style.opacity=span(p,.091,.165).toFixed(4);
  previewStill.style.opacity=span(p,.129,.31).toFixed(4);
  pocketDisplay.style.setProperty('--glint',(.26*moving).toFixed(4));
  pocketDisplay.style.setProperty('--track',(-122+244*turn).toFixed(3)+'%');
}

// Keep the first canal exposure stationary while the lens passes the
// reflected outfit. At p=1 the ordinary river camera takes over at frame 0.
function measureShore(rel){
  const {h,w,river,models}=cuts;
  const start=Math.max(models,river-h);
  const base=rel(stand,start),model=rel(figure,start);
  cuts.liftFromStage=start;
  cuts.shore={base,model,top:start-models};
  cuts.lastShore=null;
}
function paintShore(y){
  const {h,w,full,river,liftFromStage:start,shore}=cuts;
  const p=reduce.matches?-1:clamp((y-start)/Math.max(1,river-start));
  if(p===cuts.lastShore)return;
  cuts.lastShore=p;
  if(p<=0||p>=1){
    if(bank.classList.contains('overflowing')){
      bank.classList.remove('overflowing');
      castPage.classList.remove('wading');
      castPage.inert=false;
      castPage.style.translate=gateView.style.translate='';
      stand.style.transform='';
      surfacePlane.style.opacity='0';
      waterPass?.set(null);
      if(y<river)gateView.style.opacity='0';
      queueActor();
    }
    return;
  }
  const {base,model,top}=shore;
  const studio=cast.classList.contains('inStudio')&&!rigState.full&&model.w>0;
  if(studio&&!waterPass)prepareWater();
  const live=studio&&!!waterPass;
  const entrance=span(p,.034,.272),pan=span(p,.09,.637);
  const tilt=span(p,.14,.78),dive=span(p,.206,.705);
  const stageY=y-start;
  const factor=1+.135*tilt;
  const ax=model.l+model.w*.5;
  const match=outfits[actorIndex][0]==='21';
  const fit=match?Math.min(.924,.982*model.w/Math.max(1,model.h)):Math.min(1,1.38*model.w/Math.max(1,model.h));
  const foot=.5+fit*(match?.450:.414);
  const ay=model.t+foot*model.h;
  const x=mix(ax,.50*w,pan);
  const dy=live?(-.091*h*tilt-(ay+.061*h)*dive):-.23*h*tilt;
  const signed=ay+dy;
  const dx=x-ax;
  castPage.classList.add('wading');
  castPage.inert=p>.201;
  castPage.style.translate='0 '+stageY.toFixed(3)+'px';
  castPage.style.setProperty('--fadeCrew',(1-entrance).toFixed(4));
  castPage.style.setProperty('--lastLight',(1-span(p,live?.743:.118,live?.944:.865)).toFixed(4));
  if(studio){
    const tx=dx-(ax-base.l)*(factor-1),ty=dy-(ay-base.t)*(factor-1);
    stand.style.transform='translate3d('+tx.toFixed(2)+'px,'+ty.toFixed(2)+'px,0) scale('+factor.toFixed(5)+')';
    if(rigState.z||rigState.zoom>.01)queueActor();
  }
  const rack=span(p,.49,1);
  const width=full*(1+.243*(1-rack)),height=width*.5625;
  const offset=cuts.portraitWater?.5:.5-.002/Math.max(.72,1-w/full);
  const left=(w-width)*offset;
  const center=(h-height)*.5;
  const active=live&&p<.946;
  surfacePlane.style.top=top.toFixed(2)+'px';
  surfacePlane.style.opacity=active?span(p,.046,.312).toFixed(4):'0';
  waterPass?.set(active?{p,w,h,x,y:signed,fw:model.w*factor,fh:model.h*factor,foot,left,top:center,wide:width,tall:height}:null);
  bank.classList.add('overflowing');
  gateView.style.translate='0 '+(y-river).toFixed(3)+'px';
  gateView.style.clipPath='none';
  gateView.style.opacity='1';
  gateView.style.setProperty('--panorama','translate3d('+left.toFixed(3)+'px,'+center.toFixed(3)+'px,0) scale('+(width/full).toFixed(6)+')');
  gateView.style.setProperty('--shutter',((1-rack)*.31).toFixed(3));
  const show=span(p,.877,1);
  gateView.style.setProperty('--signal',show.toFixed(3));
}

// First see the doors high behind the party rewards. As the party clears
// the top edge the car rises to the player and its practical lights switch on.
const assembly=$('#squad');
function paintBoarding(y){
  const {car,h}=cuts;
  const {dark}=positions;
  const left=car-y,from=dark-h;
  const open=!reduce.matches&&y>from&&left>0&&left<h*1.816;
  if(!open){
    if(assembly.classList.contains('waiting')){
      assembly.classList.remove('waiting');
      cabin.classList.remove('boarding');
      cabin.style.translate='';
    }
    return;
  }
  assembly.classList.add('waiting');
  cabin.classList.add('boarding');
  const lift=.52*span(y,from,car)+.48*span(y,dark-.28*h,car);
  const bright=span(y,dark-.23*h,car-.044*h);
  const show=span(y,car-.406*h,car-.143*h);
  const top=Math.max(0,dark-y);
  const move=left*mix(.925,1,lift);
  cabin.style.translate='0 '+(-move).toFixed(3)+'px';
  cabin.style.setProperty('--beginning',Math.max(0,top-left+move).toFixed(3)+'px');
  cabin.style.setProperty('--push',(1+(1-lift)*.31).toFixed(4));
  cabin.style.setProperty('--shutter',((1-bright)*.84).toFixed(3));
  cabin.style.setProperty('--signal',show.toFixed(3));
  assembly.style.setProperty('--lights',(1-span(y,dark-.329*h,car-.093*h)).toFixed(3));
}

// Keep the silhouette continuous from the dark milestone to white paper.
// The background and typography move independently of the printed object.
const catalogue=edition.firstElementChild;
const pullPrint=new Image();
pullPrint.alt='';pullPrint.className='loosePrint';pullPrint.src=img('award');
pullPrint.setAttribute('aria-hidden','true');
catalogue.append(pullPrint);
function paintFolio(y){
  const {ink}=positions,{h,print}=cuts;
  const start=Math.max(cuts.endMeter,ink-h);
  const p=reduce.matches||y<=start+1.5?0:y>=ink-1.5?1:clamp((y-start)/Math.max(1,ink-start));
  if(p===cuts.lastPage)return;
  cuts.lastPage=p;
  if(p===0||p===1){
    if(edition.classList.contains('unfolding')){
      edition.classList.remove('unfolding');
      awards.classList.remove('unfolding');
      awards.inert=catalogue.inert=false;
      awards.style.translate=catalogue.style.transform='';
    }
    return;
  }
  edition.classList.add('unfolding');awards.classList.add('unfolding');
  const {source:a,dest:b}=print;
  const lift=span(p,.084,.756);
  const size=span(p,.09,.782);
  const paper=span(p,.046,.416);
  const lettering=span(p,.393,.826);
  const cross=span(p,.813,.874);
  const x=mix(a.x,b.x,lift);
  const dy=mix(a.y-start,b.y,span(p,.022,.731))-.044*h*Math.sin(lift*Math.PI);
  const scale=mix(a.w/b.w,1,size);
  const angle=mix(a.angle,b.angle,span(p,.105,.742));
  awards.style.translate='0 '+(y-start).toFixed(2)+'px';
  awards.style.setProperty('--slip',(-paper*h*.074).toFixed(2)+'px');
  awards.inert=p>.124;
  catalogue.inert=p<.91;
  catalogue.style.transform='translate3d(0,'+(y-ink).toFixed(2)+'px,0)';
  catalogue.style.setProperty('--paperWhite',paper.toFixed(4));
  catalogue.style.setProperty('--writing',lettering.toFixed(4));
  catalogue.style.setProperty('--resting',cross.toFixed(4));
  catalogue.style.setProperty('--shine',(.24*span(p,.086,.28)*(1-span(p,.36,.68))).toFixed(3));
  catalogue.style.setProperty('--beam',mix(66,-108,span(p,.075,.711)).toFixed(3)+'%');
  pullPrint.style.width=b.w.toFixed(1)+'px';
  pullPrint.style.transform='translate3d('+x.toFixed(2)+'px,'+dy.toFixed(2)+'px,0) translate(-50%,-50%) rotate('+angle.toFixed(3)+'deg) scale('+scale.toFixed(5)+')';
}
