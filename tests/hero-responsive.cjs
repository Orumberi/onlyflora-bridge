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
 await page.route(endpoint+'/**',async route=>{
  const p=new URL(route.request().url()).pathname;
  if(p.startsWith('/media/'))return route.fulfill({path:path.join(root,source),contentType:types[path.extname(source)]});
  const data=p==='/api/design'?design:p==='/api/content'?{data:{heroTitle:'Создаём атмосферу, в которой хочется остаться'}}:[];
  return route.fulfill({json:data,headers:{'access-control-allow-origin':'*'}});
 });
 await page.goto(url);
 if(design.hero_image_id==='2')await page.locator('.hero-custom-photo').waitFor();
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
  for(const [w,h] of [[320,568],[390,844],[600,900],[768,1024],[1024,768],[1440,900],[1920,1080],[2560,1440]]){
   const {page,errors}=await open(browser,url,w,h,design);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true,'horizontal overflow '+w);
   if(w<=600){
    assert(await page.locator('.hero-title-editorial').isVisible());
    assert(!(await page.locator('.hero-art').isVisible()));
    assert((await page.evaluate(()=>getComputedStyle(document.querySelector('.hero'),'::before').backgroundImage)).includes(mobile));
    const links=page.locator('.hero-editorial-actions a');
    for(const link of await links.all()){const box=await link.boundingBox();assert(box.x>=0&&box.x+box.width<=w+1);}
    if(w<=430){const box=await page.locator('.hero-editorial-actions').boundingBox();assert(box.y+48<=h+3);}
   }else{
    assert(await page.locator('.hero-title-standard').isVisible());
    const photo=page.locator('.hero-art img');
    await photo.evaluate(async img=>img.decode());
    const d=await photo.evaluate(img=>{const r=img.getBoundingClientRect();return {w:r.width,h:r.height,nw:img.naturalWidth,nh:img.naturalHeight,src:img.currentSrc,fit:getComputedStyle(img).objectFit}});
    assert(d.src.includes(desktop));assert.equal(d.nw,1671);assert.equal(d.nh,941);
    assert(d.w<=d.nw+1&&d.h<=d.nh+1,'photo enlarged '+JSON.stringify(d));assert.equal(d.fit,'scale-down');
    assert(await page.locator('.hero-actions a').first().isVisible());
    assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('.hero'),'::before').display),'none');
   }
   if([390,768,1440,1920,2560].includes(w))await page.screenshot({path:path.join(root,'test-screenshots',w+'.png')});
   assert.deepEqual(errors,[]);await page.close();console.log(w+'×'+h+': PASS');
  }
  for(const [w,h,src] of [[390,844,desktop],[1440,900,mobile],[1440,900,'assets/deksad-logo.svg']]){
   const {page,errors}=await open(browser,url,w,h,{...design,hero_image_id:'2'},src);
   const img=page.locator('.hero-art img');await img.evaluate(async el=>el.decode());
   assert(await img.isVisible());
   const d=await img.evaluate(el=>({w:el.getBoundingClientRect().width,h:el.getBoundingClientRect().height,nw:el.naturalWidth,nh:el.naturalHeight,src:el.currentSrc,fit:getComputedStyle(el).objectFit}));
   assert(d.src.includes('/media/2'));assert.equal(d.fit,'scale-down');
   assert(d.w<=d.nw+1&&d.h<=d.nh+1,'custom photo enlarged '+JSON.stringify(d));
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true);
   assert.deepEqual(errors,[]);await page.close();
  }
  const {page}=await open(browser,url,1440,900,{hero_layout:'split'});
  assert(!(await page.locator('.hero-art').isVisible()));assert(await page.locator('.hero-logo-wrap').isVisible());await page.close();
  console.log('Custom uploads and split fallback: PASS');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>server.close());
