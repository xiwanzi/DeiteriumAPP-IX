'use strict';
// Test-only transport for media regressions. Never built into the site.
// Real account/booking semantics are exercised separately by TestReservationBrowser.
module.exports=async function visualSession(page,initial='empty'){
  const user={userId:'qa',gameId:'Star_IX',displayName:'Star_IX'};
  const player={ref:'qa',gameId:user.gameId,seat:1,self:true,avatar:1};
  const data={phase:'open',rulesVersion:'qa',rules:{milestones:[1,10,20,50,100,150,200].map(at=>({at}))},
    userId:user.userId,gameId:user.gameId,members:[],count:0};
  const book=()=>{data.bookedAt=new Date().toISOString();data.count=1};
  const team=()=>{book();data.leader=true;data.squadId='t';data.shareToken='a'.repeat(43);data.members=[player]};
  if(initial==='team')team();
  if(initial==='photo'){
    book();data.squadId='t';data.count=3;
    data.members=['QA1','QA2','QA3'].map((gameId,i)=>({gameId,avatar:i+1,seat:i+1}));
  }
  await page.route('**/api/v1/**',async r=>{
    const req=r.request(),op=new URL(req.url()).pathname;
    const respond=d=>r.fulfill({json:{data:d}});
    if(op==='/api/v1/web/session')return respond({user,expiresAt:new Date(Date.now()+3600000).toISOString(),csrfToken:'isolated'});
    if(!op.startsWith('/api/v1/reservation/'))return r.continue();
    switch(op.split('/').pop()){
      case 'live':return r.fulfill({status:204});
      case 'me':case 'public':return respond(data);
      case 'book':book();break;
      case 'create':team();break;
      case 'cancel':data.leader=false;delete data.shareToken;data.members=[];data.bookedAt=null;data.count=0;data.squadId='';break;
      case 'avatar':player.avatar=req.postDataJSON().avatar;break;
      case 'leave':data.members.pop();data.squadId='';break;
      default:return r.fulfill({status:404,json:{error:{message:'Unexpected test action'}}});
    }
    return respond({});
  });
  return data;
};
