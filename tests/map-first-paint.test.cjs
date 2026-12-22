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

test('Optional artwork repairs a failed artwork download without moving the map', {skip:!executablePath||!playwright,timeout:25000}, async t=>{
  const {chromium}=require(playwright);
  const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(()=>browser.close());
  for(const recover of [true,false]){
    const page=await browser.newPage({viewport:{width:360,height:800}});
    await page.clock.install();
    const attempts=[];
    await page.route('**/*',async r=>{
      const url=new URL(r.request().url()),path=url.pathname;
      if(url.origin!==app)return r.abort();
      if(path.endsWith('/active-restored.webp'))return r.fulfill({status:503});
      if(path.endsWith('/kamenka/overview.webp')){
        attempts.push(url.href);
        if(attempts.length===1||!recover)return r.fulfill({status:503,headers:{'cache-control':'max-age=3600'}});
        return r.fulfill({body:png,contentType:'image/png'});
      }
      if(path.startsWith('/assets/')||path.endsWith('.ico'))return r.fulfill({body:png,contentType:'image/png'});
      if(/firebase-(auth|config)\.js$/.test(path))return r.fulfill({body:'',contentType:'application/javascript'});
      const file=path.endsWith('/')?path+'index.html':path;
      try{return r.fulfill({body:await readFile(join(__dirname,'..',file)),contentType:types[extname(file)]})}
      catch{return r.fulfill({status:404})}
    });
    try{
      await page.goto(app+'/map/',{waitUntil:'domcontentloaded'});
      const frame=page.frameLocator('#app');
      await frame.locator('#v-map.on #map .map-base-overview').waitFor();
      const inside=page.frames().find(f=>f.url().includes('app.html'));
      // Exercise the optional artwork loader with a fixture now that towns are baked in.
      await inside.evaluate(({center,suffix,cls})=>{
        const bounds=L.latLngBounds(center, [center[0]+1,center[1]+1]);
        const draw=LLMapDetail.createTerrainArtwork(map,'fixtureGround',cls,[{bounds,urls:[0,1,2].map(()=>'/assets/maps'+suffix+'?v=fixture')}],()=>draw(map.getBounds()));
        map.on('moveend ll:terrain-change',()=>draw(map.getBounds()));
      }, {center:[350,1050],suffix:'/kamenka/overview.webp',cls:'kamenka-terrain'});
      const first=page.waitForResponse(r=>r.status()===503&&r.url().includes('/kamenka/overview.webp'),{timeout:4000});
      await inside.evaluate(()=>map.setView([350,1050],.5,{animate:false}));
      await first;
      const artwork=frame.locator('#map .kamenka-terrain');
      assert.equal(await artwork.count(),0,'a failed request leaves no broken image');
      const retry=page.waitForResponse(r=>r.url().includes('/kamenka/overview.webp')&&r.url()!==attempts[0],{timeout:3500});
      await page.clock.fastForward(5300);
      await retry;
      if(recover){
        await artwork.waitFor({timeout:3000});
        assert.equal(await artwork.evaluate(img=>img.naturalWidth),1);
      }else{
        await page.clock.fastForward(25000);
        assert.equal(await artwork.count(),0);
      }
      assert.equal(attempts.length,2);
      assert.notEqual(attempts[0],attempts[1],'retry must bypass a cached failure');
    }finally{
      await page.close();
    }
  }
});

test('the mobile map retries failed high-zoom details immediately when the browser reconnects', {skip:!executablePath||!playwright,timeout:22000}, async t=>{
  const {chromium}=require(playwright);
  const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(()=>browser.close());
  const context=await browser.newContext({viewport:{width:360,height:800},hasTouch:true});
  const page=await context.newPage();
  const tileAttempts=[];
  let failedTile;
  await page.route('**/*',async r=>{
    const url=new URL(r.request().url()),path=url.pathname;
    if(url.origin!==app)return r.abort();
    if(/\/assets\/maps\/detail\/r\d+c\d+\.webp$/.test(path)){
      tileAttempts.push(url.href);
      if(!failedTile){
        failedTile=path;
        return r.fulfill({status:503,headers:{'cache-control':'max-age=3600'}});
      }
      return r.fulfill({body:png,contentType:'image/png'});
    }
    if(path.startsWith('/assets/')||path.endsWith('.ico'))return r.fulfill({body:png,contentType:'image/png'});
    if(/firebase-(auth|config)\.js$/.test(path))return r.fulfill({body:'',contentType:'application/javascript'});
    const file=path.endsWith('/')?path+'index.html':path;
    try{return r.fulfill({body:await readFile(join(__dirname,'..',file)),contentType:types[extname(file)]})}
    catch{return r.fulfill({status:404})}
  });
  await page.goto(app+'/map/',{waitUntil:'domcontentloaded'});
  await page.frameLocator('#app').locator('#map .leaflet-map-pane').waitFor({state:'attached'});
  const inside=page.frames().find(f=>f.url().includes('app.html'));
  await inside.waitForFunction(()=>document.querySelector('#map .map-base-overview')?.naturalWidth===1);
  // The initial fitBounds can otherwise reset the test zoom during a retry.
  await inside.waitForFunction(()=>window.mapViewInitialized && !map._animatingZoom);
  const failed=page.waitForResponse(r=>r.status()===503&&r.url().includes('/assets/maps/detail/'),{timeout:4000});
  await inside.evaluate(()=>map.setView([560,159],2,{animate:false}));
  await failed;
  await inside.waitForFunction(()=>document.querySelector('#map .map-detail-status')?.hidden&&document.querySelector('#map .map-detail-tile'),{},{timeout:4000});
  const originalCount=tileAttempts.length;
  assert.ok(originalCount>1,'at least one neighboring tile remains visible');
  await context.setOffline(true);
  await inside.waitForFunction(()=>!navigator.onLine);
  await context.setOffline(false);
  await inside.waitForFunction(path=>[...document.querySelectorAll('#map .map-detail-tile')].some(img=>img.naturalWidth===1&&new URL(img.src).pathname===path),failedTile,{timeout:3500});
  assert.equal(tileAttempts.length,originalCount+1,'ready neighboring detail tiles are not fetched again');
  assert.match(tileAttempts.at(-1),/[?&]retry=/);
});

test('stalled raster requests do not block the rest of the detailed map', {skip:!executablePath||!playwright,timeout:22000}, async t=>{
  const {chromium}=require(playwright);
  const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:360,height:1000},hasTouch:true});
  await page.clock.install();
  const tiles=[];
  let release;
  const stalled=new Promise(resolve=>{release=resolve;});
  let onFour;
  const firstFour=new Promise(resolve=>{onFour=resolve;});
  await page.route('**/*',async r=>{
    const url=new URL(r.request().url()),path=url.pathname;
    if(url.origin!==app)return r.abort();
    if(/\/assets\/maps\/detail\/r\d+c\d+\.webp$/.test(path)){
      tiles.push(path);
      if(tiles.length<=4){
        if(tiles.length===4)onFour();
        await stalled;
        return r.abort().catch(()=>{});
      }
      return r.fulfill({body:png,contentType:'image/png'});
    }
    if(path.startsWith('/assets/')||path.endsWith('.ico'))return r.fulfill({body:png,contentType:'image/png'});
    if(/firebase-(auth|config)\.js$/.test(path))return r.fulfill({body:'',contentType:'application/javascript'});
    const file=path.endsWith('/')?path+'index.html':path;
    try{return r.fulfill({body:await readFile(join(__dirname,'..',file)),contentType:types[extname(file)]})}
    catch{return r.fulfill({status:404})}
  });
  try{
    await page.goto(app+'/map/',{waitUntil:'domcontentloaded'});
    await page.frameLocator('#app').locator('#map .leaflet-map-pane').waitFor({state:'attached'});
    const inside=page.frames().find(f=>f.url().includes('app.html'));
    await inside.waitForFunction(()=>document.querySelector('#map .map-base-overview')?.naturalWidth===1);
    await inside.evaluate(()=>map.setView([357.5,480],2,{animate:false}));
    await firstFour;
    await inside.waitForFunction(()=>document.querySelector('#map .map-base-full')?.style.opacity==='1');
    assert.equal(tiles.length,4);
    assert.match(await inside.locator('#map .map-base-full').getAttribute('src'),/active-mobile\.webp/);
    assert.equal(await inside.evaluate(()=>getComputedStyle(map.getContainer()).touchAction),'none');
    await page.clock.fastForward(45500);
    await inside.waitForFunction(()=>document.querySelector('#map .map-detail-tile')?.naturalWidth===1,null,{timeout:3500});
    assert.ok(tiles.length>4);
    assert.ok(tiles.slice(4).every(path=>!tiles.slice(0,4).includes(path)),'pending neighbors load before the stalled images retry');
    assert.equal(await inside.locator('#map .map-base-full').evaluate(img=>img.style.opacity),'1');
  }finally{
    release();
    await page.close();
  }
});

test('a stalled first overview no longer prevents the base map from appearing', {skip:!executablePath||!playwright,timeout:22000}, async t=>{
  const {chromium}=require(playwright);
  const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(()=>browser.close());
  for(const overviewFirst of [true,false]){
    const page=await browser.newPage({viewport:{width:360,height:800},hasTouch:true});
    await page.clock.install();
    let releaseOverview,releaseFull,fullRequests=0;
    const overview=new Promise(resolve=>{releaseOverview=resolve;});
    const full=new Promise(resolve=>{releaseFull=resolve;});
    await page.route('**/*',async r=>{
      const url=new URL(r.request().url()),path=url.pathname;
      if(url.origin!==app)return r.abort();
      if(path.endsWith('/active-overview-1920.webp'))await overview;
      if(path.endsWith('/active-mobile.webp')){fullRequests++;await full;}
      if(path.startsWith('/assets/')||path.endsWith('.ico'))return r.fulfill({body:png,contentType:'image/png'}).catch(()=>{});
      if(/firebase-(auth|config)\.js$/.test(path))return r.fulfill({body:'',contentType:'application/javascript'});
      const file=path.endsWith('/')?path+'index.html':path;
      try{return r.fulfill({body:await readFile(join(__dirname,'..',file)),contentType:types[extname(file)]})}
      catch{return r.fulfill({status:404})}
    });
    try{
      await page.goto(app+'/map/',{waitUntil:'domcontentloaded'});
      const frame=page.frameLocator('#app');
      await frame.locator('#map .map-base-overview').waitFor({state:'attached'});
      const inside=page.frames().find(f=>f.url().includes('app.html'));
      assert.ok(await inside.evaluate(()=>map.getZoom()<.75));
      assert.equal(fullRequests,0);
      await page.clock.fastForward(15500);
      await frame.locator('#map .map-base-full').waitFor({state:'attached',timeout:3500});
      assert.equal(fullRequests,1);
      if(overviewFirst){
        releaseOverview();
        await inside.waitForFunction(()=>document.querySelector('#map .map-base-overview')?.style.opacity==='1',null,{timeout:3500});
      }
      releaseFull();
      await inside.waitForFunction(()=>document.querySelector('#map .map-base-full')?.style.opacity==='1',null,{timeout:3500});
      if(!overviewFirst){
        releaseOverview();
        await page.clock.fastForward(1000);
      }
      assert.equal(await frame.locator('#map .map-base-overview').count(),0);
      assert.equal(fullRequests,1);
    }finally{
      releaseOverview();
      releaseFull();
      await page.close();
    }
  }
});

test('stalled settlement artwork recovers without moving the map', {skip:!executablePath||!playwright,timeout:25000}, async t=>{
  const {chromium}=require(playwright);
  const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(()=>browser.close());
  for(const [suffix,center,cls] of [
    ['/kamenka/overview.webp',[350,1050],'kamenka-terrain'],
    ['/chernolessk/damage-01-overview.webp',[370,418],'chernolessk-damage']
  ]){
    const page=await browser.newPage({viewport:{width:360,height:800},hasTouch:true});
    await page.clock.install();
    const attempts=[];
    let release,firstRequest;
    const stalled=new Promise(resolve=>{release=resolve;});
    const first=new Promise(resolve=>{firstRequest=resolve;});
    await page.route('**/*',async r=>{
      const url=new URL(r.request().url()),path=url.pathname;
      if(url.origin!==app)return r.abort();
      if(/active-(restored|mobile)\.webp$/.test(path))return r.fulfill({status:503});
      if(path.endsWith(suffix)){
        attempts.push(url.href);
        if(attempts.length===1){firstRequest();await stalled;return r.abort().catch(()=>{});}
        return r.fulfill({body:png,contentType:'image/png'});
      }
      if(path.startsWith('/assets/')||path.endsWith('.ico'))return r.fulfill({body:png,contentType:'image/png'});
      if(/firebase-(auth|config)\.js$/.test(path))return r.fulfill({body:'',contentType:'application/javascript'});
      const file=path.endsWith('/')?path+'index.html':path;
      try{return r.fulfill({body:await readFile(join(__dirname,'..',file)),contentType:types[extname(file)]})}
      catch{return r.fulfill({status:404})}
    });
    try{
      await page.goto(app+'/map/',{waitUntil:'domcontentloaded'});
      const frame=page.frameLocator('#app');
      const base=frame.locator('#map .map-base-overview');
      await base.waitFor();
      const inside=page.frames().find(f=>f.url().includes('app.html'));
      // Exercise the optional artwork loader with a fixture now that towns are baked in.
      await inside.evaluate(({center,suffix,cls})=>{
        const bounds=L.latLngBounds(center, [center[0]+1,center[1]+1]);
        const draw=LLMapDetail.createTerrainArtwork(map,'fixtureGround',cls,[{bounds,urls:[0,1,2].map(()=>'/assets/maps'+suffix+'?v=fixture')}],()=>draw(map.getBounds()));
        map.on('moveend ll:terrain-change',()=>draw(map.getBounds()));
      }, {center,suffix,cls});
      await inside.evaluate(center=>map.setView(center,.5,{animate:false}),center);
      await first;
      const overlay=frame.locator('#map img.'+cls+'[src*="'+suffix+'"]');
      assert.equal(await overlay.count(),0);
      await page.clock.fastForward(45500);
      assert.equal(attempts.length,1,'honor the retry delay');
      await page.clock.fastForward(5500);
      await overlay.waitFor({timeout:3500});
      assert.equal(await base.evaluate(img=>img.style.opacity),'1');
      assert.equal(await overlay.evaluate(img=>img.naturalWidth),1);
      assert.equal(attempts.length,2);
      assert.match(attempts[1],/[?&]retry=/);
    }finally{
      release();
      await page.close();
    }
  }
});

test('panning to a different area loads its tiles without waiting for stalled old tiles', {skip:!executablePath||!playwright,timeout:22000}, async t=>{
  const {chromium}=require(playwright);
  const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:360,height:1000},hasTouch:true});
  await page.clock.install();
  const tiles=[];
  let release,onFour;
  const stalled=new Promise(resolve=>{release=resolve;});
  const firstFour=new Promise(resolve=>{onFour=resolve;});
  await page.route('**/*',async r=>{
    const url=new URL(r.request().url()),path=url.pathname;
    if(url.origin!==app)return r.abort();
    if(/\/assets\/maps\/detail\/r\d+c\d+\.webp$/.test(path)){
      tiles.push(path);
      if(tiles.length<=4){if(tiles.length===4)onFour();await stalled;return r.abort().catch(()=>{});}
      return r.fulfill({body:png,contentType:'image/png'});
    }
    if(path.startsWith('/assets/')||path.endsWith('.ico'))return r.fulfill({body:png,contentType:'image/png'});
    if(/firebase-(auth|config)\.js$/.test(path))return r.fulfill({body:'',contentType:'application/javascript'});
    const file=path.endsWith('/')?path+'index.html':path;
    try{return r.fulfill({body:await readFile(join(__dirname,'..',file)),contentType:types[extname(file)]})}
    catch{return r.fulfill({status:404})}
  });
  try{
    await page.goto(app+'/map/',{waitUntil:'domcontentloaded'});
    await page.frameLocator('#app').locator('#map .leaflet-map-pane').waitFor({state:'attached'});
    const inside=page.frames().find(f=>f.url().includes('app.html'));
    await inside.waitForFunction(()=>document.querySelector('#map .map-base-overview')?.naturalWidth===1);
    await inside.evaluate(()=>map.setView([357.5,320],2,{animate:false}));
    await firstFour;
    assert.equal(tiles.length,4);
    await inside.evaluate(()=>map.panTo([357.5,960],{animate:false}));
    await inside.waitForFunction(()=>document.querySelector('#map .map-detail-tile')?.naturalWidth===1,null,{timeout:3500});
    assert.ok(tiles.length>4);
    assert.ok(tiles.slice(4).every(path=>!tiles.slice(0,4).includes(path)));
  }finally{
    release();
    await page.close();
  }
});
