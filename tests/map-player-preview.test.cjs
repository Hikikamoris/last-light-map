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

for (const width of [360, 1024]) {
  test('map player preview matches recipient visibility and resets safely at '+width+' px', {
    skip: !executablePath || !playwright,
    timeout: 25000
  }, async t => {
    const { chromium } = require(playwright);
    const browser = await chromium.launch({executablePath, args:['--no-sandbox','--disable-dev-shm-usage']});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport:{width,height:800}, hasTouch:width===360});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      const pin = (id,x,y) => ({id,x,y,title:id,caption:id,symbol:'post',color:'#e2b94a'});
      window.fixture = {
        readers: {
          alice: {id:'alice', role:'player', status:'active', displayName:'Алиса'},
          bob: {id:'bob', role:'player', status:'active', displayName:'Борис'},
          pending: {id:'pending', role:'player', status:'visitor', displayName:'Посетитель'}
        },
        sectors: [
          {id:'r-1c1',visibleTo:['alice','pending'],markers:[pin('Разведка Алисы',240,-70)]},
          {id:'r-1c2',visibleTo:['bob'],markers:[pin('Разведка Бориса',400,-70)]},
          {id:'r-1c3',visibleTo:[],markers:[pin('Только мастер',560,-70)]}
        ],
        marks: [
          {...pin('Личная Алисы',240,35),visibleTo:['alice']},
          {...pin('Личная Бориса',360,40),visibleTo:['bob']},
          {...pin('Личная общая',480,40),visibleTo:['alice','bob','pending']},
        ],
        watchers: [], writes:0,
        auth(uid,role,status='active') {
          LLAuthState.user = uid ? {uid} : null;
          LLAuthState.profile = uid ? {role,status} : null;
          window.dispatchEvent(new CustomEvent('ll:auth-state',{detail:LLAuthState}));
        },
        snapshots(uid) {
          this.recon(uid ? (LLAuthState.profile?.status === 'active' ? this.sectors.filter(s=>s.visibleTo.includes(uid)) : []) : this.sectors);
          window.dispatchEvent(new CustomEvent('ll:private-markers',{
            detail: uid ? this.marks.filter(m=>m.visibleTo.includes(uid)) : this.marks
          }));
        }
      };
      window.LLRecon = {
        watch(receive) { fixture.recon=receive; receive([]); return () => {}; },
        decrypt(_id,bytes) { return bytes; }
      };
      window.LLAuth = {
        listMapPreviewPlayers: async () => Object.values(fixture.readers),
        listUsers: async () => Object.values(fixture.readers),
        listMasterNotes: async () => [],
        watchMapPreviewMarkers(uid,receive,fail) {
          const stream = {uid,receive,fail,stopped:false}; fixture.watchers.push(stream);
          return () => {stream.stopped=true;};
        },
        deletePrivateMarker() {fixture.writes++;throw new Error('unexpected write');}
      };
    });
    await page.route('**/*', async route => {
      const url = new URL(route.request().url()), path = url.pathname;
      if (url.origin !== origin) return route.abort();
      if (/firebase-(auth|config)\.js$/.test(path)) return route.fulfill({body:'',contentType:'application/javascript'});
      if (path.startsWith('/assets/') || path.endsWith('.ico')) return route.fulfill({body:pixel,contentType:'image/png'});
      const file = path.endsWith('/') ? path + 'index.html' : path;
      try { return route.fulfill({body:await readFile(join(__dirname,'..',file)),contentType:types[extname(file)]}); }
      catch { return route.fulfill({status:404}); }
    });
    await page.goto(origin+'/map/', {waitUntil:'domcontentloaded'});
    const frame = page.frameLocator('#app');
    const panel = frame.locator('#map-player-preview');
    const picker = frame.locator('#map-preview-player');
    await frame.locator('#map .leaflet-reconFog-pane').waitFor({state:'attached'});
    const inside = page.frames().find(frame => frame.url().includes('app.html'));
    async function visible() {
      return inside.evaluate(async () => {
        const image = new Image();
        image.src = document.querySelector('#recon-mask-map image').getAttribute('href');
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image,0,0);
        return {
          fog:[200,280,360].map(x=>ctx.getImageData(x,36,1,1).data[3]),
          terrain:document.querySelectorAll('#map .recon-terrain').length,
          pins:[...document.querySelectorAll('#map .pin-caption')].map(e=>e.textContent).sort()
        };
      });
    }
    await inside.evaluate(() => {
      fixture.auth('alice','player'); fixture.snapshots('alice');
      map.setView([735,320],-1,{animate:false});
    });
    assert.equal(await panel.isVisible(),false);
    await frame.locator('#map .recon-terrain').first().waitFor({state:'attached'});
    const playerView = await visible();
    assert.deepEqual(playerView.fog,[0,255,255]);
    assert.equal(playerView.terrain,1);
    assert.ok(playerView.pins.includes('Разведка Алисы'));
    assert.ok(playerView.pins.includes('Личная Алисы'));

    await inside.evaluate(() => {fixture.auth('owner','owner');fixture.snapshots();});
    assert.equal(await panel.isVisible(),true);
    assert.ok((await visible()).pins.includes('Только мастер'));
    await inside.evaluate(() => {
      map.removeLayer(groups.post);
      const input = document.querySelector('#leg [data-private-layer]');
      input.checked = false;
      input.dispatchEvent(new Event('change',{bubbles:true}));
    });
    assert.ok(!(await visible()).pins.includes('Личная общая'));
    await panel.locator('summary').click();
    await picker.locator('option[value=alice]').waitFor({state:'attached'});
    assert.match(await picker.locator('option[value=pending]').textContent(),/наблюдатель/);
    await picker.selectOption('alice');
    assert.match(await panel.locator('summary').innerText(),/Алиса/);
    const pending = await visible();
    assert.equal(pending.pins.some(s=>s.startsWith('Личная')),false);
    await inside.evaluate(() => fixture.watchers[0].receive(fixture.marks));
    assert.deepEqual(await visible(),playerView);
    await inside.evaluate(() => {
      map.eachLayer(layer => {
        if (layer.getPopup?.() && String(layer.getPopup().getContent()).includes('Личная Алисы')) layer.openPopup();
      });
    });
    assert.equal(await frame.locator('#map .leaflet-popup').count(),1);
    assert.equal(await frame.locator('#map .leaflet-popup [data-private-delete]').count(),0);

    await panel.locator('summary').click();
    await picker.selectOption('bob');
    await inside.evaluate(() => {
      fixture.watchers[0].receive(fixture.marks);
      fixture.watchers[1].receive(fixture.marks);
    });
    const bobView = await visible();
    assert.deepEqual(bobView.fog,[255,0,255]);
    assert.ok(bobView.pins.includes('Разведка Бориса'));
    assert.ok(bobView.pins.includes('Личная Бориса'));
    assert.ok(!bobView.pins.includes('Личная Алисы'));
    assert.ok(!bobView.pins.includes('Разведка Алисы'));
    await frame.locator('#map .leaflet-popup').waitFor({state:'detached'});
    assert.equal(await inside.evaluate(()=>fixture.watchers[0].stopped),true);

    await panel.locator('summary').click();
    await frame.locator('#map-preview-exit').click();
    assert.ok((await visible()).pins.includes('Только мастер'));
    assert.equal(await inside.evaluate(()=>map.hasLayer(groups.post)),false);
    assert.ok(!(await visible()).pins.includes('Личная общая'));
    await inside.evaluate(() => {
      groups.post.addTo(map);
      const input = document.querySelector('#leg [data-private-layer]');
      input.checked = true;
      input.dispatchEvent(new Event('change',{bubbles:true}));
    });
    await panel.locator('summary').click();
    await picker.selectOption('alice');
    await inside.evaluate(() => {
      fixture.auth('alice','player');fixture.snapshots('alice');
      fixture.watchers.at(-1).receive(fixture.marks);
    });
    assert.equal(await panel.isVisible(),false);
    assert.equal(await inside.evaluate(()=>fixture.watchers.at(-1).stopped),true);
    assert.equal(await inside.evaluate(()=>fixture.writes),0);
    assert.deepEqual(await visible(),playerView);

    // Reproduce the reported empty list in a world with only visitor accounts.
    await inside.evaluate(() => {
      fixture.auth('pending','player','visitor'); fixture.snapshots('pending');
    });
    const visitorView = await visible();
    assert.deepEqual(visitorView.fog,[255,255,255]);
    assert.equal(visitorView.terrain,0);
    assert.ok(visitorView.pins.includes('Личная общая'));
    await inside.evaluate(() => {
      fixture.readers.alice.status = fixture.readers.bob.status = 'visitor';
      fixture.auth('owner','owner'); fixture.snapshots();
    });
    await panel.locator('summary').click();
    await picker.selectOption('pending');
    await inside.evaluate(() => fixture.watchers.at(-1).receive(fixture.marks));
    assert.deepEqual(await visible(),visitorView);
    assert.deepEqual(errors,[]);
  });
}
