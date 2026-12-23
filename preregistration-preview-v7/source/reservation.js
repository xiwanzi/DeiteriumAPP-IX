// The official site's HttpOnly session is the only account authority.
const ixDate=stamp=>new Date(stamp).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
const reservationUI=(()=>{
  const base='/api/v1/reservation/',memory='ix.openbeta.invite',clock=()=>Date.now();
  const escape=value=>String(value??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
  const auth=()=>window.DeuteriumAuth;
  const phaseCopy={paused:'预约暂时暂停，已确认的预约和小队会保留。',draft:'预约尚未开放，请稍后再来。',frozen:'本次公测预约已截止。'};
  let link='',linkEnd=0,publicVersion=0,accountVersion=0,pending=false,publicBusy=false,privateBusy=false;
  let preview=null,sessionUser='',polls=0,dialogSerial=0,events=null;
  const fresh=()=>link&&clock()<linkEnd;
  function remember(value,until){
    if(link!==value)preview=null;
    link=value;linkEnd=until||openingDate;
    try{
      if(link)sessionStorage.setItem(memory,JSON.stringify({value,until:linkEnd}));
      else sessionStorage.removeItem(memory);
    }catch{}
  }
  function capture(){
    const given=location.hash.match(/^#invite=([a-zA-Z0-9_-]{43})$/);
    if(location.hash.startsWith('#invite=')){
      remember(given?.[1]||'');
      history.replaceState(null,'',location.pathname+location.search+'#squad');
      return true;
    }
    return false;
  }
  const incoming=capture();
  if(!incoming){
    try{
      const old=JSON.parse(sessionStorage.getItem(memory));
      if(old?.until>clock()&&/^[a-zA-Z0-9_-]{43}$/.test(old.value))remember(old.value,old.until);
    }catch{}
  }
  function message(title,text,buttons=[]){
    dialogSerial++;
    openPanel(heading('DEUTERIUM IX　/　OPEN BETA',title)+'<p>'+escape(text)+'</p><div class="ixActions"></div>','ixCampaign');
    for(const [id,word,fn,primary] of buttons)button($('.ixActions',inside),id,word,fn,primary);
  }
  function button(root,id,word,fn,primary=false){
    const b=document.createElement('button');b.type='button';b.className=primary?'jump':'ixButton';
    if(id)b.id=id;
    b.textContent=word;
    b.onclick=()=>{if(!pending)fn()};
    root.append(b);
    return b;
  }
  function failure(err){
    const note=err?.message||'连接失败，请稍后重试。';
    message('暂时无法完成',note,[['ixRetry','重新同步',async()=>{
      try{
        await auth()?.refresh();
        await loadPublic();
        if(sessionUser)await me();
        panel.close();
      }catch{toast('暂时无法连接，请稍后重试。')}
    },true],['ixAccount','查看登录账号',()=>auth()?.openLogin()]]);
  }
  function paintPublic(data){
    if(!Number.isInteger(data?.count)||data.count<0||!data.rules?.milestones)throw Error('预约数据暂不可用。');
    const before=state.campaign;
    state.campaign={count:data.count,phase:data.phase,cutoff:data.cutoff,rules:data.rules,rulesVersion:data.rulesVersion};
    if(before?.count!==data.count||before?.phase!==data.phase||before?.rulesVersion!==data.rulesVersion)refresh();
    $('.previewLabel').textContent={open:'预约进行中',paused:'暂停预约',draft:'即将开放',frozen:'已截止'}[data.phase];
  }
  async function loadPublic(){
    if(publicBusy)return;
    publicBusy=true;
    const version=publicVersion;
    try{
      const response=await fetch(base+'public',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(8500)});
      if(!response.ok)throw Error();
      const body=await response.json();
      if(version===publicVersion)paintPublic(body.data);
    }catch{
      if(version===publicVersion){
        $('.previewLabel').textContent='等待同步';
        if(!state.campaign)$('.nextPrize').textContent='暂未取得预约进度';
      }
    }finally{publicBusy=false}
  }
  function resetMember(user){
    sessionUser=user?.userId||'';state.account=user||null;preview=null;
    accountVersion++;state.me=null;state.player='';state.members=emptySquad();
    if(panel.open&&['pass','ixCampaign','editMember','photoDialog'].includes(panel.className)&&(!user||!pending))panel.close();
    refresh();
  }
  async function me(){
    const serial=++accountVersion,uid=sessionUser;
    if(!uid)return;
    const r=await fetch(base+'me',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(9000)});
    if(serial!==accountVersion||uid!==sessionUser)return;
    if(r.status===401){resetMember(null);await auth()?.refresh();return}
    if(!r.ok)throw Error('无法读取预约记录，请重新登录或稍后再试。');
    const {data}=await r.json();
    if(serial!==accountVersion||uid!==sessionUser)return;
    if(data.userId!==uid){await auth().refresh();throw Error('账号已变更，请重新确认。')}
    const old=JSON.stringify(state.me),newData=JSON.stringify(data);
    state.me=data;state.player=data.bookedAt?data.gameId:'';
    state.members=emptySquad();
    for(const p of data.members)state.members[p.seat-1]={name:p.gameId,avatar:p.avatar,self:p.self};
    publicVersion++;paintPublic(data);
    if(newData!==old){
      refresh();
      if(!pending&&panel.open&&panel.classList.contains('pass')&&!state.player)panel.close();
    }
    if(fresh()&&data.phase==='open'){
      if(data.squadId){
        const ours=data.shareToken===link;
        remember('');drawSquad();
        if(!ours)toast('你已加入小队');
      }else if(!preview||preview.refreshAfter<clock())await readInvite(serial);
    }
    return data;
  }
  async function identify(){
    if(!auth())throw Error('请通过官网打开预约页。');
    stopTravel();
    const result=await auth().requireLogin();
    if(!result)return null;
    if(result.user.userId!==sessionUser)resetMember(result.user);
    return me();
  }
  function ensureOpen(){
    if(state.campaign?.phase==='open')return true;
    message('公测预约',phaseCopy[state.campaign?.phase]||'暂时无法获取活动状态。');
    return false;
  }
  async function post(op,payload={},onSuccess){
    if(pending||!ensureOpen())return;
    pending=true;
    const uid=sessionUser,serial=dialogSerial;
    panel.setAttribute('aria-busy','true');
    try{
      const data=await auth().request(base+op,{method:'POST',body:{requestId:crypto.randomUUID(),...payload}});
      if(uid!==sessionUser)throw Error('登录账号已变化。');
      await me();
      if(uid===sessionUser&&panel.open&&serial===dialogSerial){
        onSuccess(data);
      }
    }catch(e){
      // Unknown outcomes are read back. Never synthesize a successful booking.
      await me().catch(()=>{});
      if(serial===dialogSerial&&panel.open)failure(e);
    }finally{pending=false;panel.removeAttribute('aria-busy')}
  }
  // Only an explicit booking click starts this flow. Logging in via the
  // account menu or reading a shared link never submits a registration.
  async function register(forTeam=false){
    if(pending)return;
    pending=true;
    stopTravel();
    const buttons=all('[data-register],#teamAction');
    const busy=on=>buttons.forEach(b=>{
      b.disabled=on;
      if(on)b.setAttribute('aria-busy','true');
      else b.removeAttribute('aria-busy');
    });
    busy(true);
    try{
      const client=auth();
      if(!client)throw Error('请通过官网打开预约页。');
      await client.ready;
      const signed=client.getSession()||await client.requireLogin();
      if(!signed)return;
      const uid=signed.user.userId;
      if(uid!==sessionUser)resetMember(signed.user);
      let created=false;
      if(forTeam||state.me?.bookedAt||state.campaign?.phase!=='open'){
        const data=await me();
        if(!data||uid!==sessionUser)throw Error('登录状态已变更，请重新登录。');
      }
      if(forTeam){
        if(state.me.squadId)return team();
        if(fresh())return team();
        if(!ensureOpen())return;
        try{
          await client.request(base+'create',{method:'POST',body:{requestId:crypto.randomUUID(),book:true}});
        }catch(err){
          const saved=await me().catch(()=>null);
          if(uid!==sessionUser||!saved?.squadId)throw err;
        }
        if(uid===sessionUser&&!state.me?.squadId)await me();
        if(uid!==sessionUser||!state.me?.squadId)throw Error('暂未取得小队信息，请稍后重试。');
        cue('reward');toast('小队已创建');
        return;
      }
      if(!state.me?.bookedAt){
        if(!ensureOpen())return;
        try{
          await client.request(base+'book',{method:'POST',body:{requestId:crypto.randomUUID()}});
        }catch(err){
          // If the response was lost, only a persisted booking counts.
          const saved=await me().catch(()=>null);
          if(uid!==sessionUser||!saved?.bookedAt)throw err;
        }
        if(uid!==sessionUser)throw Error('登录账号已变化，请重新查看预约。');
        if(!state.me?.bookedAt)await me();
        if(uid!==sessionUser||!state.me?.bookedAt)throw Error('暂未取得预约回执，请稍后查看预约记录。');
        created=true;
        cue('reward');
      }
      ticket(created);
    }catch(err){failure(err)}
    finally{busy(false);pending=false}
  }
  function team(){
    if(panel.open)panel.close();
    if(location.hash!=='#squad')history.pushState(null,'','#squad');
    openAt('#squad',false);
  }
  function confirmExit(action){
    if(!ensureOpen())return;
    const current=state.me;
    if(!current||!current.bookedAt)return;
    const text=action==='cancel'?'取消后将不再享有本次预约资格。'+(current.leader?'小队也会解散，其他队员保留各自的预约。':current.squadId?'同时退出当前小队。':''):
      action==='disband'?'分享链接将失效。所有队员的预约都会保留。':'个人预约会保留。若还有空位，可通过原链接重新加入。';
    message(action==='cancel'?'取消预约？':action==='disband'?'解散小队？':'退出小队？',text,[
      ['ixKeep',action==='cancel'?'保留预约':'留在小队',()=>action==='cancel'?ticket():panel.close(),true],
      ['ixExit','确认'+({cancel:'取消预约',leave:'退出',disband:'解散'}[action]),()=>post(action,{squadId:current.squadId||''},()=>{
        panel.close();toast(action==='cancel'?'已取消预约':action==='leave'?'已退出小队':'小队已解散');
      })]
    ]);
  }
  function inviteURL(token){
    const url=new URL(location.pathname,location.origin);
    url.hash='invite='+token;
    return url.href;
  }
  // Start the clipboard write inside the actual click. No preflight, share
  // dialog, or new link on each copy. A denied write gets a selectable URL.
  async function share(){
    const token=state.me?.shareToken;
    if(!state.me?.leader||!token||!ensureOpen())return;
    const url=inviteURL(token),input=$('#ixShareURL');
    try{
      await navigator.clipboard.writeText(url);
      if(state.me?.shareToken!==token)return;
      input.hidden=true;input.value='';
      toast('小队链接已复制');
    }catch{
      if(state.me?.shareToken!==token)return;
      input.value=url;input.hidden=false;input.focus({preventScroll:true});input.select();
      input.onclick=()=>input.select();
      toast('请手动复制下方链接');
    }
  }
  function member(index,fromStand=0){
    if(!state.me?.squadId){team();return}
    if(!state.members[index]?.self)return;
    if(!ensureOpen())return;
    let selected=fromStand||state.members[index].avatar;
    const teamId=state.me.squadId;
    const names=memberCodes.map(code=>outfits.find(o=>o[0]===code)[1]);
    dialogSerial++;
    openPanel(heading('SQUAD　/　'+pad(index+1),'我的小队形象')+
      '<div class="pickerName"><strong id="ixAvatarLabel"></strong></div><div class="avatarSelect">'+
      names.map((name,i)=>'<button type="button" aria-label="'+escape(name)+'">'+portrait(i+1)+'</button>').join('')+'</div><button id="ixSaveLook" class="jump">保存形象</button>','editMember');
    const choose=n=>{selected=n;$('#ixAvatarLabel').textContent=names[n-1];all('.avatarSelect button').forEach((b,i)=>b.setAttribute('aria-pressed',i+1===n))};
    all('.avatarSelect button').forEach((b,i)=>b.onclick=()=>choose(i+1));
    choose(selected);
    $('#ixSaveLook').onclick=()=>post('avatar',{squadId:teamId,avatar:selected},()=>{panel.close();toast('小队形象已更新')});
  }
  function dismissInvite(){
    remember('');drawSquad();
  }
  async function readInvite(serial){
    const token=link;
    try{
      const info=await auth().request(base+'preview',{method:'POST',body:{token}});
      if(token!==link||serial!==accountVersion)return;
      remember(token,Date.parse(info.expires));
      preview={...info,refreshAfter:clock()+14000};
    }catch(e){
      if(token!==link||serial!==accountVersion)return;
      if(e.code==='INVITE_INVALID'){
        dismissInvite();toast('邀请链接已失效');return;
      }
      preview={error:true,refreshAfter:clock()+5000};
    }
    drawSquad();
  }
  async function accept(){
    if(pending||!fresh())return;
    stopTravel();
    const token=link,uid=sessionUser;
    pending=true;
    $('#teamAction').setAttribute('aria-busy','true');
    try{
      if(!uid||!preview||preview.error||preview.size>=4){
        preview=null;
        if(await identify())team();
        return;
      }
      if(!ensureOpen())return;
      await auth().request(base+'accept',{method:'POST',body:{requestId:crypto.randomUUID(),token,book:!state.player}});
      if(uid!==sessionUser||token!==link)return;
      remember('');
      await me();
      if(state.me?.squadId){team();cue('reward');toast('已加入小队')}
    }catch(e){
      preview=null;
      await me().catch(()=>{});
      if(!state.me?.squadId)toast(e.message||'暂时无法加入，请稍后重试');
    }finally{
      pending=false;$('#teamAction').removeAttribute('aria-busy');drawSquad();
    }
  }
  function promptInvite(){
    if(!fresh()){remember('');toast('邀请链接已失效');return}
    if(panel.open)panel.close();
    openAt('#squad',false);drawSquad();
    if(sessionUser&&!pending)me().catch(()=>{});
  }
  function changed(session){
    const u=session?.user;
    if((u?.userId||'')===sessionUser)return;
    resetMember(u);
    if(!pending&&u)me().catch(()=>{});
  }
  function watch(){
    events?.close();events=null;
    if(document.hidden||!window.EventSource||location.protocol==='file:'||state.campaign?.phase==='frozen')return;
    const stream=events=new EventSource(base+'live');
    stream.onmessage=e=>{
      if(stream!==events)return;
      const data=JSON.parse(e.data);
      if(state.campaign&&!pending){
        publicVersion++;
        paintPublic({...state.campaign,...data});
      }else if(!state.campaign)loadPublic();
      if(data.phase==='frozen'){stream.close();events=null}
    };
    stream.onerror=()=>{stream.close();if(stream===events)events=null};
  }
  async function poll(){
    if(document.hidden||pending||privateBusy)return;
    polls++;
    if(!sessionUser||(!state.me?.squadId&&!fresh()&&polls%4!==0)){
      if(!state.campaign||events?.readyState!==1||polls%6===0)loadPublic();
      return;
    }
    privateBusy=true;
    try{await me()}catch{loadPublic()}finally{privateBusy=false}
  }
  document.addEventListener('DOMContentLoaded',async()=>{
    window.addEventListener('deuterium:authchange',e=>changed(e.detail));
    await auth()?.ready;
    changed(auth()?.getSession());
    if(incoming||fresh())promptInvite();
    poll();watch();setInterval(poll,5000+Math.floor(Math.random()*700));
    document.addEventListener('visibilitychange',()=>{watch();if(!document.hidden)poll()});
    window.addEventListener('pagehide',()=>{events?.close();events=null});
    window.addEventListener('pageshow',e=>{if(e.persisted){watch();poll()}});
    addEventListener('hashchange',()=>{if(capture())promptInvite()});
  });
  panel.addEventListener('close',()=>{dialogSerial++});
  return {team,member,register,share,accept,dismissInvite,confirmExit,
    incoming:()=>fresh()&&!state.me?.squadId?{signedIn:!!sessionUser,preview}:null};
})();
