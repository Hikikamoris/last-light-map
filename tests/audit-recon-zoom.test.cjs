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

test('recon zoom keeps the old image until replacement loads and drops both on access loss', {
  skip: !executablePath || !playwright,
  timeout: 20000
}, async t => {
  const { chromium } = require(playwright);
  const browser = await chromium.launch({ executablePath, args:['--no-sandbox','--disable-dev-shm-usage'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: {width:360,height:800}, hasTouch:true });
  await page.addInitScript(() => {
    window.LLRecon = {
      watch(update) {
        LLAuthState.user={uid:'audit-player'}; LLAuthState.profile={role:'player',status:'active'};
        window.updateReconFixture = update;
        update([{id:'r-1c1',visibleTo:['audit-player'],markers:[]}]);
        return () => {};
      },
      decrypt(_id, bytes) { return bytes; }
    };
  });
  const errors = [];
  const firstFine = Promise.withResolvers();
  const secondFine = Promise.withResolvers();
  const secondOverview = Promise.withResolvers();
  let fineRequests = 0;
  let overviewRequests = 0;
  t.after(() => {
    firstFine.resolve();
    secondFine.resolve();
    secondOverview.resolve();
  });
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    if (url.origin !== origin) return route.abort();
    if (/firebase-(auth|config)\.js$/.test(path)) return route.fulfill({body:'',contentType:'application/javascript'});
    if (path.endsWith('/r-1c1.bin')) {
      if (++fineRequests === 1) {
        await firstFine.promise;
        return route.fulfill({status:503});
      }
      await secondFine.promise;
      return route.fulfill({body:pixel,contentType:'application/octet-stream'});
    }
    if (path.endsWith('/r-1c1.small.bin')) {
      if (++overviewRequests > 1) await secondOverview.promise;
      return route.fulfill({body:pixel,contentType:'application/octet-stream'});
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
  const visibleSources = () => inside.locator(selector).evaluateAll(imgs => imgs.filter(img => img.naturalWidth && img.style.opacity === '1').map(img => img.src));
  const waitForNewImage = old => inside.waitForFunction(old => {
    const images = [...document.querySelectorAll('.recon-terrain')];
    return images.length === 1 && images[0].naturalWidth && images[0].style.opacity === '1' && images[0].src !== old;
  }, old);
  await waitForNewImage('');
  const [original] = await visibleSources();

  const firstRequest = page.waitForRequest(/r-1c1\.bin$/);
  await inside.evaluate(() => map.setView([795,240],2,{animate:false}));
  await firstRequest;
  assert.deepEqual(await visibleSources(), [original], 'overview must stay while fine image is pending');
  // A pending layout/resize may schedule the retry as soon as the 503 is
  // handled, before the next animation frame displays the toast.
  const retryRequest = page.waitForRequest(/r-1c1\.bin$/);
  firstFine.resolve();
  await inside.waitForFunction(() => /Не удалось обновить детализацию/.test(document.querySelector('#save-toast').textContent));
  assert.deepEqual(await visibleSources(), [original], 'failed upgrade must not clear the overview');

  await inside.evaluate(() => map.panBy([10,0],{animate:false}));
  await retryRequest;
  assert.deepEqual(await visibleSources(), [original]);
  secondFine.resolve();
  await waitForNewImage(original);
  const [detail] = await visibleSources();
  assert.equal(overviewRequests,1);
  assert.equal(fineRequests,2);

  const zoomOutRequest = page.waitForRequest(/r-1c1\.small\.bin$/);
  await inside.evaluate(() => map.setView([795,240],0,{animate:false}));
  const pendingRequest = await zoomOutRequest;
  assert.deepEqual(await visibleSources(), [detail], 'detail also stays visible while zooming out');
  const aborted = page.waitForEvent('requestfailed',{predicate:request=>request===pendingRequest});
  await inside.evaluate(() => window.updateReconFixture([]));
  await aborted;
  secondOverview.resolve();
  assert.equal(await inside.locator(selector).count(),0,'revoking access removes even the old image');
  assert.deepEqual(errors,[]);
});
