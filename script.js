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
let ticking=false, parallaxEnabled=true;
function sync(){
 document.body.classList.toggle('header-scrolled',window.scrollY>32);
 if(parallaxEnabled&&!matchMedia('(prefers-reduced-motion: reduce)').matches)hero.style.setProperty('--hero-shift',Math.min(window.scrollY*.08,32)+'px');
 ticking=false;
}
window.addEventListener('scroll',()=>{if(!ticking){ticking=true;requestAnimationFrame(sync)}},{passive:true});sync();

/* Public API only. The static winter photograph and core content always render independently. */
const API="https://orumberi-onlyflora-bridge-a00b.twc1.net";
const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const imageId=v=>/^[1-9][0-9]{0,17}$/.test(String(v??''))?String(v):null;
const mediaURL=id=>imageId(id)?API+'/media/'+id:null;
function httpsURL(s){try{const u=new URL(String(s||''));return ['https:','http:'].includes(u.protocol)?u.href:null}catch{return null}}
function phoneNumber(s){const p=String(s||'').replace(/[^0-9+]/g,'');return /^\+?\d{5,20}$/.test(p)?p:null}
function emailAddress(s){const x=String(s||'').trim();return /^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(x)?x:null}
async function publicJSON(path,options={}){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6500);
 try{
  const response=await fetch(API+path,{...options,signal:controller.signal,credentials:'omit',cache:'no-store'});
  if(!response.ok){const error=new Error('HTTP '+response.status);error.httpStatus=response.status;throw error;}
  return await response.json();
 }finally{clearTimeout(timer)}
}
function emptyCard(el,text){const div=document.createElement('div');div.className='empty-card';div.textContent=text;el.replaceChildren(div)}
let contactEmail='hello@deksad.ru';
async function loadContent(){
 try{
  const {data}=await publicJSON('/api/content');
  if(!data||typeof data!=='object')return;
  qsa('[data-content]').forEach(el=>{
   const k=el.dataset.content,v=data[k];if(typeof v!=='string')return;
   if(k==='heroTitle'){
    if(!v.trim())return;
    const standard=el.querySelector('.hero-title-standard'),editorial=el.querySelector('.hero-title-editorial');
    if(standard)standard.textContent=v;
    if(editorial&&!/^(Создаём )?[Аа]тмосфер[уа], в которой хочется остаться[.!]?$/.test(v))editorial.textContent=v;
   }else el.textContent=v;
  });
  const email=emailAddress(data.contactEmail);
  if(email){contactEmail=email;qs('#contactEmail').textContent=email;qs('#contactEmail').href='mailto:'+email}
  else if(data.contactEmail==='')qs('#contactEmail').classList.add('hidden');
  const tel=phoneNumber(data.contactPhone);
  if(tel){const a=qs('#contactPhone');a.textContent=data.contactPhone;a.href='tel:'+tel;a.classList.remove('hidden')}
 }catch(e){/* Retain static content. */}
}
function preload(url){return new Promise((resolve,reject)=>{const img=new Image(),timer=setTimeout(()=>reject(new Error('image timeout')),6500);img.onload=()=>{clearTimeout(timer);resolve(img)};img.onerror=()=>{clearTimeout(timer);reject(new Error('image unavailable'))};img.src=url;})}
const isPortraitCover=matchMedia('(max-width: 600px), (max-width: 1200px) and (orientation: portrait)');
let currentDesign=null;
let photoGeneration=0;
function chosenPhotos(d){
 const legacy=imageId(d.hero_image_id);
 return {
  desktop:imageId(Object.hasOwn(d,'hero_desktop_image_id')?d.hero_desktop_image_id:legacy),
  mobile:imageId(d.hero_mobile_image_id)
 };
}
async function setCover(){
 if(!currentDesign||currentDesign.hero_layout==='split')return;
 const generation=++photoGeneration;
 const ids=chosenPhotos(currentDesign);
 const mobile=isPortraitCover.matches;
 const id=mobile?ids.mobile:ids.desktop;
 if(!id||(!mobile&&id==='1'))return; // Built-in portrait and the locally saved landscape original.
 const url=mediaURL(id);
 try{
  const loaded=await preload(url);
  if(generation!==photoGeneration)return;
  if(mobile){
   qs('.hero-art source').srcset=url;
   hero.style.setProperty('--mobile-hero-image','url("'+url+'")');
   hero.style.setProperty('--mobile-photo-width',loaded.naturalWidth+'px');
   hero.style.setProperty('--mobile-frame-height',Math.min(220,100*loaded.naturalHeight/loaded.naturalWidth)+'vw');
   hero.classList.remove('hero-original-winter');
   hero.classList.add('hero-mobile-custom');
  }else{
   const art=qs('.hero-art img');art.width=loaded.naturalWidth;art.height=loaded.naturalHeight;
   art.style.maxWidth='min(100%, '+loaded.naturalWidth+'px)';
   hero.style.setProperty('--desktop-photo-width',loaded.naturalWidth+'px');
   hero.style.setProperty('--desktop-stage-height',Math.min(100,100*loaded.naturalHeight/loaded.naturalWidth)+'vw');
   art.src=url;hero.classList.add('hero-desktop-custom');
  }
 }catch{/* Leave the correct built-in photograph if the chosen upload is unavailable. */}
}
isPortraitCover.addEventListener('change',setCover);
function applyServices(d){
 qsa('[data-service]').forEach(card=>{
  const prefix='service_'+card.dataset.service+'_';
  const title=d[prefix+'title'],description=d[prefix+'description'];
  if(typeof title==='string'&&title.trim())card.querySelector('h3').textContent=title;
  if(typeof description==='string')card.querySelector('p').textContent=description;
  const url=mediaURL(d[prefix+'image_id']);if(!url)return;
  const img=document.createElement('img');img.className='service-photo';img.alt='';img.loading='lazy';img.decoding='async';
  img.addEventListener('load',()=>card.classList.add('has-photo'),{once:true});
  img.addEventListener('error',()=>{img.remove();card.classList.remove('has-photo')},{once:true});
  card.prepend(img);img.src=url;
 });
}
async function loadDesign(){
 try{
  const d=await publicJSON('/api/design');if(!d||typeof d!=='object')return;
  currentDesign=d;applyServices(d);
  for(const [key,prop] of [['background','--bg'],['accent','--gold2'],['text','--ink']])if(/^#[0-9a-f]{6}$/i.test(d[key]||''))document.documentElement.style.setProperty(prop,d[key]);
  parallaxEnabled=d.parallax!==false;if(!parallaxEnabled)hero.style.setProperty('--hero-shift','0px');
  if(d.hero_layout==='split'){
    hero.classList.remove('hero-photo-layout','hero-has-photo','hero-original-winter');document.body.classList.remove('has-editorial-hero');return;
  }
  await setCover();
 }catch(e){/* No dependency on upstream design. */}
}
const photo=(id,title,cls='')=>mediaURL(id)?'<img '+(cls?'class="'+cls+'" ':'')+'src="'+mediaURL(id)+'" alt="'+esc(title||'')+'" loading="lazy">':'';
function hideBrokenImages(el){el.querySelectorAll('img').forEach(img=>img.addEventListener('error',()=>{img.hidden=true},{once:true}))}
async function loadProjects(){
 const el=qs('#projectsGrid');
 try{
  const xs=await publicJSON('/api/projects');
  if(!Array.isArray(xs))throw new Error('Invalid projects');
  if(!xs.length){emptyCard(el,'Первые проекты скоро появятся здесь.');return;}
  el.innerHTML=xs.map(x=>'<article class="project-card">'+photo(x.imageId,x.title)+'<div class="project-body"><div class="project-category">'+esc(x.category)+'</div><h3>'+esc(x.title)+'</h3><p>'+esc(x.description)+'</p></div></article>').join('');
  hideBrokenImages(el);
 }catch(e){emptyCard(el,'Портфолио временно недоступно.')}
}
function providerCard(x){
 const links=[],tel=phoneNumber(x.phone),site=httpsURL(x.website),social=httpsURL(x.social),email=emailAddress(x.email);
 if(tel)links.push('<a href="tel:'+tel+'">Позвонить</a>');
 if(email)links.push('<a href="mailto:'+esc(email)+'">Email</a>');
 if(site)links.push('<a href="'+esc(site)+'" target="_blank" rel="noopener noreferrer">Сайт</a>');
 if(social)links.push('<a href="'+esc(social)+'" target="_blank" rel="noopener noreferrer">Соцсеть</a>');
 else if(x.social)links.push('<span>'+esc(x.social)+'</span>');
 return '<article class="provider-card"><div class="provider-top">'+(photo(x.imageId,'','provider-avatar')||'<div class="provider-avatar"></div>')+'<div><div class="provider-meta">'+esc(x.category)+' · '+esc(x.city||'без города')+'</div><h3>'+esc(x.name)+'</h3></div></div><p>'+esc(x.description)+'</p><div class="provider-links">'+links.join('')+'</div></article>';
}
let searchVersion=0;
async function searchProviders(params=new URLSearchParams()){
 const version=++searchVersion,el=qs('#providersGrid');
 emptyCard(el,'Загрузка каталога…');
 try{
  const xs=await publicJSON('/api/providers?'+params.toString());if(version!==searchVersion)return;
  if(!Array.isArray(xs))throw new Error('Invalid providers');
  if(!xs.length){emptyCard(el,'Ничего не найдено. Попробуйте изменить параметры.');return;}
  el.innerHTML=xs.map(providerCard).join('');hideBrokenImages(el);
 }catch(e){if(version===searchVersion)emptyCard(el,'Каталог временно недоступен. Попробуйте позже.')}
}
qs('#providerSearch').addEventListener('submit',e=>{e.preventDefault();searchProviders(new URLSearchParams(new FormData(e.target)))});

const dialog=qs('#offerDialog'),offerForm=qs('#offerForm'),offerMsg=qs('#offerMsg'),offerMail=qs('#offerMail');
qs('#offerBtn').addEventListener('click',()=>dialog.showModal());
qs('#offerClose').addEventListener('click',()=>dialog.close());
function validOffer(d){return String(d.name||'').trim()&&[d.phone,d.email,d.social].some(x=>String(x||'').trim())}
offerMail.addEventListener('click',()=>{
 const d=Object.fromEntries(new FormData(offerForm));if(!validOffer(d)){offerMsg.textContent='Укажите имя и хотя бы один контакт.';return;}
 const body=[['Имя / название',d.name],['Город',d.city],['Направление',d.category],['Телефон',d.phone],['Email',d.email],['Соцсеть',d.social],['Сайт',d.website],['О себе',d.description]].map(([k,v])=>k+': '+(v||'—')).join('\n');
 location.href='mailto:'+contactEmail+'?subject='+encodeURIComponent('Заявка на размещение в DekSad')+'&body='+encodeURIComponent(body);
});
offerForm.addEventListener('submit',async e=>{
 e.preventDefault();const d=Object.fromEntries(new FormData(offerForm)),btn=offerForm.querySelector('button[type="submit"]');
 if(!validOffer(d)){offerMsg.textContent='Укажите имя и хотя бы один контакт.';return;}
 btn.disabled=true;offerMail.classList.add('hidden');offerMsg.textContent='Отправляем…';
 try{
  const response=await publicJSON('/api/providers/submit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)});
  if(!response?.ok||!imageId(response.id))throw new Error('Unconfirmed');
  offerMsg.textContent='Заявка получена. Номер '+response.id+'. Спасибо!';offerForm.reset();
 }catch(e){
  offerMsg.textContent=e.httpStatus===400?'Проверьте имя и контакты.':'Не удалось подтвердить отправку. Заявка могла поступить; если нужно, свяжитесь с нами по почте.';
  offerMail.classList.remove('hidden');
 }finally{btn.disabled=false}
});
loadContent();loadDesign();loadProjects();searchProviders();
