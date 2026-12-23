// Souvenir passes. The artwork is always one of the project's rendered plates.
// The name is typeset in the browser. Nothing is uploaded, including the PNG.
const passArt=[
  ['reconstruction','返回者','THE RETURNER',.674],
  ['warden','雾港七号闸','FOGPORT  VII',.669],
  ['arena-team','多人前线','FRONTLINE',.686],
  ['launch-pad','重返星空','LIFTOFF',.407],
  ['canal','桥边的好天气','OFF DUTY',.572],
  ['pass-home','远征归来','ALL FOUR HOME',.50]
];
let passIndex=0;
const offlineSets={};
async function artUrl(id){
  // Only file tabs need this alternate representation of the very same WebPs.
  // Load the larger print set only on demand, never on a normal HTTP visit.
  if(location.protocol!=='file:')return img(id);
  const prints=/^(phone-|wall-)/.test(id);
  const team=id.startsWith('seat-');
  const key=team?'IXSquad':prints?'IXPrints':'IXPassArt';
  if(!offlineSets[key])offlineSets[key]=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src=team?'assets/squad-offline.js':prints?'assets/prints-offline.js':'assets/pass-offline.js';
    script.onload=()=>{
      resolve(window[key]);
      delete window[key];
      script.remove();
    };
    script.onerror=()=>{
      script.remove();
      delete offlineSets[key];
      reject(new Error('Offline art unavailable'));
    };
    document.head.appendChild(script);
  });
  const files=await offlineSets[key];
  if(!files[id])throw Error('Missing image '+id);
  return 'data:image/webp;base64,'+files[id];
}
function prepareDownload(link,id){
  // file: links to neighbouring assets can navigate instead of downloading.
  if(location.protocol!=='file:'){
    const src=img(id);
    if(new URL(src,location.href).origin===location.origin)return;
    // A cross-origin download attribute can navigate away from the campaign.
    // Reuse the already displayed image via a local object URL.
    const previous=link.dataset.objectUrl;
    if(previous)URL.revokeObjectURL(previous);
    delete link.dataset.objectUrl;
    link.dataset.image=id;
    link.removeAttribute('href');
    link.setAttribute('aria-disabled','true');
    const filename=link.download;
    link.removeAttribute('target');
    fetch(src,{mode:'cors',credentials:'omit'}).then(response=>{
      if(!response.ok||!response.headers.get('Content-Type')?.startsWith('image/'))throw Error('Image unavailable');
      return response.blob();
    }).then(blob=>{
      if(!link.isConnected||link.dataset.image!==id||!panel.open)return;
      const url=URL.createObjectURL(blob);
      link.dataset.objectUrl=url;
      link.href=url;
      link.download=filename;
      link.removeAttribute('aria-disabled');
      panel.addEventListener('close',()=>URL.revokeObjectURL(url),{once:true});
    }).catch(()=>{
      if(!link.isConnected||link.dataset.image!==id)return;
      link.href=src;link.target='_blank';link.rel='noopener noreferrer';
      link.removeAttribute('aria-disabled');
    });
    return;
  }
  link.removeAttribute('href');
  link.dataset.image=id;
  link.setAttribute('aria-disabled','true');
  artUrl(id).then(src=>{
    if(!link.isConnected||link.dataset.image!==id)return;
    link.href=src;
    link.removeAttribute('aria-disabled');
  }).catch(()=>{
    if(!link.isConnected||link.dataset.image!==id)return;
    link.href=img(id);
    link.target='_blank';
    link.removeAttribute('download');
    link.removeAttribute('aria-disabled');
    link.textContent='打开原图';

  });
}
async function passImage(id){
  const image=new Image();
  image.src=await artUrl(id);
  await image.decode();
  return image;
}
async function printPass(index,name){
  const [id,title,en,focus]=passArt[index];
  const [art]=await Promise.all([passImage(id),document.fonts.ready]);
  const card=document.createElement('canvas');
  card.width=1200;card.height=1800;
  card.setAttribute('role','img');
  card.setAttribute('aria-label',name+' 的公测纪念票 · '+title);
  const c=card.getContext('2d',{alpha:false});
  const yellow='#fff043',black='#0a0e12',white='#ffffff',mono='Mono,Harmony,monospace',body='Geist,Harmony,"Microsoft YaHei",sans-serif';
  const draw=(s,x,y,size,weight,color=white,space=0,family=body,width=1080,right=false)=>{
    c.fillStyle=color;
    c.font=weight+' '+size+'px '+family;
    if('letterSpacing' in c)c.letterSpacing=space+'px';
    c.textAlign=right?'right':'left';
    c.fillText(s,x,y,width);
  };
  const line=(x1,y1,x2,y2,width,color)=>{
    c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.strokeStyle=color;c.lineWidth=width;c.stroke();
  };
  const box=(x,y,w,h,color)=>{c.fillStyle=color;c.fillRect(x,y,w,h)};
  const scale=Math.max(1200/art.width,1312/art.height);
  const w=art.width*scale,h=art.height*scale;
  const x=Math.max(1200-w,Math.min(0,600-w*focus));
  c.drawImage(art,x,(1312-h)/2,w,h);
  const shade=c.createLinearGradient(0,0,0,1312);
  for(const [at,color] of [[0,'#050a13cf'],[.23,'#050a1300'],[.52,'#050a1300'],[.76,'#050a1338'],[1,'#05080eea']])shade.addColorStop(at,color);
  box(0,0,1200,1312,shade);
  draw('DEUTERIUM',67,106,54,861,white,2.1);
  const labelWidth=c.measureText('DEUTERIUM').width;
  draw('IX',84+labelWidth,106,54,881,yellow,2.1);
  draw('OPEN BETA',1131,103,30,660,white,5,mono,350,true);
  line(69,149,1131,149,2,'#ffffff86');
  draw('于此，重构我们的世界。',68,219,32,650,white,4);
  box(70,1096,67,8,yellow);
  draw(pad(index+1)+'  /  '+en,161,1111,30,660,yellow,2.1,mono,802);
  draw(title,62,1243,106,870,white,1);
  draw('2026',1131,1237,61,780,white,-1,body,300,true);
  box(0,1312,1200,488,yellow);
  draw('公测纪念票',71,1408,31,830,black,4);
  draw('RESIDENT  /  IX',1105,1408,28,620,black,3.1,mono,396,true);
  draw(name,65,1546,97,820,black,-1.14,body,1040);
  c.setLineDash([11,10]);line(0,1616,1200,1616,2,'#11151bb8');c.setLineDash([]);
  for(const side of [0,1200]){c.fillStyle=black;c.beginPath();c.arc(side,1616,23,0,2*Math.PI);c.fill()}
  draw('2026.12.31',66,1711,57,811,black,-.99);
  draw('12:00   UTC+8',400,1708,35,671,black,0,mono);
  draw('公测预约  /  仅供纪念',70,1760,22,600,black,3);
  const code=[6,4,5,10,3,13,5,2,14,2,4,8,3,6,3,9,4,3,8,2,3,11,8,12,4,2,3,8,4,7,4,3,4,9,5,6];
  let bar=1120;
  for(let j=0;j<code.length;j++){
    bar-=code[j];box(bar,1669,code[j],86,black);
    bar-=j%3===0?7:4;
  }
  return card;
}
function passGallery(){
  const root=$('.passDisplay'),picker=$('.passPicker'),saveButton=$('#keepPass');
  const count=passArt.length-(shelf===fullArchive?0:1);
  let url=null,version=0;
  passIndex=cycle(passIndex,count);
  picker.innerHTML=passArt.slice(0,count).map(([id,label],i)=>
    '<button type="button" aria-label="纪念票 · '+label+'" aria-pressed="'+(passIndex===i)+'">'+pad(i+1)+'</button>').join('');
  const buttons=all('button',picker);
  async function choose(n){
    const turn=++version;
    const index=passIndex=cycle(n,count);
    saveButton.removeAttribute('href');
    saveButton.setAttribute('aria-disabled','true');
    buttons.forEach((el,i)=>el.setAttribute('aria-pressed',String(i===index)));
    $('#passStyle').textContent=passArt[index][1];
    try{
      const card=await printPass(index,state.player);
      if(version!==turn||!root.isConnected)return;
      root.replaceChildren(card);
      card.toBlob(blob=>{
        if(!blob||version!==turn||!root.isConnected)return;
        if(url)URL.revokeObjectURL(url);
        url=URL.createObjectURL(blob);
        saveButton.href=url;
        saveButton.download='Deuterium-IX-'+passArt[index][0]+'.png';
        saveButton.removeAttribute('aria-disabled');
      },'image/png');
    }catch{
      if(version!==turn||!root.isConnected)return;
      const photo=new Image();
      photo.src=img(passArt[index][0]);
      photo.alt=passArt[index][1];
      root.replaceChildren(photo);
      saveButton.textContent='当前浏览器无法导出纪念票';
    }
  }
  buttons.forEach((b,i)=>b.onclick=()=>choose(i));
  choose(passIndex);
  swipe(root,dir=>choose(passIndex+dir));
  const keys=e=>{
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();choose(passIndex+(e.key==='ArrowRight'?1:-1))}
  };
  panel.addEventListener('keydown',keys);
  modalCleanup=()=>{version++;panel.removeEventListener('keydown',keys);if(url)URL.revokeObjectURL(url)};
}
