(() => {
  const config=window.SITE_CONFIG||{};
  const toast=document.querySelector('#toast');
  let timer;
  const params=new URLSearchParams(location.search);
  const serviceOrigins=new Set(['https://www.deuteriumix.com','https://deuteriumix.com','https://help.deuteriumix.com','https://chat.deuteriumix.com','https://app.deuteriumix.com','https://47.103.99.34']);
  function safeReturn(value){
    if(!value)return null;
    try{
      const url=new URL(value,location.origin);
      const local=['127.0.0.1','localhost'].includes(location.hostname)&&['127.0.0.1','localhost'].includes(url.hostname)&&url.protocol==='http:';
      if(url.username||url.password||(!serviceOrigins.has(url.origin)&&url.origin!==location.origin&&!local))return null;
      return url;
    }catch{return null;}
  }
  const returnURL=safeReturn(params.get('returnTo'))||safeReturn(document.referrer);
  const back=document.querySelector('.article-back');
  if(back){
    if(returnURL)back.href=returnURL.href;
    const label=returnURL?.hostname==='help.deuteriumix.com'?'Return to Support':returnURL?.hostname==='chat.deuteriumix.com'?'Return to the Community':returnURL?'Return to the previous page':'Go back';
    back.setAttribute('aria-label',label);back.title=label;
    back.addEventListener('click',event=>{
      if(params.get('fromLogin')==='1'&&history.length===1){
        event.preventDefault();
        // Login links open a new tab. Closing it preserves the original form and route.
        window.close();
        setTimeout(()=>location.assign(returnURL?.href||'/en/'),150);
      }else if(!returnURL&&history.length>1){event.preventDefault();history.back();}
    });
  }
  document.querySelectorAll('#siteFooter [data-link]').forEach(link=>{
    const url=config[link.dataset.link];
    if(url){link.href=url;return}
    link.href='#';link.removeAttribute('target');
    link.setAttribute('aria-disabled','true');link.classList.add('is-pending');
    link.addEventListener('click',event=>{
      event.preventDefault();
      toast.textContent=link.dataset.pendingMessage||'This link will be available when the server opens.';
      toast.classList.add('show');clearTimeout(timer);
      timer=setTimeout(()=>toast.classList.remove('show'),3500);
    });
  });
})();
