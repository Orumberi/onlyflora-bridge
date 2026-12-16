'use strict';
const qs=s=>document.querySelector(s), qsa=s=>[...document.querySelectorAll(s)];
qs('#year').textContent=new Date().getFullYear();
const menu=qs('#nav'),menuBtn=qs('#menuBtn');
function closeMenu(){menu.classList.remove('open');menuBtn.setAttribute('aria-expanded','false');menuBtn.setAttribute('aria-label','Открыть меню')}
menuBtn.addEventListener('click',()=>{const open=menu.classList.toggle('open');menuBtn.setAttribute('aria-expanded',String(open));menuBtn.setAttribute('aria-label',open?'Закрыть меню':'Открыть меню')});
qsa('#nav a').forEach(a=>a.addEventListener('click',closeMenu));
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeMenu()});
if('IntersectionObserver' in window&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
 const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('visible');io.unobserve(e.target)}}),{threshold:.12});
 qsa('.reveal').forEach(el=>io.observe(el));document.documentElement.classList.add('animations');
}
const hero=qs('.hero');
let ticking=false;
function sync(){
 document.body.classList.toggle('header-scrolled',window.scrollY>32);
 if(!matchMedia('(prefers-reduced-motion: reduce)').matches)hero.style.setProperty('--hero-shift',Math.min(window.scrollY*.22,160)+'px');
 ticking=false;
}
window.addEventListener('scroll',()=>{if(!ticking){ticking=true;requestAnimationFrame(sync)}},{passive:true});sync();
qs('#providerSearch').addEventListener('submit',e=>{e.preventDefault();qs('#providersGrid').textContent='';const card=document.createElement('div');card.className='empty-card';card.textContent='Опубликованных специалистов пока нет.';qs('#providersGrid').append(card)});
const dialog=qs('#offerDialog');
qs('#offerBtn').addEventListener('click',()=>dialog.showModal());
qs('#offerClose').addEventListener('click',()=>dialog.close());
qs('#offerForm').addEventListener('submit',e=>{
 e.preventDefault();const d=Object.fromEntries(new FormData(e.target)),msg=qs('#offerMsg');
 if(![d.phone,d.email,d.social].some(x=>String(x||'').trim())){msg.textContent='Укажите хотя бы один контакт.';return;}
 const body=[['Имя / название',d.name],['Город',d.city],['Направление',d.category],['Телефон',d.phone],['Email',d.email],['Соцсеть',d.social],['Сайт',d.website],['О себе',d.description]].map(([k,v])=>k+': '+(v||'—')).join('\n');
 const url='mailto:hello@deksad.ru?subject='+encodeURIComponent('Заявка на размещение в DekSad')+'&body='+encodeURIComponent(body);
 msg.textContent='Если почтовое приложение открылось, проверьте письмо и отправьте его. Автоматическая отправка не выполняется.';
 location.href=url;
});
