function ticket(created=false){
  const calendar=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Deuterium IX//Open Beta//ZH','CALSCALE:GREGORIAN',
    'BEGIN:VEVENT','UID:openbeta-20261231@deuteriumix.com','DTSTAMP:20261201T000000Z',
    'DTSTART:20261231T040000Z','DTEND:20261231T050000Z','SUMMARY:Deuterium IX 公测开服',
    'URL:https://www.deuteriumix.com/','BEGIN:VALARM','TRIGGER:-PT15M','ACTION:DISPLAY',
    'DESCRIPTION:距离 Deuterium IX 公测还有 15 分钟','END:VALARM','END:VEVENT','END:VCALENDAR',''].join('\r\n');
  openPanel('<div class="passDisplay"></div><div class="passOptions">'+
    heading('DEUTERIUM IX　/　预约记录',created?'预约成功':'已预约公测')+
    '<b id="player"></b><p id="ticketDate"></p>'+
    '<div class="passLegend"><b>选择纪念票</b><span id="passStyle" aria-live="polite"></span></div>'+
    '<div class="passPicker" role="group" aria-label="纪念票主题"></div>'+
    '<a class="jump" id="keepPass" aria-disabled="true">保存纪念票 '+icon('save')+'</a>'+
    '<a class="jump calendar" download="Deuterium-IX.ics" href="data:text/calendar;charset=utf-8,'+encodeURIComponent(calendar)+'">保存开服日历 '+icon('save')+'</a>'+
    '<div class="subActions"><button id="mySquad">我的小队</button><button id="cancel">取消预约</button></div></div>','pass');
  $('#player').textContent=state.player;
  passGallery();
  $('#ticketDate').textContent='预约时间　'+ixDate(state.me.bookedAt)+'（北京时间）';
  $('#mySquad').onclick=()=>reservationUI.team();
  $('#cancel').hidden=state.campaign.phase!=='open';
  $('#cancel').onclick=()=>reservationUI.confirmExit('cancel');
}
function register(){reservationUI.register()}
function member(index,fromStand=0){reservationUI.member(index,fromStand)}

$('#directory').onclick=()=>{
  const contents=[...nav.map(a=>[a.hash,a.textContent]),['#launch','重返星空']];
  contents.splice(2,0,['#rewards','预约奖励']);
  contents.splice(8,0,['#city','城市生活']);
  const keyframes=['reconstruction','bay','edition-17','edition-128','pass-home','warden','arena-team','cast-16','hero-1-water-town','provided-store-v2','ark','launch-pad'];
  const idx=Math.max(0,contents.findLastIndex(([hash])=>anchor($(hash))<=scrollY+innerHeight*.37));
  openPanel('<div class="menuPlate"><img id="menuPreview" src="'+img(keyframes[idx])+'" alt=""><div class="menuMovie"><div class="eyebrow">DEUTERIUM IX　//　OPEN BETA</div><button class="tourCommand" id="tourStart">'+playRing+'<span>一镜到底<small>从头播放完整旅程</small></span></button></div></div>'+
    '<div class="menuContent"><h2 id="panelTitle" class="eyebrow">章节目录　/　INDEX</h2><nav aria-label="章节目录">'+
    contents.map(([hash,label],i)=>'<a href="'+hash+'"'+(idx===i?' aria-current="location"':'')+'><small>'+pad(i+1)+'</small>'+label+icon('arr','downRight')+'</a>').join('')+
    '</nav><div class="subActions"><button class="simple" id="motion"></button><button class="simple" id="ixAccountMenu">官网账号</button><a href="https://www.deuteriumix.com/" rel="noopener" target="_blank">游戏官网 ↗</a></div></div>','menu');
  $('#ixAccountMenu').onclick=()=>{panel.close();window.DeuteriumAuth?.openLogin()};
  all('nav a',inside).forEach((a,i)=>{
    const choose=()=>{
      $('#menuPreview').src=img(keyframes[i]);
      $('#menuPreview').classList.toggle('contained',i===9);
    };
    a.onmouseenter=choose;
    a.onfocus=choose;
  });
  if(idx===9)$('#menuPreview').classList.add('contained');
  $('#tourStart').onclick=()=>{panel.close();startTour(true)};
  const motion=$('#motion');
  const label=()=>{
    motion.innerHTML='<span>精简动效</span><i></i><span>'+(reduce.matches?'开启':'关闭')+'</span>';
    motion.setAttribute('aria-label',reduce.matches?'启用完整动效':'精简动效');
    motion.setAttribute('aria-pressed',String(reduce.matches));
  };
  motion.onclick=()=>{setMotion(!reduce.matches);label()};
  label();
};
