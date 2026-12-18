// Every seat was rendered from the same lens in the landing scene. Only the
// requested four outfits are composited, and all player names stay local.
const photoButton=$('#groupPhoto'), souvenirBand=$('.teamLoot>img');
let photoVisible=false, backdropKey='', localBackdrop=null, backdropVersion=0;
const fullTeam=members=>members.length===4&&members.every(player=>!!player.name);
function photoLineup(members){
  return members.map(({name,avatar},i)=>{
    const code=memberCodes[avatar-1],entry=outfits.find(v=>v[0]===code);
    return {name,code,slot:i,style:entry[1],authors:entry[6]};
  });
}
async function teamExposure(line,exporting=true){
  const frames=['seat-terrace',...line.map(({code,slot})=>'seat-'+code+'-'+slot)];
  const pictures=await Promise.all(frames.map(async id=>{
    if(exporting)return passImage(id);
    const picture=new Image();
    picture.src=img(id);
    await picture.decode();
    return picture;
  }));
  const canvas=document.createElement('canvas');
  canvas.width=exporting?2880:1440;
  canvas.height=exporting?1620:810;
  const ctx=canvas.getContext('2d',{alpha:false});
  ctx.drawImage(pictures[0],0,0,canvas.width,canvas.height);
  for(const i of [0,2,3,1]){
    const f=pictures[i+1],w=Math.round(canvas.height*f.naturalWidth/f.naturalHeight);
    ctx.drawImage(f,i>=2?canvas.width-w:0,0,w,canvas.height);
  }
  return canvas;
}
const photoBlob=(canvas,type='image/png',quality)=>new Promise((resolve,reject)=>{
  canvas.toBlob(blob=>blob?resolve(blob):reject(Error('Empty image')),type,quality);
});
function restoreBand(){
  souvenirBand.src=img('reunion');
  if(localBackdrop)URL.revokeObjectURL(localBackdrop);
  localBackdrop=null;
}
function updateEnsemble(){
  const full=fullTeam(state.members);
  photoButton.hidden=!full;
  $('.localNote').hidden=full;
  const key=full?state.members.map(x=>x.avatar).join('.'):'';
  if(backdropKey===key)return;
  const version=++backdropVersion;
  if(!full){backdropKey='';restoreBand();return}
  if(!photoVisible){backdropKey='';restoreBand();return}
  backdropKey=key;
  const line=photoLineup(state.members);
  teamExposure(line,location.protocol==='file:').then(view=>photoBlob(view,'image/jpeg',.89)).then(blob=>{
    if(version!==backdropVersion)return;
    const url=URL.createObjectURL(blob);
    const previous=localBackdrop;
    souvenirBand.src=localBackdrop=url;
    if(previous)URL.revokeObjectURL(previous);
  }).catch(()=>{if(version===backdropVersion){backdropKey='';restoreBand()}});
}
const ensembleObserver=new IntersectionObserver(rows=>{
  photoVisible=rows[0].isIntersecting;
  if(photoVisible)updateEnsemble();
},{rootMargin:'680px 0px'});
ensembleObserver.observe($('#squad'));
function composePrint(capture,line,named){
  const sheet=document.createElement('canvas');
  sheet.width=2880;sheet.height=1944;
  sheet.setAttribute('role','img');
  sheet.setAttribute('aria-label','小队合影 · '+line.map(v=>named?v.name:v.style).join('、'));
  const c=sheet.getContext('2d',{alpha:false});
  const ink='#0c1118',lemon='#ffec30',plain='#f6f5ef';
  const sans='Geist,Harmony,"Microsoft YaHei",sans-serif',mono='Mono,Harmony,monospace';
  function box(x,y,w,h,f){c.fillStyle=f;c.fillRect(x,y,w,h)}
  function type(text,x,y,pt,weight,color,max,align='left',family=sans,spacing=0){
    c.fillStyle=color;c.textAlign=align;c.font=weight+' '+pt+'px '+family;
    if('letterSpacing' in c)c.letterSpacing=spacing+'px';
    c.fillText(text,x,y,max);
  }
  c.drawImage(capture,0,0);
  const shade=c.createLinearGradient(0,0,0,231);
  shade.addColorStop(0,'#070f1bac');shade.addColorStop(.53,'#0c17283b');shade.addColorStop(1,'#0c172800');
  box(0,0,2880,231,shade);
  type('DEUTERIUM',78,104,58,850,'white',456,'left',sans,3.2);
  const badge=c.measureText('DEUTERIUM').width+96;
  type('IX',badge,104,58,900,lemon,120,'left',sans,2.2);
  type('SQUAD   /   04',1439,100,34,700,'white',680,'center',mono,5.4);
  type('2026.12.31',2802,104,49,770,'white',594,'right',sans,1.1);
  box(0,1620,2880,324,plain);
  for(const [i,person] of line.entries()){
    const left=720*i+72;
    if(i)box(720*i,1667,2,133,'#171c2447');
    box(left,1666,60,39,lemon);
    type(pad(i+1),left+30,1696,29,750,ink,58,'center',mono);
    type(named?person.style:'YES STEVE MODEL',left+84,1697,29,630,ink,463,'left',named?sans:mono,3.2);
    const name=named?person.name:person.style;
    const size=Math.min(76,Math.max(42,Math.floor(640/name.length)));
    type(name,left-2,1793,size,770,ink,587,'left',sans,-1.3);
  }
  box(72,1845,2736,2,'#171c242e');
  const creators=[...new Set(line.flatMap(p=>p.authors.split(' · ')))].join('  /  ');
  type('酒狐　'+creators,72,1906,27,520,'#3d454e',1970,'left',sans,1);
  type('YSM   /   CC BY-NC-SA 4.0',2808,1906,27,580,'#333b43',688,'right',mono,2);
  return sheet;
}
function groupPortrait(){
  if(!fullTeam(state.members))return;
  const roster=state.members.map(m=>({...m}));
  openPanel('<div class="pictureBar"><div><div class="micro">SQUAD　/　04</div><h2 id="panelTitle">全员到齐</h2></div>'+
    '<button type="button" id="turnOrder">'+icon('arr')+'换站位</button></div>'+
    '<div class="photoPrint" aria-busy="true"><span role="status">正在对焦…</span></div>'+
    '<div class="pictureActions"><button id="useNames" type="button" aria-pressed="true">'+icon('tick')+'显示昵称</button>'+
    '<a class="jump" id="saveGroup" aria-disabled="true" download="Deuterium-IX-Squad.png">保存合影 '+icon('save')+'</a></div>'+
    '<div class="pictureCredit">照片只保存在本机，换站位不会更改队伍。<button type="button" id="photoCredit">创作者署名 ↗</button></div>',
    'photoDialog');
  const view=$('.photoPrint'),turn=$('#turnOrder'),save=$('#saveGroup'),toggle=$('#useNames');
  $('#photoCredit').onclick=showCredits;
  let url=null,revision=0,offset=0,negative=null;
  async function shoot(reframe){
    const current=++revision;
    const subjects=photoLineup(roster.map((_,i)=>roster[cycle(i+offset,4)]));
    const active=()=>current===revision&&panel.open&&view.isConnected;
    save.removeAttribute('href');
    save.setAttribute('aria-disabled','true');
    view.setAttribute('aria-busy','true');
    if(reframe)negative=null;
    try{
      const [capture]=await Promise.all([negative||teamExposure(subjects),document.fonts.ready]);
      if(!active())return;
      negative=capture;
      const card=composePrint(capture,subjects,toggle.getAttribute('aria-pressed')==='true');
      view.replaceChildren(card);
      if(!reduce.matches&&reframe)card.animate([{opacity:.28,scale:'1.026'},{opacity:1,scale:'1'}],
        {duration:415,easing:'cubic-bezier(.17,.75,.24,1)'});
      view.setAttribute('aria-busy','false');
      const data=await photoBlob(card);
      if(!active())return;
      if(url)URL.revokeObjectURL(url);
      save.href=url=URL.createObjectURL(data);
      save.removeAttribute('aria-disabled');
    }catch{
      if(!active())return;
      view.setAttribute('aria-busy','false');
      view.innerHTML='<span role="alert">合影暂时无法加载。请重试。</span>';
      turn.textContent='重新拍摄';
      turn.onclick=()=>groupPortrait();
    }
  }
  turn.onclick=()=>{offset=cycle(offset+1,4);shoot(true)};
  toggle.onclick=()=>{toggle.setAttribute('aria-pressed',String(toggle.getAttribute('aria-pressed')!=='true'));shoot(false)};
  modalCleanup=()=>{revision++;negative=null;if(url)URL.revokeObjectURL(url)};
  shoot(true);
}
photoButton.onclick=groupPortrait;
