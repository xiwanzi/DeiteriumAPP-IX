// The stage always displays the selected model.
const cast=$('.castingStage');
all('.castingControls .arrows button').forEach((button,i)=>{
  button.onclick=()=>wear(actorIndex+(i?1:-1));
});

// These plates are part of the scrolling sequence. The second frame
// matches the river shot, and the fourth becomes the phone wallpaper.
const cityStories=[
  {title:'东岸站',tag:'工业航天',en:'DSA',plate:'assets/east-memory.jpg',alt:'旧历最后一次飞行的照片，题字「下一次，换你去看。」'},
  {title:'桥下的钓位',tag:'垂钓',en:'FISHING',plate:img('canal')},
  {title:'居民合影',tag:'社交',en:'COMMUNITY',plate:img('play-community-gathering')},
  {title:'水乡古镇',tag:'建造',en:'BUILDING',plate:img('hero-1-water-town'),alt:'晨雾中的河道，两岸是白墙黛瓦的徽派民居。'}
];
const album=$('.cityAlbum');
album.innerHTML=cityStories.map(({plate,alt='',tag,title,en})=>
  '<figure class="cityStory reveal"><img src="'+plate+'" loading="lazy" class="cover" alt="'+alt+'" draggable="false">'+
  '<figcaption class="storyCopy"><span class="micro">'+en+'　/　'+tag+'</span><strong>'+title+'</strong></figcaption></figure>').join('');

// Hold the crop at the handoff so the phone picks up the same pixels.
function cityPan(y){
  const pan=(positions.album-Math.min(y,cuts.ledge))/innerHeight*-.064+.01;
  return Math.min(.078,Math.max(-.078,pan));
}

// Four official companion-app screen captures. Keep the physical phone bezels.
const app=$('#app'), screens=$('.screens');
const features=[
  ['provided-store-v2','居民商城','浏览在售商品与店铺。','MARKET'],
  ['provided-categories','商品分类','按用途查找家具和陈设。','CATALOG'],
  ['provided-chat-v2','好友消息','用手机收发好友消息。','MESSAGES'],
  ['provided-wallet-v2','我的钱包','查询余额与交易明细。','WALLET']
];
const featureList=$('.featureList');
featureList.innerHTML=features.map(([id,title,desc,en],i)=>'<button><i>'+pad(i+1)+'</i><b>'+title+'</b><span>'+desc+'</span>'+arrow+'</button>').join('');
screens.innerHTML=features.map(([src,label],i)=>'<img width="1291" height="2751" alt="'+label+'界面" loading="lazy" src="'+img(src)+'">').join('');
const phones=all('img',screens), appChoices=all('button',featureList);
let appIndex=-1, overrideAt=null;
function choosePhone(index,user=false){
  index=cycle(index,features.length);
  if(user)overrideAt=scrollY;
  if(index===appIndex)return;
  appIndex=index;
  appChoices.forEach((el,i)=>el.setAttribute('aria-pressed',String(i===index)));
  phones.forEach((phone,i)=>phone.dataset.layer=cycle(i-index,4));
  $('#appCurrent').textContent=pad(index+1)+'　/　'+features[index][3];
  if(user&&app.classList.contains('departing'))requestPaint();
}
appChoices.forEach((b,i)=>b.onclick=()=>choosePhone(i,true));
choosePhone(0);
swipe($('.devices'),step=>choosePhone(appIndex+step,true));
function paintCity(y){
  const vh=innerHeight;
  if(!reduce.matches&&y>positions.city-vh&&y<positions.city+positions.square){
    album.style.setProperty('--pan',cityPan(y).toFixed(4));
  }
  const start=positions.companion, h=positions.phones;
  if(y<start-h||y>start+positions.appHeight)return;
  if(overrideAt!==null&&Math.abs(y-overrideAt)>.089*h)overrideAt=null;
  const p=clamp((y-start)/Math.max(1,positions.appHeight-h));
  if(!reduce.matches){
    const arrive=span(y,start-h*.85,start);
    screens.style.setProperty('--lift',(1-arrive)*205+'px');
    screens.style.setProperty('--spin',((1-arrive)*-12+4*p)+'deg');
    if(overrideAt===null)choosePhone(Math.min(3,Math.floor(p*4)));
  }
}

function inspectApp(index){
  const render=n=>{
    n=cycle(n,features.length);
    choosePhone(n,true);
    const [id,name,desc,en]=features[n];
    const plate=new Image();
    plate.alt=name+'界面';
    plate.src=img(id);
    $('.devicePlate',inside).replaceChildren(plate);
    if(!reduce.matches)plate.animate([{opacity:.24,transform:'translateY(12px)'},{opacity:1,transform:'none'}],{duration:340,easing:'ease-out'});
    $('.readerBody .micro',inside).textContent=pad(n+1)+'　/　'+en;
    $('h2',inside).textContent=name;
    $('p',inside).textContent=desc;
    all('.phoneSteps button',inside).forEach((el,i)=>el.setAttribute('aria-pressed',String(i===n)));
  };
  openPanel('<div class="devicePlate"></div><div class="readerBody"><div class="micro"></div>'+
    '<div aria-live="polite"><h2 id="panelTitle"></h2><p></p></div>'+
    '<div class="readerNav"><button aria-label="上一张">'+icon('arr','prev')+'</button><div class="phoneSteps">'+
    features.map(([,name])=>'<button aria-label="'+name+'"></button>').join('')+
    '</div><button aria-label="下一张">'+arrow+'</button></div></div>','appReader');
  const step=delta=>render(appIndex+delta);
  all('.readerNav > button',inside).forEach((btn,i)=>btn.onclick=()=>step(i?1:-1));
  all('.phoneSteps button',inside).forEach((btn,i)=>btn.onclick=()=>render(i));
  swipe($('.devicePlate',inside),step);
  const keys=e=>{
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();step(e.key==='ArrowRight'?1:-1)}
  };
  panel.addEventListener('keydown',keys);
  modalCleanup=()=>panel.removeEventListener('keydown',keys);
  render(index);
}
screens.onclick=e=>{
  if(e.target.dataset.layer==='1')choosePhone(appIndex+1,true);
  else inspectApp(appIndex);
};
