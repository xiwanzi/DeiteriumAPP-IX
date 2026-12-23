// Excerpts from the project's ArchiveReadingScenario. The flip, personal
// hand-off and the closing postcard are an optional local story treatment.
const receiptKey='deuterium-ix.fogport-receipt.v1';
function heldReceipt(){
  try{return localStorage.getItem(receiptKey)==='yes'}
  catch{return false}
}
let received=heldReceipt();
addEventListener('storage',e=>{if(e.key===receiptKey||e.key===null)received=heldReceipt()});
const letters=[
 ['mail','井上传来的回执','货场信件','第一炉没有成形。','第三炉的叶轮已经过闸，交班后请替我把回执捎到井上。'],
 ['report','七号泵复测单','工务报告　/　附页','旧图纸留下了尺寸。','雾港工务组重新浇铸泵壳，把每一次试转记在这里。','复核完毕。']
];
function paperwork(origin){
  const back=()=>openNote(origin);
  let page=origin===3?1:0;
  openPanel('<div class="binding"><div class="stationPage"></div></div><div class="readingToolbar">'+
    '<button class="simple backNotes">'+icon('arr','prev')+'返回物件</button>'+
    '<div class="readingNav"><button class="outerPage" aria-label="上一页">'+icon('arr','prev')+'</button>'+
    '<div class="mono" id="paperN"></div><button class="jump" id="readNext"></button></div></div>','reader');
  const stage=$('.stationPage'),count=$('#paperN'),next=$('#readNext'),prev=$('.outerPage');
  function draw(n){
    const [file,title,kind,...lines]=letters[n];
    stage.className='stationPage '+file;
    stage.innerHTML='<div class="paperId"><b>雾港工务组</b><span>WH　/　07-B</span></div>'+
      '<div class="paperType">'+kind+'</div><h2 id="panelTitle">'+title+'</h2>'+
      '<div class="paperBody">'+lines.map(line=>'<p>'+line+'</p>').join('')+'</div>'+
      '<div class="paperEnd"><span>雾港七号闸　/　'+(n?'档案库':'卸压货场')+'</span><span>文书节选</span></div>'+
      '<div class="signMark" aria-label="已签收"><span>FOGPORT　VII</span><b>已签收</b></div>';
    stage.classList.toggle('signed',received);
    prev.disabled=!n;
    count.textContent=pad(n+1)+' / 02';
    next.innerHTML=!n?'翻开附页 '+arrow:received?'收好回执 '+icon('tick'):'签收回执 '+icon('tick');
  }
  function flip(n){
    if(n===page)return;
    if(!reduce.matches){
      const old=stage.cloneNode(true);
      old.setAttribute('aria-hidden','true');
      $('h2',old).removeAttribute('id');
      stage.after(old);
      const forward=n>page;
      old.style.transformOrigin=forward?'left center':'right center';
      old.animate([{transform:'rotateY(0)',filter:'brightness(1)',opacity:1},
        {transform:'rotateY('+(forward?-57:57)+'deg)',filter:'brightness(.71)',opacity:.76,offset:.62},
        {transform:'rotateY('+(forward?-102:102)+'deg)',filter:'brightness(.52)',opacity:0}],
        {duration:544,easing:'cubic-bezier(.35,.08,.22,1)'}).finished.then(()=>old.remove(),()=>old.remove());
    }
    page=n;
    draw(page);
  }
  draw(page);
  $('.backNotes').onclick=back;
  next.onclick=()=>{
    if(!page){flip(1);return}
    if(received){back();return}
    received=true;
    try{localStorage.setItem(receiptKey,'yes')}catch{}
    stage.classList.add('signed','fresh');
    next.innerHTML='收好回执 '+icon('tick');
    cue('reward');
  };
  prev.onclick=()=>flip(0);
  swipe($('.binding'),dir=>flip(dir>0?1:0));
  const keys=e=>{
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();flip(e.key==='ArrowRight'?1:0)}
  };
  panel.addEventListener('keydown',keys);
  modalCleanup=()=>panel.removeEventListener('keydown',keys);
}
