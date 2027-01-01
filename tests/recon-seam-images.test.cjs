'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFile } = require('node:fs/promises');
const { extname, join } = require('node:path');
const executablePath = process.env.LL_CHROMIUM_PATH;
const playwright = process.env.LL_PLAYWRIGHT_PATH;
const origin = 'http://last-light.test';
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aCHcAAAAASUVORK5CYII=', 'base64');
const types = {'.html':'text/html;charset=utf-8','.css':'text/css;charset=utf-8','.js':'application/javascript;charset=utf-8'};

test('atlas uses baked edges and settlement artwork at every zoom', {
  skip: !executablePath || !playwright,
  timeout: 25000
}, async t => {
  const { chromium } = require(playwright);
  const browser = await chromium.launch({ executablePath, args:['--no-sandbox','--disable-dev-shm-usage'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: {width:360,height:800}, hasTouch:true });
  await page.clock.install();
  const errors = [], seen = {};
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    if (url.origin !== origin) return route.abort();
    if (/firebase-(auth|config)\.js$/.test(path)) return route.fulfill({body:'',contentType:'application/javascript'});
    if (/\/(seams-v\d+|kamenka|chernolessk)\//.test(path)) seen[path] = true;
    if (path.startsWith('/assets/') || path.endsWith('.ico')) return route.fulfill({body:pixel,contentType:'image/png'});
    const file = path.endsWith('/') ? path + 'index.html' : path;
    try { return route.fulfill({body:await readFile(join(__dirname,'..',file)),contentType:types[extname(file)]}); }
    catch { return route.fulfill({status:404}); }
  });
  await page.goto(origin+'/map/', {waitUntil:'domcontentloaded'});
  await page.frameLocator('#app').locator('#map .map-base-overview').waitFor();
  const inside = page.frames().find(frame => frame.url().includes('app.html'));
  for (const center of [[710,245],[350,1050],[370,418]]) {
    await inside.evaluate(center=>map.setView(center,2,{animate:false}),center);
    await page.clock.fastForward(1100);
  }
  assert.deepEqual(seen,{});
  assert.deepEqual(errors,[]);
});

test('a revealed sector with invalid image bytes is removed and can recover after a pan', {
  skip: !executablePath || !playwright,
  timeout: 20000
}, async t => {
  const { chromium } = require(playwright);
  const browser = await chromium.launch({ executablePath, args:['--no-sandbox','--disable-dev-shm-usage'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: {width:360,height:800}, hasTouch:true });
  await page.addInitScript(() => {
    window.LLRecon = {
      watch(update) { LLAuthState.user={uid:'audit-player'}; LLAuthState.profile={role:'player',status:'active'}; update([{id:'r-1c1',visibleTo:['audit-player'],markers:[]}]); return () => {}; },
      decrypt(_id, bytes) { return bytes; }
    };
  });
  const errors = [];
  let attempts = 0;
  let restored = false;
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    if (url.origin !== origin) return route.abort();
    if (/firebase-(auth|config)\.js$/.test(path)) return route.fulfill({body:'',contentType:'application/javascript'});
    if (path.endsWith('/r-1c1.small.bin')) {
      attempts++;
      return route.fulfill({body:restored ? pixel : 'invalid image',contentType:'application/octet-stream'});
    }
    if (path.startsWith('/assets/') || path.endsWith('.ico')) return route.fulfill({body:pixel,contentType:'image/png'});
    const file = path.endsWith('/') ? path + 'index.html' : path;
    try { return route.fulfill({body:await readFile(join(__dirname,'..',file)),contentType:types[extname(file)]}); }
    catch { return route.fulfill({status:404}); }
  });
  await page.goto(origin+'/map/', {waitUntil:'domcontentloaded'});
  const selector = '#map .recon-terrain';
  const frame = page.frameLocator('#app');
  await frame.locator('#map .leaflet-map-pane').waitFor({state:'attached'});
  const inside = page.frames().find(frame => frame.url().includes('app.html'));
  await inside.waitForFunction(()=>mapViewInitialized);
  await inside.evaluate(() => map.setView([795,240],0,{animate:false}));
  await inside.waitForFunction(() => {
    const img = document.querySelector('#map .recon-terrain');
    return (img?.complete && !img.naturalWidth) || /Участок не загрузился/.test(document.querySelector('#save-toast').textContent);
  });
  assert.ok(attempts >= 1);
  assert.equal(await frame.locator(selector).count(),0,'invalid sector image must not leave a broken rectangle');
  const before = attempts;
  restored = true;
  await inside.evaluate(() => map.panBy([10,0],{animate:false}));
  await inside.waitForFunction(() => {
    const img = document.querySelector('#map .recon-terrain');
    return img?.naturalWidth > 0 && img.style.opacity === '1';
  });
  assert.equal(attempts,before+1);
  assert.deepEqual(errors,[]);
});
