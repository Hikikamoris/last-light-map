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

test('3D / rotated recon editor selects the actual sector, creates a private test pin and transfers visibility',opts,async t=>{
  const {page,clean}=await demo(t);
  await page.evaluate(()=>location.hash='editor');
  await page.waitForFunction(()=>window.EM?._loaded&&$('emap').clientWidth);
  await page.evaluate(()=>{EM.setView([756,400],3.75,{animate:false,reset:true});});
  await mode(page,'emap');await ready(page,'emap');
  await page.keyboard.press('q');await ready(page,'emap');
  const pin=[413.5,-37.5];
  await page.mouse.click(...await point(page,'emap',...pin));
  const dialog=page.locator('.recon-dialog[open]');await dialog.waitFor();
  assert.equal(await dialog.getAttribute('data-id'),'r-1c2');
  await dialog.locator('[data-uid=b]').check();
  await page.waitForFunction(()=>document.querySelector('[data-recon-note]').textContent.includes('сохранён'));
  await dialog.locator('[data-uid=a]').uncheck();
  await page.waitForFunction(()=>!document.querySelector('.recon-dialog form').inert);
  await dialog.locator('[data-title]').fill('Пост у берега');
  await dialog.locator('[data-description]').fill('Учебное описание\nВторой абзац');
  await dialog.locator('[data-add]').click();
  await dialog.waitFor({state:'hidden'});
  const coord=await page.evaluate(()=>{
    let pos;
    EM.eachLayer(l=>{if(l.options?.title==='Пост у берега')pos=[l.getLatLng().lng,715-l.getLatLng().lat];});
    return pos;
  });
  assert(coord&&Math.hypot(coord[0]-pin[0],coord[1]-pin[1])<.2,JSON.stringify(coord));
  await page.evaluate(()=>location.hash='map');
  await page.waitForFunction(()=>$('map').clientWidth);
  await page.evaluate(()=>{map.setView([756,400],3.75,{animate:false,reset:true});});
  await mode(page,'map');await ready(page);
  await page.selectOption('#demo-role','b');
  await page.locator('#map [title="Пост у берега"]').first().waitFor({state:'attached'});
  await page.selectOption('#demo-role','a');
  await page.waitForFunction(()=>!document.querySelector('#map [title="Пост у берега"],#map .recon-terrain,#map .map-zoom-private'));
  await page.mouse.click(...await point(page,'map',...pin));
  assert.match(await page.locator('#map .leaflet-popup-content').innerText(),/не разведана/);
  clean();
});

test('3D / closing the renderer, losing the graphics context and repeating mode changes restore normal 2D controls',opts,async t=>{
  const {page,clean}=await demo(t);
  const initial=await page.evaluate(()=>[map.getMinZoom(),map.getMaxZoom(),map.options.zoomSnap,!!map.options.maxBounds,JSON.stringify(sharedWorldSnapshot())]);
  for(let i=0;i<3;i++) {
    await mode(page,'map');await ready(page);
    assert.equal(await page.locator('#map canvas.dei-gl').count(),1);
    if(i===1){
      await page.evaluate(()=>{
        const canvas=document.querySelector('#map .dei-gl');
        canvas.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext();
      });
      await page.waitForFunction(()=>!LLAtlas3D.status(map).active);
    }else await mode(page,'map');
    const result=await page.evaluate(()=>[map.getMinZoom(),map.getMaxZoom(),map.options.zoomSnap,!!map.options.maxBounds,JSON.stringify(sharedWorldSnapshot())]);
    assert.deepEqual(result,initial);
    assert.equal(await page.locator('#map .dei-gl,#map .dei-weather,#map .dei-raster,#map .dei-focal').count(),0);
    assert(await page.evaluate(()=>map.dragging.enabled()&&map.scrollWheelZoom.enabled()&&map.keyboard.enabled()));
  }
  clean();
});

test('3D / narrow phone fits all corners, can revisit surveyed locations and change tilt without recentering',opts,async t=>{
  const {page,clean}=await demo(t,{phone:true,path:''});
  await ready(page,'map',true);
  for(const [width,height] of [[320,680],[390,844],[844,390]]) {
    await page.setViewportSize({width,height});
    await page.waitForFunction(w=>$('map').clientWidth===w,width);
    await page.locator('#map [data-orbit=fit]').tap();
    await page.waitForFunction(()=>LLAtlas3D.status(map).tilt===0&&Math.abs(map.getZoom()-Math.log2(Math.min($('map').clientWidth/1600,$('map').clientHeight/1001)*.96))<1e-6);
    await ready(page);
    const ok=await page.evaluate(()=>{
      const r=$('map').getBoundingClientRect();
      const bounds=LLFrontier.bounds;
      const corners=[bounds.getSouthEast(),bounds.getNorthWest()].map(a=>map.latLngToContainerPoint(a));
      const row=$('map').querySelector('.dei-actions');
      return {actual:corners,w:r.width,h:r.height,zoom:map.getZoom(),min:map.getMinZoom(),corners:corners.every(q=>q.x>=0&&q.x<=r.width&&q.y>=0&&q.y<=r.height),overflow:row.scrollWidth-row.clientWidth};
    });
    assert(ok.corners,JSON.stringify([width,ok]));
    assert(ok.overflow<=1,JSON.stringify([width,ok]));
  }
  await page.setViewportSize({width:390,height:844});
  await page.locator('#map [data-orbit=info]').tap();
  await page.locator('#map [data-viewpoint="rural"]').tap();
  await ready(page,'map',true);
  const village=await state(page);
  assert.equal(village.x,1058);
  await page.locator('#map [data-orbit=info]').tap();
  await page.locator('#map .dei-angle input').evaluate(el=>{el.value='61';el.dispatchEvent(new Event('input',{bubbles:true}));});
  await page.waitForFunction(()=>LLAtlas3D.status(map).tilt===61);
  const tilted=await state(page);
  assert.deepEqual([tilted.x,tilted.z,tilted.zoom],[village.x,village.z,village.zoom]);
  await mode(page,'map');
  assert.equal(await page.evaluate(()=>map.getMinZoom()),-1.5);
  clean();
});