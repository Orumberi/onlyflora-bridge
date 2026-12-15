const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const original = '/assets/hero-winter-mobile.webp';
const types = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8','.svg':'image/svg+xml','.webp':'image/webp'};
const content = {heroTitle:'Создаём атмосферу, в которой хочется остаться'};
let design = {hero_layout:'photo',hero_image_id:'1',parallax:true,background:'#071A13',text:'#F5EFE3',accent:'#D6BE91'};
const server = http.createServer(async(req,res)=>{
  const pathname = new URL(req.url,'http://localhost').pathname;
  if(pathname.startsWith('/api/')){
    res.setHeader('content-type','application/json');
    return res.end(JSON.stringify(pathname==='/api/design'?design:pathname==='/api/content'?{data:content}:[]));
  }
  const rel=pathname==='/'?'index.html':pathname==='/media/1'||pathname==='/media/2'?original.slice(1):pathname.slice(1);
  try{
    res.setHeader('content-type',types[path.extname(rel)]||'application/octet-stream');
    res.end(await fs.readFile(path.join(root,rel)));
  }catch{res.statusCode=404;res.end();}
});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch();
  try{
    await fs.mkdir(path.join(root,'test-screenshots'),{recursive:true});
    for(const [width,height] of [[320,568],[360,640],[390,844],[430,932],[600,900],[768,1024],[1440,900]]){
      const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'});
      const errors=[];page.on('pageerror',error=>errors.push(String(error)));
      await page.goto(url);await page.locator('body.has-editorial-hero').waitFor();
      assert.equal(await page.locator('h1').count(),1);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true,'page overflows: '+width);
      if(width<=600){
        assert(await page.locator('.hero-title-editorial').isVisible());
        assert(!(await page.locator('.hero-title-standard').isVisible()));
        assert.equal(await page.locator('.hero-editorial-links a').count(),4);
        for(const link of await page.locator('.hero-editorial-links a,.hero-editorial-actions a').all()){
          assert.equal(await page.locator(await link.getAttribute('href')).count(),1);
        }
        for(const selector of ['.hero-copy','.hero-editorial-links','.hero-editorial-actions']){
          const rect=await page.locator(selector).boundingBox();
          assert(rect.x>=0 && rect.x+rect.width<=width+1,selector+' overflows: '+width);
        }
        assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('.hero'),'::before').transform),'none');
        assert((await page.evaluate(()=>getComputedStyle(document.querySelector('.hero'),'::before').backgroundImage)).includes(original));
        const size=await page.evaluate(async src=>{const im=new Image;im.src=src;await im.decode();return [im.naturalWidth,im.naturalHeight]},original);
        assert.deepEqual(size,[864,1536]);
        if(width<=430)assert((await page.locator('.hero-editorial-actions').boundingBox()).y+48<=height+3,'buttons outside first screen');
        await page.locator('#menuBtn').click();
        assert.equal(await page.locator('#menuBtn').getAttribute('aria-expanded'),'true');
        await page.locator('#menuBtn').click();
        assert.equal(await page.locator('#menuBtn').getAttribute('aria-expanded'),'false');
        await page.waitForTimeout(350);
        if(width===390||width===320)await page.screenshot({path:path.join(root,'test-screenshots',width+'.png')});
        await page.locator('.hero-editorial-actions a').first().click();
        assert.equal(new URL(page.url()).hash,'#contact');
        await page.goto(url);await page.locator('body.has-editorial-hero').waitFor();
        await page.locator('.hero-editorial-actions a').last().click();
        assert.equal(new URL(page.url()).hash,'#portfolio');
      }else{
        assert(!(await page.locator('.hero-title-editorial').isVisible()));
        assert(await page.locator('.hero-title-standard').isVisible());
      }
      assert.deepEqual(errors,[]);
      console.log(width+'×'+height+': PASS');
      await page.close();
    }
    const p=await browser.newPage({viewport:{width:390,height:844}});
    design={...design,hero_image_id:'2'};
    content.heroTitle='Новый заголовок из админки';
    await p.goto(url);await p.locator('body.has-editorial-hero').waitFor();
    await p.waitForFunction(()=>document.querySelector('.hero-title-editorial').textContent==='Новый заголовок из админки');
    assert((await p.evaluate(()=>getComputedStyle(document.querySelector('.hero'),'::before').backgroundImage)).includes('/media/2'));
    design={};await p.reload();await p.waitForTimeout(250);
    assert(!(await p.locator('.hero-editorial-actions').isVisible()));
    await p.close();
    console.log('Alternative photo, editable title and no-photo fallback: PASS');
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>server.close());
