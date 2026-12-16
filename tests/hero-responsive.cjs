const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const mobile='assets/hero-winter-mobile.webp';
const desktop='assets/hero-winter-desktop.webp';
const endpoint='https://orumberi-onlyflora-bridge-a00b.twc1.net';
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8','.svg':'image/svg+xml','.webp':'image/webp'};
const server=http.createServer(async(req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname;
 const rel=pathname==='/'?'index.html':pathname.slice(1);
 try{res.setHeader('content-type',types[path.extname(rel)]||'application/octet-stream');res.end(await fs.readFile(path.join(root,rel)));}
 catch{res.statusCode=404;res.end();}
});
async function open(browser,url,width,height,design,source=desktop){
 const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'});
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 const handle=async route=>{
  const p=new URL(route.request().url()).pathname;
  if(p.startsWith('/media/'))return route.fulfill({path:path.join(root,p==='/media/3'?mobile:source),contentType:types[path.extname(p==='/media/3'?mobile:source)]});
  const data=p==='/api/design'?design:p==='/api/content'?{data:{heroTitle:'Создаём атмосферу, в которой хочется остаться'}}:[];
  return route.fulfill({json:data,headers:{'access-control-allow-origin':'*'}});
 };
 await page.route(endpoint+'/**',handle);
 await page.route(url+'/api/**',handle);
 await page.route(url+'/media/**',handle);
 await page.goto(url);
 if(design.hero_layout==='split')await page.locator('.hero:not(.hero-has-photo)').waitFor();
 return {page,errors};
}
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch();
 const design={hero_layout:'photo',hero_image_id:'1',parallax:true};
 try{
  await fs.mkdir(path.join(root,'test-screenshots'),{recursive:true});
  for(const [w,h] of [[320,568],[390,844],[600,900],[768,1024],[980,1800],[1024,768],[1440,900],[1920,1080],[2560,1440]]){
   const {page,errors}=await open(browser,url,w,h,design);
   const portrait=w<=600||(w<=1200&&h>w);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true,'horizontal overflow '+w);
   if(portrait){
    assert(await page.locator('.hero-title-editorial').isVisible(),'mobile title '+w);
    assert(await page.locator('#menuBtn').isVisible(),'mobile menu '+w);
    assert(!(await page.locator('.hero-art').isVisible()));
    assert((await page.evaluate(()=>getComputedStyle(document.querySelector('.hero'),'::before').backgroundImage)).includes(mobile));
    const links=page.locator('.hero-editorial-actions a');
    for(const link of await links.all()){const box=await link.boundingBox();assert(box.x>=0&&box.x+box.width<=w+1);}
    if(w<=430||w===980){const box=await page.locator('.hero-editorial-actions').boundingBox();assert(box.y+box.height<=h+3,'buttons outside screen '+w);}
   }else{
    assert(await page.locator('.hero-title-standard').isVisible());
    const photo=page.locator('.hero-art img');await photo.evaluate(async img=>img.decode());
    const d=await photo.evaluate(img=>{const r=img.getBoundingClientRect();return {w:r.width,h:r.height,nw:img.naturalWidth,nh:img.naturalHeight,src:img.currentSrc,fit:getComputedStyle(img).objectFit}});
    assert(d.src.includes(desktop));assert.equal(d.nw,1671);assert.equal(d.nh,941);assert(d.w<=d.nw+1&&d.h<=d.nh+1,'photo enlarged '+JSON.stringify(d));assert.equal(d.fit,'scale-down');
    if(w<=1671)assert(d.w>=w*.97,'banner narrower than screen '+w);
    assert(await page.locator('.hero-actions a').first().isVisible());
   }
   if([390,768,980,1440,1920,2560].includes(w))await page.screenshot({path:path.join(root,'test-screenshots',w+'.png')});
   assert.deepEqual(errors,[]);await page.close();console.log(w+'×'+h+': PASS');
  }
  const both={...design,hero_desktop_image_id:'2',hero_mobile_image_id:'3'};
  const {page:independent,errors}=await open(browser,url,1440,900,both);
  await independent.locator('.hero-desktop-custom').waitFor();
  assert((await independent.locator('.hero-art img').getAttribute('src')).endsWith('/media/2'));
  assert(await independent.locator('.hero-title-standard').isVisible());
  await independent.setViewportSize({width:980,height:1800});
  await independent.locator('.hero-mobile-custom').waitFor();
  assert((await independent.evaluate(()=>getComputedStyle(document.querySelector('.hero'),'::before').backgroundImage)).includes('/media/3'));
  assert(await independent.locator('.hero-title-editorial').isVisible());
  await independent.setViewportSize({width:1440,height:900});
  assert((await independent.locator('.hero-art img').getAttribute('src')).endsWith('/media/2'));
  assert.deepEqual(errors,[]);await independent.close();
  const {page:small}=await open(browser,url,1440,900,{...design,hero_desktop_image_id:'2'},'assets/deksad-logo.svg');
  await small.locator('.hero-desktop-custom').waitFor();const img=small.locator('.hero-art img');await img.evaluate(async el=>el.decode());
  const d=await img.evaluate(el=>({w:el.getBoundingClientRect().width,h:el.getBoundingClientRect().height,nw:el.naturalWidth,nh:el.naturalHeight,fit:getComputedStyle(el).objectFit}));assert(d.w<=d.nw+1&&d.h<=d.nh+1,'small photo enlarged '+JSON.stringify(d));await small.close();
  const {page}=await open(browser,url,1440,900,{hero_layout:'split'});
  assert(!(await page.locator('.hero-art').isVisible()));assert(await page.locator('.hero-logo-wrap').isVisible());await page.close();
  console.log('Independent covers, portrait desktop mode, small image, split fallback: PASS');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>server.close());
