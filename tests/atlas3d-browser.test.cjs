'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {start}=require('../tools/atlas3d/preview.cjs');
const executablePath=process.env.LL_CHROMIUM_PATH;
const driver=process.env.LL_PLAYWRIGHT_PATH;
const opts={skip:!driver||!executablePath,timeout:140000};

async function demo(t,{phone=false,path='?plain',noGL=false}={}) {
  const server=await start();
  t.after(()=>{server.closeAllConnections();server.close();});
  const browser=await require(driver).chromium.launch({executablePath,headless:true,
    args:['--enable-unsafe-swiftshader','--disable-background-networking']});
  t.after(()=>browser.close());
  const base='http://127.0.0.1:'+server.address().port;
  const page=await browser.newPage({viewport:phone?{width:390,height:844}:{width:1280,height:800},
    isMobile:phone,hasTouch:phone,deviceScaleFactor:phone?2:1,serviceWorkers:'block'});
  page.setDefaultTimeout(25000);
  const errors=[],requests=[];
  await page.route('**/*',route=>{
    const url=route.request().url();
    if(!url.startsWith(base+'/')) {errors.push('External request '+url);return route.abort();}
    requests.push(new URL(url).pathname);
    return route.continue();
  });
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('console',m=>{if(/GL_INVALID|THREE.WebGLProgram:|Content Security Policy/.test(m.text()))errors.push(m.text());});
  if(noGL)await page.addInitScript(()=>{
    const getContext=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(name,...args){return name==='webgl2'?null:getContext.call(this,name,...args);};
  });
  await page.goto(base+'/'+path+'#map');
  await page.waitForFunction(()=>mapViewInitialized && document.querySelector('#map [data-orbit="cube"]'));
  if(!phone)await page.evaluate(()=>{if(getComputedStyle($('leg')).display!=='none')$('b-leg').click();});
  const clean=()=>{
    assert.deepEqual(errors,[]);
    assert(!requests.some(r=>/firebase|firestore|recon-store|recon-access|recon-bootstrap/.test(r)));
    assert(requests.filter(r=>r.includes('/recon/')).every(r=>r.startsWith('/assets/recon/v14/r-1c2.')));
  };
  return {page,requests,clean};
}
const mode=(page,id,action='cube')=>page.locator('#'+id+' [data-orbit="'+action+'"]').click();
const state=(page,id='map')=>page.evaluate(id=>LLAtlas3D.status(id==='map'?map:EM),id);
async function ready(page,id='map',models=false) {
  await page.waitForFunction(([id,models])=>{
    const m=id==='map'?window.map:window.EM, v=m&&window.LLAtlas3D?.status(m);
    return v?.active&&v.lastFrame&&!v.loading&&!v.moving&&(!models||v.buildings>0);
  },[id,models]);
}
async function point(page,id,x,z) {
  return page.evaluate(([id,x,z])=>{
    const m=id==='map'?map:EM;
    const c=m.latLngToContainerPoint([715-z,x]), rect=m.getContainer().getBoundingClientRect();
    return [rect.left+c.x,rect.top+c.y];
  },[id,x,z]);
}
async function drag(page,a,b){
  await page.mouse.move(...a); await page.mouse.down();await page.mouse.move(...b,{steps:8});await page.mouse.up();
}
test('3D / tilted view holds the selected ground point through Q/E, zoom, reset and fallback',opts,async t=>{
  const {page,requests,clean}=await demo(t);
  assert(!requests.some(r=>r.includes('/three-')||r.includes('/blocks/')));
  const saved=await page.evaluate(()=>JSON.stringify(sharedWorldSnapshot()));
  await page.evaluate(()=>LLAtlas3D.demo(map));
  await ready(page,'map',true);
  const first=await state(page);
  assert(first.tiles>0&&first.trees>0&&first.triangles>5000&&first.blocks<18&&first.level===2);
  assert(first.draws<150);
  const hit=await point(page,'map',418,397);
  await page.mouse.click(...hit);
  await page.waitForFunction(()=>Math.abs(LLAtlas3D.status(map).x-418)<.05&&!LLAtlas3D.status(map).moving);
  const selected=await state(page);
  await page.keyboard.press('q');await ready(page);
  const rotated=await state(page);
  assert.equal(rotated.yaw,selected.yaw-20);
  await page.keyboard.press('e');await ready(page);
  await page.mouse.wheel(0,-530);
  await page.waitForFunction(()=>map.getZoom()>5.7&&!LLAtlas3D.status(map).moving);
  const close=await state(page);
  assert.equal(close.yaw,first.yaw);
  assert.equal(close.x,selected.x);assert.equal(close.z,selected.z);
  await mode(page,'map','top');await ready(page);
  assert.equal((await state(page)).tilt,0);
  await mode(page,'map','north');await ready(page);
  await page.evaluate(()=>map.setView([715-332,468],4.7));
  await page.waitForFunction(()=>Math.abs(map.getCenter().lng-468)<1e-6);
  await page.locator('#map .pin-caption').filter({hasText:'Чернолесск'}).locator('..').click();
  await page.locator('#map .leaflet-popup').waitFor();
  await page.evaluate(()=>map.closePopup());
  await mode(page,'map','fit'); await ready(page);
  assert((await state(page)).buildings===0);
  await mode(page,'map');
  assert.deepEqual(await page.evaluate(()=>[map.getMaxZoom(),map.options.zoomSnap,map.dragging.enabled(),
    map.scrollWheelZoom.enabled(),!!document.querySelector('.dei-gl'),map.latLngToLayerPoint===L.Map.prototype.latLngToLayerPoint]),[4,.25,true,true,false,true]);
  assert.equal(await page.evaluate(()=>JSON.stringify(sharedWorldSnapshot())),saved);
  clean();
});
test('3D / original editor, dragged point and polygon, undo, draft reload, local persistence',opts,async t=>{
  const {page,clean}=await demo(t);
  await page.evaluate(()=>location.hash='editor');
  await page.waitForFunction(()=>window.EM?._loaded&&$('emap').clientWidth);
  await page.evaluate(()=>EM.setView([715-397,415],4,{animate:false,reset:true}));
  await mode(page,'emap');
  await ready(page,'emap',true);
  await page.keyboard.press('e');await ready(page,'emap');
  assert.equal(await page.evaluate(()=>TOOL),'sel');
  assert.equal((await state(page,'emap')).yaw,20);
  await page.evaluate(()=>setT('pt'));
  await page.mouse.click(...await point(page,'emap',413,394));
  const pin=await page.evaluate(()=>D.pts.at(-1));
  assert.deepEqual([pin.x,pin.y],[413,394]);
  assert.equal(await page.evaluate(()=>D.pts.length),2);
  await page.evaluate(()=>setT('sel'));
  await drag(page,await point(page,'emap',413,394),await point(page,'emap',419,395));
  const moved=await page.evaluate(()=>D.pts.at(-1));
  assert.deepEqual([moved.id,moved.x,moved.y],[pin.id,419,395]);
  await page.evaluate(()=>{ ZT='terr';setT('zone'); });
  const outline=[[403,394],[413,389],[417,403],[406,404]];
  for(const [x,z] of outline)await page.mouse.click(...await point(page,'emap',x,z));
  await page.evaluate(()=>{fin();setT('sel');});
  const zone=await page.evaluate(()=>D.zones.at(-1));
  assert.equal(zone.t,'terr');assert.deepEqual(zone.pts,outline);
  await drag(page,await point(page,'emap',403,394),await point(page,'emap',405,392));
  assert.deepEqual(await page.evaluate(()=>D.zones.at(-1).pts[0]),[405,392]);
  await page.evaluate(()=>undo());assert.deepEqual(await page.evaluate(()=>D.zones.at(-1).pts[0]),[403,394]);
  await page.evaluate(()=>redo());
  const snapshot=await page.evaluate(()=>snap());
  await mode(page,'emap','top');await ready(page,'emap');
  assert.equal(await page.evaluate(()=>snap()),snapshot);
  await mode(page,'emap');
  assert.equal(await page.evaluate(()=>snap()),snapshot);
  await page.reload();
  await page.waitForFunction(()=>window.EM?._loaded&&$('emap').clientWidth);
  assert.equal(await page.evaluate(()=>snap()),snapshot);
  const result=await page.evaluate(async()=>({ok:await publishMapDraft(),dirty:mapDraftDirty,ready:worldSyncReady,active:mapDraftActive,status:$('save-toast').textContent}));
  assert(result.ok,JSON.stringify(result));
  await page.reload();
  await page.waitForFunction(()=>window.EM?._loaded&&$('emap').clientWidth);
  assert.equal(await page.evaluate(()=>snap()),snapshot);
  assert.equal(await page.evaluate(()=>D.zones.at(-1).id),zone.id);
  assert.equal(await page.evaluate(()=>mapDraftDirty),false);
  clean();
});
test('3D / live audience, preview A and B, delayed revocation and account switch',opts,async t=>{
  const {page,requests,clean}=await demo(t);
  await page.evaluate(()=>map.setView([752,400],2,{animate:false,reset:true}));
  await mode(page,'map');
  await ready(page);
  const known='#map img.recon-terrain',mark='#map .pin-caption';
  const fog=async name=>{
    assert.equal(await page.locator('#map .recon-terrain,#map .map-zoom-private').count(),0,name);
    assert.equal(await page.locator(mark).filter({hasText:'Учебный сектор'}).count(),0,name);
    assert.equal(await page.locator('#map mask[id^="recon-mask-"] image').getAttribute('width'),'1600');
    assert(await page.locator('#map .recon-mist').isVisible());
  };
  async function perspective(id) {
    await page.locator('#map-player-preview summary').click();
    await page.waitForFunction(()=>!$('map-preview-player').disabled);
    await page.selectOption('#map-preview-player',id);
    await page.waitForFunction(id=>LLMapPreview.uid()===id,id);
  }
  await page.waitForSelector(known,{state:'attached'});
  await perspective('b');await fog('B');
  await perspective('a');await page.waitForSelector(known,{state:'attached'});
  assert.equal(await page.locator(mark).filter({hasText:'Учебный сектор'}).count(),1);
  assert.equal(await page.locator(mark).filter({hasText:'Метка А'}).count(),1);
  const gate=Promise.withResolvers(),entered=Promise.withResolvers();
  await page.route(/\/r-1c2\.[0-3]\.bin$/,async r=>{
    entered.resolve();await gate.promise;await r.continue().catch(()=>{});
  });
  t.after(()=>gate.resolve());
  await page.evaluate(()=>map.setView([755,400],4.7));
  await entered.promise;
  await perspective('b');gate.resolve();
  await fog('revoked during load');
  assert.equal(await page.locator(mark).filter({hasText:'Метка А'}).count(),0);
  await page.keyboard.press('q');await ready(page);
  await fog('rotation');
  assert.equal((await state(page)).buildings,0);
  assert.equal((await state(page)).trees,0);
  await page.selectOption('#demo-role','a');
  await page.waitForSelector('#map img.map-zoom-private',{state:'attached'});
  await page.selectOption('#demo-role','guest');
  await fog('logout');
  await mode(page,'map');
  assert.equal(await page.locator('#map mask[id^="recon-mask-"] image').getAttribute('width'),'1');
  assert(!requests.some(r=>/\/blocks\/-/.test(r)));
  clean();
});

test('3D / two-finger pinch and swipes on a touch viewport, retained detail and exit',opts,async t=>{
  const {page,clean}=await demo(t,{phone:true,path:''});
  await ready(page,'map',true);
  const rect=await page.locator('#map').boundingBox();
  const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
  const cdp=await page.context().newCDPSession(page);
  const touch=async (type,coords)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:coords.map(([x,y],id)=>({x,y,id}))});
  const first=await state(page);
  await touch('touchStart',[[x-44,y],[x+44,y]]);
  for(let d=60;d<=96;d+=12)await touch('touchMove',[[x-d,y],[x+d,y]]);
  await touch('touchEnd',[]);
  await page.waitForFunction(z=>LLAtlas3D.status(map).zoom>z+.85,first.zoom);
  const pinched=await state(page);
  assert(Math.hypot(pinched.x-first.x,pinched.z-first.z)<.03);
  for(const s of [-1,1]) {
    await touch('touchStart',[[x,y]]);
    for(let d=18;d<=126;d+=18)await touch('touchMove',[[x+d*s,y]]);
    await touch('touchEnd',[]);
    await ready(page,'map',true);
    assert((await state(page)).tiles>0);
  }
  const last=await state(page);
  assert(Math.hypot(last.x-pinched.x,last.z-pinched.z)<.06);
  await page.locator('#map [data-orbit=right]').tap();
  await page.waitForFunction(yaw=>LLAtlas3D.status(map).yaw!==yaw,first.yaw,{timeout:5000});await ready(page);
  assert((await state(page)).yaw!==first.yaw);
  await mode(page,'map');
  assert(await page.evaluate(()=>map.touchZoom.enabled()));
  clean();
});
test('3D / WebGL2 unavailable, original rendering and controls stay usable',opts,async t=>{
  const {page,clean}=await demo(t,{noGL:true});
  await mode(page,'map');
  await page.locator('#map .dei-tip').waitFor();
  assert(await page.evaluate(()=>map.dragging.enabled()&&!document.querySelector('.dei-gl')&&map.getMaxZoom()===4));
  clean();
});
