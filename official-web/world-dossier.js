export function createWorldDossier(section){
  const nav=section.querySelector('.dossier-nav'),links=[...nav.querySelectorAll('a')],chapters=[...section.querySelectorAll('.dossier-chapter')];
  let frame=0;
  function paint(){
    frame=0;if(document.documentElement.dataset.page!=='world'||document.documentElement.dataset.routing==='true')return;
    const line=nav.getBoundingClientRect().bottom+48;
    const current=chapters.filter(chapter=>chapter.getBoundingClientRect().top<=line).at(-1)?.id;
    links.forEach(link=>{
      if(link.getAttribute('href')==='#'+current)link.setAttribute('aria-current','location');
      else link.removeAttribute('aria-current');
    });
  }
  function queue(){if(!frame)frame=requestAnimationFrame(paint)}
  addEventListener('scroll',queue,{passive:true});addEventListener('resize',queue);
  new MutationObserver(queue).observe(document.documentElement,{attributes:true,attributeFilter:['data-page','data-routing']});
  queue();return {paint};
}
