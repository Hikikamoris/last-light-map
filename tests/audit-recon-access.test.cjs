'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFile } = require('node:fs/promises');
const { extname, join } = require('node:path');
const executablePath = process.env.LL_CHROMIUM_PATH;
const playwright = process.env.LL_PLAYWRIGHT_PATH;
const origin = 'http://last-light.test';
const pixel64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aCHcAAAAASUVORK5CYII=';
const pixel = Buffer.from(pixel64, 'base64');
const types = {'.html':'text/html;charset=utf-8','.css':'text/css;charset=utf-8','.js':'application/javascript;charset=utf-8'};
const options = {skip: !executablePath || !playwright, timeout:25000};
const quarter = 'r-1c1.0';
const center = [822,200];

async function setup(t, width = 360) {
  const { chromium } = require(playwright);
  const browser = await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width,height:800},hasTouch:width===360,deviceScaleFactor:1});
  const requests = [], errors = [];
  let heldQuarter=null;
  const holdQuarter=()=>{
    const gate=Promise.withResolvers();
    heldQuarter=gate;
    t.after(()=>gate.resolve());
    return ()=>{heldQuarter=null;gate.resolve();};
  };
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(({pixel64}) => {
    const pin = {id:'private',x:200,y:-70,title:'Закрытая метка',caption:'Закрытая метка',symbol:'post',color:'#e2b94a'};
    const pixels = Uint8Array.from(atob(pixel64), c => c.charCodeAt(0));
    const nativeCreate = URL.createObjectURL.bind(URL), nativeRevoke = URL.revokeObjectURL.bind(URL);
    const created = [], revoked = [];
    URL.createObjectURL = blob => { const url=nativeCreate(blob); created.push(url); return url; };
    URL.revokeObjectURL = url => { revoked.push(url); nativeRevoke(url); };
    window.fixture = {
      created, revoked, defer: false, pending: [],
      sectors:[{id:'r-1c1',visibleTo:['alice','visitor'],markers:[pin]},{id:'r-1c2',visibleTo:['bob'],markers:[]}],
      auth(uid,role,status='active') {
        LLAuthState.user=uid?{uid}:null;
        LLAuthState.profile=uid?{role,status}:null;
        window.dispatchEvent(new CustomEvent('ll:auth-state',{detail:LLAuthState}));
      },
      publish(entries=this.sectors) { this.receive(entries); },
      select(uid) {
        const picker=document.getElementById('map-preview-player');
        picker.value=uid;
        picker.dispatchEvent(new Event('change'));
      },
      recordImages() {
        this.oldBase=document.querySelector('#map .recon-terrain');
        this.oldZoom=document.querySelector('#map .map-zoom-private[data-zoom-tile="r-1c1.0"]');
        return [this.oldBase.src,this.oldZoom.src];
      },
      state() {
        return {
          base:document.querySelectorAll('#map .recon-terrain').length,
          zoom:document.querySelectorAll('#map .map-zoom-private').length,
          marker:[...document.querySelectorAll('#map .pin-caption')].some(e=>e.textContent==='Закрытая метка'),
          oldBaseHasSrc:this.oldBase?.hasAttribute('src'),
          oldZoomHasSrc:this.oldZoom?.hasAttribute('src'),
          revoked:[...revoked]
        };
      }
    };
    window.LLRecon = {
      watch(receive) { fixture.receive=receive; receive([]); return () => {}; },
      decrypt(_id,buffer) {
        if (new Uint8Array(buffer)[0]===81 && fixture.defer) {
          return new Promise(resolve => fixture.pending.push(()=>resolve(pixels)));
        }
        return pixels;
      }
    };
    window.LLAuth = {
      listMapPreviewPlayers: async () => ['alice','bob','visitor'].map(id=>({id,role:'player',status:id==='visitor'?'visitor':'active',displayName:id})),
      listUsers: async () => [],
      listMasterNotes: async () => [],
      watchMapPreviewMarkers(_id,receive) { receive([]); return () => {}; }
    };
  },{pixel64});
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url()), path=url.pathname;
    if(url.origin!==origin) return route.abort();
    if(/firebase-(auth|config)\.js$/.test(path)) return route.fulfill({body:'',contentType:'application/javascript'});
    if(path.endsWith('.bin')) {
      requests.push(path);
      if(path.endsWith('/'+quarter+'.bin') && heldQuarter) await heldQuarter.promise;
      return route.fulfill({body:/\.\d\.bin$/.test(path)?Buffer.from([81]):pixel,contentType:'application/octet-stream'});
    }
    if(path.startsWith('/assets/')||path.endsWith('.ico')) return route.fulfill({body:pixel,contentType:'image/png'});
    const file=path.endsWith('/')?path+'index.html':path;
    try{return route.fulfill({body:await readFile(join(__dirname,'..',file)),contentType:types[extname(file)]});}
    catch{return route.fulfill({status:404});}
  });
  await page.goto(origin+'/map/',{waitUntil:'domcontentloaded'});
  await page.frameLocator('#app').locator('#map .leaflet-map-pane').waitFor({state:'attached'});
  const inside=page.frames().find(frame=>frame.url().includes('app.html'));
  await inside.waitForFunction(()=>mapViewInitialized);
  await inside.evaluate(center=>map.setView(center,4,{animate:false}),center);
  const waitImages=()=>inside.waitForFunction(quarter=>{
    const base=document.querySelector('#map .recon-terrain');
    const zoom=document.querySelector('#map .map-zoom-private[data-zoom-tile="'+quarter+'"]');
    return base?.naturalWidth>0 && base.style.opacity==='1' && zoom?.naturalWidth>0;
  },quarter);
  const readyOwner=async()=>{
    await inside.evaluate(()=>{fixture.auth('owner','owner');fixture.publish();});
    await waitImages();
    await inside.evaluate(()=>{document.getElementById('map-player-preview').open=true;});
    await inside.locator('#map-preview-player option[value=alice]').waitFor({state:'attached'});
  };
  return {inside,page,requests,errors,waitImages,readyOwner,holdQuarter};
}

test('private close-up never starts for an unopened sector, or returns after revoke during decrypt', options, async t=>{
  const {inside,requests,errors,waitImages}=await setup(t);
  await inside.evaluate(()=>{fixture.auth('alice','player');fixture.publish([]);});
  await inside.waitForTimeout(100);
  assert.deepEqual(requests,[],'no private sector request without a grant');
  await inside.evaluate(()=>{fixture.defer=true;fixture.publish([fixture.sectors[0]]);});
  await inside.waitForFunction(()=>fixture.pending.length>0);
  assert.ok(requests.some(p=>p.endsWith('/'+quarter+'.bin')));
  const before=await inside.evaluate(()=>{
    fixture.publish([]);
    const count=fixture.created.length;
    fixture.defer=false;
    for(const finish of fixture.pending.splice(0))finish();
    return count;
  });
  await inside.waitForTimeout(800);
  assert.equal(await inside.locator('#map .map-zoom-private').count(),0);
  assert.equal(await inside.locator('#map .recon-terrain').count(),0);
  assert.equal(await inside.evaluate(()=>fixture.created.length),before,'late plaintext must not get a new object URL');
  await inside.evaluate(()=>fixture.publish([fixture.sectors[0]]));
  await waitImages();
  assert.ok(requests.filter(p=>p.endsWith('/'+quarter+'.bin')).length>=2,'a fresh grant requests the quarter again');
  assert.deepEqual(errors,[]);
});

test('preview switch revokes both original and close-up object URLs, discards decoded images and refetches on a new grant',options,async t=>{
  const {inside,waitImages,readyOwner,requests,errors}=await setup(t);
  await readyOwner();
  await inside.evaluate(()=>fixture.select('alice'));
  await waitImages();
  const sources=await inside.evaluate(()=>fixture.recordImages());
  const state=await inside.evaluate(()=>{fixture.select('bob');return fixture.state();});
  assert.equal(state.base,0);
  assert.equal(state.zoom,0);
  assert.equal(state.marker,false);
  assert.ok(sources.every(src=>state.revoked.includes(src)));
  assert.equal(state.oldZoomHasSrc,false);
  assert.equal(state.oldBaseHasSrc,false,'the detached full-sector image must not keep its decoded source');
  const before=requests.filter(p=>p.endsWith('/'+quarter+'.bin')).length;
  await inside.evaluate(()=>map.panBy([10,0],{animate:false}));
  await inside.waitForTimeout(200);
  assert.equal(requests.filter(p=>p.endsWith('/'+quarter+'.bin')).length,before,'panning as Bob may not fetch Alice’s closed quarter');
  await inside.evaluate(()=>fixture.select('alice'));
  await waitImages();
  const fresh=await inside.evaluate(()=>fixture.recordImages());
  assert.notEqual(fresh[0],sources[0]);
  assert.notEqual(fresh[1],sources[1]);
  assert.deepEqual(errors,[]);
});

test('private close-up detached during zoom-out is purged on access loss, not reused on reversal',options,async t=>{
  const {inside,waitImages,readyOwner,requests,errors}=await setup(t);
  await readyOwner();
  await inside.evaluate(()=>fixture.select('alice'));
  await waitImages();
  const [,src]=await inside.evaluate(()=>fixture.recordImages());
  await inside.evaluate(center=>map.setView(center,2.75,{animate:false}),center);
  await inside.locator('#map .map-zoom-private').first().waitFor({state:'detached'});
  assert.equal(await inside.evaluate(src=>fixture.revoked.includes(src),src),false,'nearby zoom-out retains the authorised decoded image');
  const state=await inside.evaluate(()=>{fixture.select('bob');return fixture.state();});
  assert.ok(state.revoked.includes(src),'accessChanged purges a detached private cached layer too');
  assert.equal(state.oldZoomHasSrc,false);
  const before=requests.filter(p=>p.endsWith('/'+quarter+'.bin')).length;
  await inside.evaluate(center=>map.setView(center,4,{animate:false}),center);
  await inside.waitForTimeout(200);
  assert.equal(await inside.locator('#map .map-zoom-private').count(),0);
  assert.equal(requests.filter(p=>p.endsWith('/'+quarter+'.bin')).length,before);
  await inside.evaluate(()=>fixture.select('alice'));
  await waitImages();
  assert.notEqual((await inside.evaluate(()=>fixture.recordImages()))[1],src);
  assert.deepEqual(errors,[]);
});

test('account or role switch clears private terrain synchronously before the next reconnaissance snapshot',options,async t=>{
  const {inside,waitImages,readyOwner,errors}=await setup(t);
  await readyOwner();
  await inside.evaluate(()=>fixture.select('alice'));
  await waitImages();
  const sources=await inside.evaluate(()=>fixture.recordImages());
  const state=await inside.evaluate(()=>{
    fixture.auth('bob','player'); // new identity; no update from the store yet
    return fixture.state();
  });
  assert.equal(state.base,0,'old master image must not remain in a new player session');
  assert.equal(state.zoom,0);
  assert.equal(state.marker,false);
  assert.ok(sources.every(src=>state.revoked.includes(src)));
  await inside.evaluate(()=>fixture.publish([fixture.sectors[1]]));
  assert.equal(await inside.locator('#map .map-zoom-private').count(),0);
  assert.deepEqual(errors,[]);
});

test('revoking a quarter while its encrypted download is pending aborts that request and blocks a late response',options,async t=>{
  const {inside,page,waitImages,holdQuarter,errors}=await setup(t);
  const release=holdQuarter();
  const request=page.waitForRequest(req=>req.url().endsWith('/'+quarter+'.bin'));
  await inside.evaluate(()=>{fixture.auth('alice','player');fixture.publish([fixture.sectors[0]]);});
  const pending=await request;
  const aborted=page.waitForEvent('requestfailed',{predicate:req=>req===pending,timeout:5000});
  await inside.evaluate(()=>fixture.publish([]));
  await aborted;
  release();
  assert.equal(await inside.locator('#map .map-zoom-private').count(),0);
  assert.equal(await inside.locator('#map .recon-terrain').count(),0);
  await inside.evaluate(()=>fixture.publish([fixture.sectors[0]]));
  await waitImages();
  assert.deepEqual(errors,[]);
});

test('observer preview and an active-to-observer profile change close all private layers even when a recipient remains listed',options,async t=>{
  const {inside,readyOwner,waitImages,errors}=await setup(t,1024);
  await readyOwner();
  await inside.evaluate(()=>fixture.select('visitor'));
  const viewer=await inside.evaluate(()=>fixture.state());
  assert.equal(viewer.base,0);
  assert.equal(viewer.zoom,0);
  assert.equal(viewer.marker,false);
  await inside.evaluate(()=>{fixture.auth('alice','player');fixture.publish([fixture.sectors[0]]);});
  await waitImages();
  const sources=await inside.evaluate(()=>fixture.recordImages());
  const state=await inside.evaluate(()=>{fixture.auth('alice','player','visitor');return fixture.state();});
  assert.equal(state.base,0);
  assert.equal(state.zoom,0);
  assert.equal(state.marker,false);
  assert.ok(sources.every(src=>state.revoked.includes(src)));
  assert.deepEqual(errors,[]);
});
