'use strict';

// Shared UI and local state. All media paths work in a plain file:// tab.
const $ = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
const pad = value => String(value).padStart(2, '0');
const clamp = value => Math.max(0, Math.min(1, value));
const smooth = value => clamp(value) ** 2 * (3 - 2 * clamp(value));
const span = (v, a, b) => smooth((v - a) / (b - a));
const mix = (a,b,t) => a + (b-a)*t;
const img = id => 'assets/' + id + '.webp';
const icon = (name, cls = '') => '<svg aria-hidden="true" class="' + cls + '"><use href="#' + name + '"/></svg>';
const arrow = icon('arr');
const playRing = '<span class="playRing">' + icon('play') + '</span>';
const systemMotion = matchMedia('(prefers-reduced-motion: reduce)');
const reduce = {matches:systemMotion.matches};
let customMotion = false;
try{
  const stored=localStorage.getItem('deuterium-ix.reduced');
  if(stored!==null){customMotion=true;reduce.matches=stored==='true'}
}catch{}
function setMotion(reduced,byUser=true){
  customMotion=byUser;
  lastViewY=scrollY;
  stopTravel();
  reduce.matches=reduced;
  if(reduced)hush();
  queueActor();
  document.documentElement.classList.toggle('quiet',reduced);
  if(byUser)try{localStorage.setItem('deuterium-ix.reduced',String(reduced))}catch{}
  measure();
  requestPaint();
}
document.documentElement.classList.toggle('quiet',reduce.matches);
const fine = matchMedia('(hover: hover) and (pointer: fine)');
const narrow = matchMedia('(max-width: 760px)');
const short = matchMedia('(max-height: 530px) and (orientation: landscape)');
const padStyle = n => n.toFixed(3);
const topbar = $('#top'), panel = $('#panel'), inside = $('#inside');
const nav = all('#top nav a');
const openingDate = Date.parse('2026-12-31T12:00:00+08:00');
const emptySquad=()=>Array.from({length:4},(_,i)=>({name:'',avatar:i+1}));
const state={player:'',members:emptySquad(),campaign:null,me:null,account:null};
const total=()=>state.campaign?.count??null;
let toastTimer;
function toast(message){
  $('#toast').textContent=message;
  $('#toast').classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),2900);
}
function swipe(node, action, threshold=44){
  let start;
  node.addEventListener('touchstart',e=>{
    start=e.touches.length===1 ? [e.touches[0].clientX,e.touches[0].clientY] : null;
  },{passive:true});
  node.addEventListener('touchend',e=>{
    if(!start)return;
    const dx=e.changedTouches[0].clientX-start[0],dy=e.changedTouches[0].clientY-start[1];
    if(Math.abs(dx)>threshold&&Math.abs(dx)>Math.abs(dy)*1.7) action(dx<0?1:-1);
    start=null;
  },{passive:true});
  node.addEventListener('touchcancel',()=>{start=null});
}

let modalCleanup = null;
function flipKeys(step){
  const handler=e=>{
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault();
      step(e.key==='ArrowLeft'?-1:1);
    }
  };
  panel.addEventListener('keydown',handler);
  const prior=modalCleanup;
  modalCleanup=()=>{panel.removeEventListener('keydown',handler);prior?.()};
}
function cleanupPanel(){
  if(modalCleanup) modalCleanup();
  modalCleanup=null;
  all('video',inside).forEach(v=>v.pause());
}
function openPanel(content,type=''){
  stopTravel();
  cleanupPanel();
  panel.className=type;
  inside.innerHTML=content;
  if(!panel.open) panel.showModal();
  panel.scrollTop=0;
  ($('input:not([type=range])',inside)||$('.exit')).focus({preventScroll:true});
  requestPaint();
}
const heading = (label,title) => '<div class="eyebrow">'+label+'</div><h2 id="panelTitle">'+title+'</h2>';
panel.addEventListener('close',()=>{
  cleanupPanel();
  inside.replaceChildren();
  requestPaint();
});
$('.exit').onclick=()=>panel.close();
panel.addEventListener('click',e=>{
  if(e.target!==panel)return;
  const r=panel.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)panel.close();
});
