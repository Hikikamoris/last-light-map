'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {readFile}=require('node:fs/promises');
const {join,extname}=require('node:path');
const executablePath=process.env.LL_CHROMIUM_PATH;
const playwright=process.env.LL_PLAYWRIGHT_PATH;
const app='http://last-light.test';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aCHcAAAAASUVORK5CYII=','base64');
const types={'.html':'text/html;charset=utf-8','.css':'text/css;charset=utf-8','.js':'application/javascript;charset=utf-8','.webp':'image/webp'};
test('cold map opens with the light raster and keeps it until the original is ready', {skip:!executablePath||!playwright,timeout:25000}, async t=>{
  const {chromium}=require(playwright);
  const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(()=>browser.close());
  for(const [width,failedOverview,needsRetry] of [[360,false,false],[1024,true,false],[360,false,true],[360,true,true]]){
    const page=await browser.newPage({viewport:{width,height:800}});
    page.setDefaultTimeout(4500);
    if(needsRetry)await page.clock.install();
    const errors=[],requested=[];
    page.on('pageerror',e=>errors.push(e.message));
    let releaseOriginal,releaseFonts,overviewRequests=0,originalRequests=0;
    const original=new Promise(r=>{releaseOriginal=r}),fonts=new Promise(r=>{releaseFonts=r});
    await page.route('**/*',async r=>{
      const url=new URL(r.request().url()),path=url.pathname;
      requested.push(url.hostname);
      if(url.hostname==='fonts.googleapis.com'){await fonts;return r.fulfill({body:'',contentType:'text/css'});}
      if(url.origin!==app)return r.abort();
      if(path.endsWith('/active-restored.webp')){
        const request=++originalRequests;await original;
        if(needsRetry&&request===1)return r.fulfill({status:503});
        return r.fulfill({body:png,contentType:'image/png'});
      }
      if(path.endsWith('/active-overview-1920.webp')){
        overviewRequests++;
        if(failedOverview)return r.fulfill({status:404});
      }else if(path.startsWith('/assets/')||path.endsWith('.ico'))return r.fulfill({body:png,contentType:'image/png'});
      if(/firebase-(auth|config)\.js$/.test(path))return r.fulfill({body:'',contentType:'application/javascript'});
      const file=path.endsWith('/')?path+'index.html':path;
      try{return r.fulfill({body:await readFile(join(__dirname,'..',file)),contentType:types[extname(file)]})}
      catch{return r.fulfill({status:404})}
    });
    try{
      await page.goto(app+'/map/',{waitUntil:'domcontentloaded'});
      const frame=page.frameLocator('#app');
      const overview=frame.locator('#map .map-base-overview'),full=frame.locator('#map .map-base-full');
      await frame.locator('#v-map.on #map .leaflet-map-pane').waitFor({state:'attached'});
      const inside=page.frames().find(f=>f.url().includes('app.html'));
      if(!failedOverview){
        await inside.waitForFunction(()=>document.querySelector('#map .map-base-overview')?.naturalWidth===1920);
        assert.equal(overviewRequests,1);
        assert.equal(originalRequests,0);
        assert.ok(!requested.includes('cdnjs.cloudflare.com'));
        await inside.evaluate(()=>map.setZoom(1));
        await full.waitFor({state:'attached'});
        assert.equal(await overview.count(),1);
        assert.equal(await full.evaluate(e=>e.style.opacity),'0');
      }else{
        await full.waitFor({state:'attached'});
        assert.equal(await overview.count(),0,'failed overview must not leave a broken image while the full map is loading');
      }
      releaseOriginal();
      if(needsRetry){
        await full.waitFor({state:'detached'});
        if(!failedOverview)assert.equal(await overview.count(),1);
        assert.equal(originalRequests,1);
        await page.clock.fastForward(15100);
      }
      await inside.waitForFunction(()=>{const img=document.querySelector('#map .map-base-full');return img?.naturalWidth===1&&img.style.opacity==='1';});
      assert.equal(await overview.count(),0);
      assert.equal(originalRequests,needsRetry?2:1);
      assert.deepEqual(errors,[]);
    }finally{
      releaseOriginal();
      releaseFonts();
      await page.close();
    }
  }
});
