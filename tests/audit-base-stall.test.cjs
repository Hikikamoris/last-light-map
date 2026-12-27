'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFile } = require('node:fs/promises');
const { join, extname } = require('node:path');
const executablePath = process.env.LL_CHROMIUM_PATH;
const playwright = process.env.LL_PLAYWRIGHT_PATH;
const app = 'http://last-light.test';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aCHcAAAAASUVORK5CYII=', 'base64');
const types = {'.html':'text/html;charset=utf-8','.css':'text/css;charset=utf-8','.js':'application/javascript;charset=utf-8','.webp':'image/webp'};
const opts = {skip: !executablePath || !playwright, timeout: 25000};

async function fixture(t, {phone=true, overviewFails=false, overviewStalls=false, failRetries=false}={}) {
  const {chromium} = require(playwright);
  const browser = await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
  const context = await browser.newContext({viewport:{width:phone?360:1024,height:800},hasTouch:phone});
  const page = await context.newPage();
  await page.clock.install();
  const attempts = [], errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let release, first;
  const stalled = new Promise(resolve => { release = resolve; });
  const firstRequest = new Promise(resolve => { first = resolve; });
  t.after(async () => { release(); await browser.close(); });
  await page.route('**/*',async r => {
    const url = new URL(r.request().url()), path = url.pathname;
    if (url.origin !== app) return r.abort();
    if (/\/active-(mobile|restored)\.webp$/.test(path)) {
      attempts.push(url.href);
      if (attempts.length===1) { first(); await stalled; }
      else if (failRetries && attempts.length===2) return r.fulfill({status:503});
      return r.fulfill({body:png,contentType:'image/png'}).catch(()=>{});
    }
    if (path.endsWith('/active-overview-1920.webp')) {
      if (overviewFails) return r.fulfill({status:503});
      if (overviewStalls) await stalled;
    }
    if (path.startsWith('/assets/') || path.endsWith('.ico')) return r.fulfill({body:png,contentType:'image/png'});
    if (/firebase-(auth|config)\.js$/.test(path)) return r.fulfill({body:'',contentType:'application/javascript'});
    const file = path.endsWith('/') ? path+'index.html' : path;
    try { return r.fulfill({body:await readFile(join(__dirname,'..',file)),contentType:types[extname(file)]}); }
    catch { return r.fulfill({status:404}); }
  });
  await page.goto(app+'/map/', {waitUntil:'domcontentloaded'});
  await page.frameLocator("#app").locator("#map .leaflet-map-pane").waitFor({state:"attached"});
  const inside = page.frames().find(f=>f.url().includes('app.html'));
  await inside.waitForFunction(()=>window.mapViewInitialized && !map._animatingZoom);
  if (overviewStalls) {
    await page.clock.fastForward(15100);
  } else if (!overviewFails) {
    await inside.waitForFunction(()=>document.querySelector('#map .map-base-overview')?.style.opacity==='1');
    await inside.evaluate(()=>map.setZoom(1,{animate:false}));
  }
  await firstRequest;
  const full = inside.locator('#map .map-base-full'), overview = inside.locator('#map .map-base-overview');
  await full.waitFor({state:'attached'});
  assert.equal(await full.evaluate(img=>img.style.opacity),'0');
  if (!overviewFails && !overviewStalls) assert.equal(await overview.evaluate(img=>img.style.opacity),'1');
  return {page,inside,context,full,overview,attempts,release,errors};
}

for (const phone of [true,false]) test(`${phone?'mobile':'desktop'}: stalled full raster times out, preserves overview and retries same resolution`,opts,async t=>{
  const {page,inside,full,overview,attempts,release,errors} = await fixture(t,{phone});
  await inside.evaluate(()=>{window.oldFull=document.querySelector('#map .map-base-full');});
  await page.clock.fastForward(45100);
  assert.equal(await full.count(),0,'stalled raster must be detached at its deadline');
  assert.equal(await inside.evaluate(()=>oldFull.hasAttribute('src')),false,'cancel the obsolete download');
  assert.equal(await overview.evaluate(img=>img.style.opacity),'1','overview remains visible');
  assert.equal(attempts.length,1,'honor the retry delay');
  await page.clock.fastForward(15100);
  await inside.waitForFunction(()=>document.querySelector('#map .map-base-full')?.style.opacity==='1',null,{timeout:3500});
  assert.equal(attempts.length,2);
  assert.match(attempts[0],phone?/active-mobile\.webp/:/active-restored\.webp/);
  assert.equal(new URL(attempts[1]).pathname,new URL(attempts[0]).pathname);
  assert.match(attempts[1],/[?&]retry=/);
  assert.equal(await overview.count(),0);
  release(); // late obsolete response must not replace the current layer
  await page.clock.fastForward(1000);
  assert.equal(await full.count(),1);
  assert.match(await full.getAttribute('src'),/[?&]retry=/);
  assert.deepEqual(errors,[]);
});

test('mobile: when overview fails and full request hangs, fallback recovers at initial low zoom',opts,async t=>{
  const {page,inside,full,overview,attempts,errors} = await fixture(t,{overviewFails:true});
  assert.ok(await inside.evaluate(()=>map.getZoom()<.75));
  assert.equal(await overview.count(),0);
  await page.clock.fastForward(45100);
  assert.equal(await full.count(),0,'even a cold fallback request has a deadline');
  await page.clock.fastForward(15100);
  await inside.waitForFunction(()=>document.querySelector('#map .map-base-full')?.style.opacity==='1',null,{timeout:3500});
  assert.equal(attempts.length,2);
  assert.match(attempts[1],/active-mobile\.webp.*&retry=/);
  assert.deepEqual(errors,[]);
});

test('mobile: reconnect releases a stalled full raster and recovers after one transient error',opts,async t=>{
  const {page,inside,full,overview,attempts,release,errors} = await fixture(t,{failRetries:true});
  // Simulate the online event while the original request has neither loaded nor errored.
  await inside.evaluate(()=>window.dispatchEvent(new Event('online')));
  await inside.waitForFunction(()=>!document.querySelector('#map .map-base-full'),null,{timeout:3500});
  assert.equal(attempts.length,2,'reconnect requests the raster immediately');
  assert.equal(await overview.evaluate(img=>img.style.opacity),'1');
  await page.clock.fastForward(15100);
  await inside.waitForFunction(()=>document.querySelector('#map .map-base-full')?.style.opacity==='1',null,{timeout:3500});
  assert.equal(attempts.length,3);
  release();
  await page.clock.fastForward(120000);
  assert.equal(attempts.length,3,'no retries after successful recovery');
  assert.equal(await full.count(),1);
  assert.deepEqual(errors,[]);
});

test('mobile: persistent failure gets only one automatic retry; later reconnect can recover',opts,async t=>{
  const {page,inside,overview,attempts,errors} = await fixture(t,{failRetries:true});
  await page.clock.fastForward(45100);
  await page.clock.fastForward(15100);
  await inside.waitForFunction(()=>!document.querySelector('#map .map-base-full'),null,{timeout:3500});
  assert.equal(attempts.length,2);
  await page.clock.fastForward(120000);
  assert.equal(attempts.length,2,'persistent errors must not cause an endless automatic loop');
  assert.equal(await overview.evaluate(img=>img.style.opacity),'1');
  await inside.evaluate(()=>window.dispatchEvent(new Event('online')));
  await inside.waitForFunction(()=>document.querySelector('#map .map-base-full')?.style.opacity==='1',null,{timeout:3500});
  assert.equal(attempts.length,3);
  assert.deepEqual(errors,[]);
});

test('mobile: two initially stalled rasters recover without any map interaction',opts,async t=>{
  const {page,inside,overview,full,attempts,release,errors} = await fixture(t,{overviewStalls:true});
  assert.equal(await overview.evaluate(img=>img.style.opacity),'0');
  await page.clock.fastForward(45100);
  assert.equal(await full.count(),0);
  await page.clock.fastForward(15100);
  await inside.waitForFunction(()=>document.querySelector('#map .map-base-full')?.style.opacity==='1',null,{timeout:3500});
  assert.equal(attempts.length,2);
  release();
  await page.clock.fastForward(1000);
  assert.equal(await overview.count(),0,'late overview cannot replace the ready base');
  assert.equal(await full.count(),1);
  assert.deepEqual(errors,[]);
});
