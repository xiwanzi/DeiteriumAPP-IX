(() => {
  const links=document.querySelector('#siteFooter .footer-links');
  if(!links)return;
  const english=document.documentElement.lang==='en';
  if(!links.querySelector('[data-afdian-link]')){
    const link=document.createElement('a');
    link.dataset.afdianLink='';link.textContent=english?'Afdian':'爱发电主页';
    link.href='https://afdian.com/a/xiwanzi';link.target='_blank';link.rel='noopener noreferrer';
    links.append(link);
  }
  let languages=document.querySelector('#siteFooter .footer-languages');
  if(!languages){
    languages=document.createElement('nav');languages.className='footer-links footer-languages';
    languages.innerHTML='<a data-locale-switch="en" href="/en/" lang="en" hreflang="en">English</a><span aria-hidden="true">/</span><a data-locale-switch="zh" href="/" lang="zh-CN" hreflang="zh-CN">中文</a>';
    links.after(languages);
  }
  languages.setAttribute('aria-label',english?'Language':'语言');
  languages.querySelectorAll('[data-locale-switch]').forEach(link=>{
    link.removeAttribute('aria-current');
    if(link.dataset.localeSwitch===(english?'en':'zh'))link.setAttribute('aria-current','true');
  });
})();
