// Language is determined by the URL. Never redirect by browser language or saved preference.
(() => {
  const url=new URL(location.href);
  const explicit=url.searchParams.get('lang');
  if(explicit==='en'||explicit==='zh'){
    url.searchParams.delete('lang');
    history.replaceState(history.state,'',url.href);
  }
})();
