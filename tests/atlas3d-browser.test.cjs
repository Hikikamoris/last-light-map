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
  if(path!=='?default')await page.addInitScript(()=>{window.__atlasCompare=true;});
  await page.goto(base+'/'+path+'#map');
  await page.waitForFunction(()=>mapViewInitialized && document.querySelector('#map .dei-dock'));
  if(!phone)await page.evaluate(()=>{if(getComputedStyle($('leg')).display!=='none')$('b-leg').click();});
  const clean=()=>{
    assert.deepEqual(errors,[]);
    assert(!requests.some(r=>/firebase|firestore|recon-store|recon-access|recon-bootstrap/.test(r)));
    assert(requests.filter(r=>r.includes('/recon/')).every(r=>r=== '/assets/recon/atlas1/r-1c2.bin'||r.startsWith('/assets/recon/v14/r-1c2.')));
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
for(const phone of [false,true])test('3D only / map and editor '+(phone?'touch':'desktop'),opts,async t=>{
  const {page,clean,requests}=await demo(t,{path:'?default',phone});
  for(const id of ['map','emap']){
    if(id==='emap')await page.evaluate(()=>location.hash='editor');
    await ready(page,id);
    assert.equal(await page.locator('#'+id+' [data-orbit=cube]').count(),0);
    assert.equal(await page.locator('#'+id+' .dei-actions').isVisible(),!phone);
    await page.evaluate(id=>(id==='map'?map:EM).setView([715-397,415],5),id);
    await ready(page,id,true);
    assert((await state(page,id)).tiles>0);
  }
  assert(!requests.some(r=>r.includes('/assets/maps/')));
  clean();
});
test('3D only / WebGL failure offers a retry without a flat map',opts,async t=>{
  const {page,clean}=await demo(t,{path:'?default',phone:true,noGL:true});
  await page.locator('#map .dei-retry').waitFor();
  assert.equal(await page.locator('#map .leaflet-map-pane').isVisible(),false);
  clean();
});
test('3D / mobile city pan reuses the public buffer without drifting or exposing edges',opts,async t=>{
  const {page,clean}=await demo(t,{phone:true,path:''});
  await ready(page,'map',true);
  await page.waitForTimeout(500);
  const check=await page.evaluate(async()=>{
    const v=LLAtlas3D.status(map), ll=[715-v.z,v.x];
    let drift=0,gap=0;
    for(let i=0;i<25;i++){
      const dx=78*Math.sin(i*Math.PI/12);
      map.setView([715-v.z,v.x+dx/2**v.zoom],v.zoom);
      await new Promise(requestAnimationFrame);
      const r=$('map').getBoundingClientRect(), c=document.querySelector('#map canvas.dei-gl').getBoundingClientRect();
      const m=map.latLngToContainerPoint(ll);
      drift=Math.max(drift,Math.abs(c.x+c.width/2-r.x-m.x),Math.abs(c.y+c.height/2-r.y-m.y));
      gap=Math.max(gap,c.left-r.left,c.top-r.top,r.right-c.right,r.bottom-c.bottom);
    }
    const a=LLAtlas3D.status(map);
    return {drift,gap,reused:a.reused-v.reused,paint:a.rendered-v.rendered};
  });
  assert(check.drift<.15&&check.gap<.15&&check.reused>=18&&check.paint<=6,JSON.stringify(check));
  await mode(page,'map');
  assert.equal(await page.locator('#map .dei-public-source,#map .dei-gl').count(),0);
  clean();
});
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
test('3D only / surveyed meshes replace private pictures and revoke on preview or logout',opts,async t=>{
  const {page,clean}=await demo(t,{path:'?default'});
  await ready(page);
  await page.evaluate(()=>map.setView([812,400],5.1));
  const drawn=()=>page.waitForFunction(()=>{
    const v=LLAtlas3D.status(map);
    return v.surveyTiles===1&&v.surveyBuildings===4&&v.surveyTrees>0;
  });
  const concealed=async()=>{
    await page.waitForFunction(()=>LLAtlas3D.status(map).surveyTiles===0);
    const v=await state(page);
    assert.equal(v.surveyBuildings+v.surveyTrees,0);
    assert(await page.locator('#map .recon-mist').isVisible());
  };
  await drawn();
  await page.keyboard.press('e');await ready(page);
  await drawn();
  assert.equal(await page.locator('#map .recon-terrain,#map .map-zoom-private').count(),0);
  await page.locator('#map-player-preview summary').click();
  await page.waitForFunction(()=>!$('map-preview-player').disabled);
  await page.selectOption('#map-preview-player','b');await concealed();
  await page.locator('#map-player-preview summary').click();
  await page.waitForFunction(()=>!$('map-preview-player').disabled);
  await page.selectOption('#map-preview-player','a');await drawn();
  await page.selectOption('#demo-role','guest');await concealed();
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

test('3D / middle orbit stays centred, releases cleanly and retains wheel zoom',opts,async t=>{
  const {page,clean}=await demo(t,{path:''});
  await ready(page,'map',true);
  const first=await state(page),mouse=page.mouse;
  const [x,y]=await point(page,'map',first.x,first.z);
  await mouse.move(x-180,y+60);
  await mouse.down({button:'middle'});
  await mouse.move(x+140,y-30,{steps:14});
  const mid=await state(page);
  assert(Math.abs(mid.yaw-first.yaw-112)<1);
  assert.equal(mid.zoom,first.zoom);
  assert.equal(mid.x,first.x);assert.equal(mid.z,first.z);
  await mouse.up({button:'middle'});
  await mouse.move(x-100,y+50);
  await ready(page);
  assert.equal((await state(page)).yaw,mid.yaw);
  await mouse.wheel(0,-95);
  await page.waitForFunction(z=>LLAtlas3D.status(map).zoom>z,first.zoom);
  await ready(page);
  const after=await state(page);
  assert.equal(after.yaw,mid.yaw);assert.equal(after.x,first.x);assert.equal(after.z,first.z);
  await drag(page,[x-90,y],[x-10,y]);
  const end=await state(page);
  assert.equal(end.yaw,mid.yaw);assert.notEqual(end.x,first.x);
  assert(!await page.locator('#map').evaluate(el=>el.classList.contains('dei-drag')));
  clean();
});
test('3D / two-finger twist with pinch holds its moving ground anchor across 180 degrees',opts,async t=>{
  const {page,clean}=await demo(t,{phone:true,path:''});
  await ready(page,'map',true);
  const rect=await page.locator('#map').boundingBox();
  const x=rect.x+rect.width/2-34,y=rect.y+rect.height/2-62;
  const cdp=await page.context().newCDPSession(page);
  const first=await state(page);
  const ground=await page.evaluate(([x,y])=>{
    const a=map.containerPointToLatLng([x,y]);return [a.lng,715-a.lat];
  },[x-rect.x,y-rect.y]);
  for(let i=0;i<=12;i++){
    const a=(150+i*6)*Math.PI/180,r=48+3*i;
    const touchPoints=[-1,1].map((s,id)=>({x:x+i+s*r*Math.cos(a),y:y+2*i+s*r*Math.sin(a),id}));
    await cdp.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',touchPoints});
    // Chromium may coalesce pointer updates until the next display frame.
    await page.waitForFunction(yaw=>Math.abs(LLAtlas3D.status(map).yaw-yaw)<1,first.yaw+i*6,{timeout:2000});
    const v=await state(page),[px,py]=await point(page,'map',...ground);
    assert(Math.abs(v.yaw-first.yaw-i*6)<1,'angle '+v.yaw);
    assert(Math.hypot(px-x-i,py-y-2*i)<1,'drift at '+i);
    assert(Math.abs(v.zoom-first.zoom-Math.log2(r/48))<.02);
  }
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await ready(page);
  const end=await state(page);
  assert(Math.abs(end.yaw-first.yaw-72)<1);
  assert(end.tiles&&end.buildings);
  clean();
});
test('3D / switching from twist to one finger retains the anchor and restores pan margins',opts,async t=>{
  const {page,clean}=await demo(t,{phone:true,path:''});
  await ready(page,'map',true);
  const check=await page.evaluate(async()=>{
    const host=map.getContainer(),r=host.getBoundingClientRect();
    const pointer=(type,pointerId,x,y)=>host.dispatchEvent(new PointerEvent('pointer'+type,{
      pointerId,pointerType:'touch',clientX:r.left+x,clientY:r.top+y,bubbles:true,cancelable:true
    }));
    const next=()=>new Promise(requestAnimationFrame);
    const snapshot=()=>LLAtlas3D.status(map);
    pointer('down',8,100,230);pointer('down',9,210,230);
    pointer('move',9,190,295);await next();
    const before=snapshot(),anchor=map.containerPointToLatLng([100,230]);
    pointer('up',9,190,295);
    const release=snapshot();
    pointer('move',8,188,270);await next();
    const p=map.latLngToContainerPoint(anchor),pan=snapshot();
    pointer('cancel',8,188,270);pointer('move',8,50,300);
    return {before,release,pan,after:snapshot(),drag:host.classList.contains('dei-drag'),x:p.x,y:p.y};
  });
  for(const key of ['zoom','yaw','x','z']){
    assert.equal(check.before[key],check.release[key]);
    assert.equal(check.pan[key],check.after[key]);
  }
  assert.equal(check.before.yaw,check.pan.yaw);
  assert(!check.drag&&Math.hypot(check.x-188,check.y-270)<.1);
  assert(check.pan.rendered>check.before.rendered);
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

test('3D / unavailable manifest, mismatched district and explicit recovery without reloading',opts,async t=>{
  const {page,clean}=await demo(t);
  let manifests=0,broken=0,allow=false;
  await page.route('**/atlas3d/blocks/index.json*',route=>{
    manifests++;
    if(manifests===1)return route.fulfill({status:503,body:'Unavailable'});
    return route.fallback();
  });
  await page.route('**/atlas3d/blocks/5-5.json*',route=>{
    if(allow)return route.fallback();
    broken++;
    return route.fulfill({json:{id:'3-4',trees:[],buildings:[],streets:[],details:[]}});
  });
  await page.evaluate(()=>LLAtlas3D.demo(map));
  const retry=page.locator('#map .dei-retry');
  await retry.waitFor();
  await page.waitForFunction(()=>LLAtlas3D.status(map).tiles>0);
  // The atlas remains usable through both errors. The retry budget is finite.
  await page.waitForFunction(()=>LLAtlas3D.status(map).missing&&LLAtlas3D.status(map).blocks>0&&!LLAtlas3D.status(map).loading);
  await page.waitForTimeout(4100);
  assert.equal(manifests,2);assert.equal(broken,2);
  assert((await state(page)).active);
  assert(await retry.isVisible());
  allow=true;
  await retry.click();
  await ready(page,'map',true);
  assert(!(await state(page)).missing);
  assert(!(await retry.isVisible()));
  assert((await state(page)).buildings>0);
  clean();
});

test('3D / worker failure while editing preserves the local draft and allows re-entry',opts,async t=>{
  const {page,clean}=await demo(t);
  await page.evaluate(()=>location.hash='editor');
  await page.waitForFunction(()=>window.EM?._loaded&&$('emap').clientWidth);
  await page.evaluate(()=>{EM.setView([715-397,415],4,{animate:false,reset:true});setT('pt');});
  await page.mouse.click(...await point(page,'emap',411,393));
  const snapshot=await page.evaluate(()=>{setT('sel');return snap();});
  assert.equal(await page.evaluate(()=>mapDraftDirty),true);
  await page.route('**/atlas3d/geometry-worker.mjs*',route=>route.abort('failed'),{times:1});
  await mode(page,'emap');
  await page.locator('#emap .dei-tip').waitFor();
  assert.match(await page.locator('#emap .dei-tip').innerText(),/Открыта исходная карта/);
  assert(await page.evaluate(()=>!LLAtlas3D.status(EM).active&&EM.getMaxZoom()===4&&mapDraftDirty));
  assert.equal(await page.evaluate(()=>snap()),snapshot);
  await mode(page,'emap');
  await ready(page,'emap',true);
  assert.equal(await page.evaluate(()=>snap()),snapshot);
  await page.keyboard.press('q');await ready(page,'emap',true);
  await page.evaluate(()=>{document.querySelector('#emap .dei-gl').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext();});
  await page.waitForFunction(()=>!LLAtlas3D.status(EM).active);
  assert.equal(await page.evaluate(()=>snap()),snapshot);
  assert(await page.evaluate(()=>mapDraftDirty&&EM.scrollWheelZoom.enabled()));
  clean();
});

test('3D / custom squad border, route, saved object identity and a round trip through both maps',opts,async t=>{
  const {page,clean}=await demo(t);
  const squad={id:'qa-unit-832',n:'Учебный отряд',reg:'approved',x:408,y:397,territoryRadius:60,c:'#3dabb5',extra:{v:'keep'}};
  await page.evaluate(s=>{
    D.squads.push(s);save();drawMap();
    location.hash='editor';
  },squad);
  await page.waitForFunction(()=>window.EM?._loaded&&$('emap').clientWidth);
  await page.evaluate(()=>{
    EM.setView([715-397,468],4,{animate:false,reset:true});
    openSquadTerritory('qa-unit-832');
  });
  await mode(page,'emap');await ready(page,'emap',true);
  await page.keyboard.press('q');await ready(page,'emap');
  const before=await page.evaluate(()=>D.zones.at(-1));
  assert.equal(before.squadId,squad.id);assert.equal(before.pts.length,8);
  assert.deepEqual(before.pts[0],[468,397]);
  await drag(page,await point(page,'emap',468,397),await point(page,'emap',472,400));
  const after=await page.evaluate(()=>D.zones.at(-1));
  assert.deepEqual(after.pts[0],[472,400]);assert.equal(after.id,before.id);
  assert.equal(after.squadId,squad.id);assert.deepEqual(after.pts.slice(1),before.pts.slice(1));
  const route=[[461,391],[474,393],[475,399]];
  await page.evaluate(()=>{LT='route';setT('line');});
  for(const [x,z] of route)await page.mouse.click(...await point(page,'emap',x,z));
  await page.evaluate(()=>{fin();setT('sel');});
  assert.deepEqual(await page.evaluate(()=>D.lines.at(-1).pts),route);
  await drag(page,await point(page,'emap',474,393),await point(page,'emap',477,392));
  assert.deepEqual(await page.evaluate(()=>D.lines.at(-1).pts[1]),[477,392]);
  const draft=await page.evaluate(()=>snap());
  assert(await page.evaluate(()=>publishMapDraft()));
  await page.evaluate(()=>location.hash='map');
  await page.waitForFunction(()=>$('map').clientWidth);
  await page.evaluate(()=>{map.setView([715-397,468],4,{animate:false,reset:true});});
  await mode(page,'map');await ready(page,'map',true);
  await page.keyboard.press('e');await ready(page);
  assert.equal(await page.evaluate(()=>snap()),draft);
  const render=await page.evaluate(()=>{
    const z=fx.getLayers().find(l=>l instanceof L.Polygon);
    const v=z.getLatLngs()[0][0];
    const expected=map.latLngToContainerPoint([715-400,472]);
    const actual=z._rings[0][0];
    return {name:z.options.color,err:Math.hypot(expected.x-actual.x,expected.y-actual.y),
      caption:!![...document.querySelectorAll('#map .ml')].find(el=>el.textContent==='Учебный отряд'),
      duplicate:terr.getLayers().length,ll:[v.lng,715-v.lat],metadata:D.squads[0].extra};
  });
  assert.deepEqual(render,{name:squad.c,err:0,caption:true,duplicate:0,ll:[472,400],metadata:squad.extra});
  await page.evaluate(()=>location.hash='editor');
  await page.waitForFunction(()=>$('emap').clientWidth);
  await ready(page,'emap',true);
  assert.equal(await page.evaluate(()=>snap()),draft);
  assert.equal((await state(page,'emap')).yaw,-20);
  assert.equal(await page.locator('#emap .dei-gl').count(),1);
  await page.selectOption('#demo-role','b');
  await page.waitForFunction(()=>!isMaster()&&currentView==='map');
  await ready(page,'map');
  await page.keyboard.press('q');await ready(page);
  assert.equal((await state(page)).yaw,0);
  assert.equal(await page.locator('#map .recon-terrain,#map .map-zoom-private').count(),0);
  assert.equal(await page.evaluate(()=>snap()),draft);
  clean();
});

test('3D / adding a border vertex on a hillside hits the visible edge and leaves the saved ring intact',opts,async t=>{
  const {page,clean}=await demo(t);
  await page.evaluate(()=>location.hash='editor');
  await page.waitForFunction(()=>window.EM?._loaded&&$('emap').clientWidth);
  const target=await page.evaluate(async()=>{
    const {Ground}=await import('./atlas3d/projection.mjs');
    const g=await Ground.publicAtlas();
    let x,z,best=0;
    for(let i=84;i<1190;i+=36)for(let j=76;j<657;j+=27){
      const offset=Math.abs(g.height(i,j)-(g.height(i-68,j)+g.height(i+68,j))*.5);
      if(offset>best){best=offset;x=i;z=j;}
    }
    const pts=[[x-68,z],[x+68,z],[x+68,z+41],[x-68,z+41]];
    EM.setView([715-z,x],4,{animate:false,reset:true});
    const zone={id:'qa-hill',t:'terr',pts,c:'#ea7733',txt:'Проверка склона',fo:.16};
    D.zones.push(zone);save();setT('sel');pick('zones',zone.id);refresh();
    return {x,z,pts,best};
  });
  assert(target.best>1);
  await mode(page,'emap');await ready(page,'emap');
  await page.evaluate(()=>{EM.setZoom(5.5);});
  await ready(page,'emap');await page.keyboard.press('e');await ready(page,'emap');
  const before=await page.evaluate(({x,z})=>{
    const line=EG.getLayers().find(l=>l instanceof L.Polygon);
    const ll=L.latLng(715-z,x);
    const pts=D.zones.at(-1).pts;
    const A=EM.latLngToContainerPoint(toLL(pts[0])), B=EM.latLngToContainerPoint(toLL(pts[1]));
    const hit=EM.latLngToContainerPoint(ll);
    VACT='add';
    return {count:line._rings[0].length,saved:pts.length,dist:pathDist(ll,pts,true),near:nearZoneOutline(x,z,pts),
      difference:Math.abs(hit.y-(A.y+B.y)*.5),stroke:line._containsPoint(hit)};
  },target);
  assert(before.count>4&&before.saved===4&&before.dist<1e-5&&before.near&&before.stroke&&before.difference>25,JSON.stringify(before));
  await page.mouse.click(...await point(page,'emap',target.x,target.z));
  const result=await page.evaluate(()=>D.zones.at(-1));
  assert.deepEqual(result.pts,[target.pts[0],[target.x,target.z],...target.pts.slice(1)]);
  assert.equal(result.id,'qa-hill');
  await mode(page,'emap');
  assert(await page.evaluate(()=>!EM.deiNearestEdge&&EG.getLayers().find(l=>l instanceof L.Polygon)._rings[0].length===5));
  clean();
});

test('3D / initial mobile pan cannot outlive the camera, marker focus holds on odd height and resize',opts,async t=>{
  const {page,clean}=await demo(t,{phone:true});
  await page.evaluate(async()=>{
    map.panBy([98,92],{animate:true,duration:1.55});
    await LLAtlas3D.demo(map);
  });
  await ready(page,'map',true);
  await page.waitForTimeout(1620);
  async function check() {
    const diff=await page.evaluate(()=>{
      const view=LLAtlas3D.status(map),c=map.getCenter();
      const pane=$('map').getBoundingClientRect();
      const canvas=document.querySelector('#map canvas.dei-gl').getBoundingClientRect();
      const pos=map.latLngToContainerPoint([715-view.z,view.x]);
      const role=$('demo-role').getBoundingClientRect(),bell=$('bell').getBoundingClientRect();
      return {delta:Math.max(Math.abs(c.lng-view.x),Math.abs(c.lat+view.z-715),
        // The WebGL surface extends beyond the viewport by a symmetric guard band.
        Math.abs(pane.x+pane.width/2-canvas.x-canvas.width/2),
        Math.abs(pane.y+pane.height/2-canvas.y-canvas.height/2),
        pane.width-canvas.width,pane.height-canvas.height,
        Math.abs(pos.x-pane.width/2),Math.abs(pos.y-pane.height/2)),
        covered:bell.right>role.left&&role.right>bell.left&&role.bottom>bell.top&&bell.bottom>role.top,
        roleWidth:role.width,offset:map._getMapPanePos()};
    });
    assert(diff.delta<.01&&!diff.covered&&diff.roleWidth>60,JSON.stringify(diff));
  }
  await check();
  await page.evaluate(()=>{map.setView([715-332,465],4.3);});
  await ready(page);
  await page.locator('#map .pin-caption').filter({hasText:'Чернолесск'}).locator('..').tap();
  await page.locator('#map .dei-focus-point').tap();
  await ready(page);
  await page.locator('#map [data-orbit="right"]').tap();await ready(page);
  const marker=await state(page);
  assert.deepEqual([marker.x,marker.z,marker.yaw],[468,332,-4]);
  for(const [width,height] of [[320,681],[844,391],[390,844]]){
    await page.setViewportSize({width,height});
    await page.waitForFunction(w=>$('map').clientWidth===w&&document.querySelector('#map canvas.dei-gl').clientWidth>=w&&
      document.querySelector('#map canvas.dei-weather').clientWidth===w,width);
    await ready(page);await check();
  }
  await mode(page,'map');
  assert.equal(await page.locator('#map .dei-focus-point').count(),0);
  clean();
});

test('3D / real mobile edit tools place and move a marker on a rotated map, then create a zone using touch',opts,async t=>{
  const {page,clean}=await demo(t,{phone:true});
  await page.evaluate(()=>location.hash='editor');
  await page.waitForFunction(()=>window.EM?._loaded&&$('emap').clientWidth);
  await page.evaluate(()=>EM.setView([715-397,415],4,{animate:false,reset:true}));
  const tap=selector=>page.locator(selector).tap({timeout:8000});
  await tap('#emap [data-orbit="cube"]');await ready(page,'emap',true);
  await tap('#emap [data-orbit="right"]');await ready(page,'emap');
  assert.equal((await state(page,'emap')).yaw,20);
  await tap('#etools [data-t="pt"]');
  await page.touchscreen.tap(...await point(page,'emap',413,394));
  const pin=await page.evaluate(()=>D.pts.at(-1));
  assert.deepEqual([pin.x,pin.y],[413,394]);
  await tap('#editor-panel-toggle');
  assert.equal(await page.locator('#emap .dei-dock').isVisible(),false);
  await page.locator('#einsp [data-ip="n"]').fill('Условный пост');
  await page.locator('#einsp [data-ip="n"]').blur();
  await tap('#editor-panel-toggle');
  await tap('#etools [data-t="sel"]');
  const cdp=await page.context().newCDPSession(page);
  const a=await point(page,'emap',413,394),b=await point(page,'emap',420,395);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:a[0],y:a[1],id:1}]});
  for(let i=1;i<=9;i++){
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[
      {x:a[0]+(b[0]-a[0])*i/9,y:a[1]+(b[1]-a[1])*i/9,id:1}]});
  }
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  const moved=await page.evaluate(()=>D.pts.at(-1));
  assert.deepEqual([moved.id,moved.x,moved.y,moved.n],[pin.id,420,395,'Условный пост']);
  await tap('#etools [data-t="zone"]');
  const pts=[[409,395],[416,391],[419,400],[410,403]];
  for(const [x,z] of pts)await page.touchscreen.tap(...await point(page,'emap',x,z));
  await tap('#editor-draw-actions [data-ia="fin"]');
  const zone=await page.evaluate(()=>D.zones.at(-1));
  assert.deepEqual(zone.pts,pts);
  await tap('#emap [data-orbit="left"]');await ready(page,'emap');
  assert.equal((await state(page,'emap')).yaw,0);
  assert.deepEqual(await page.evaluate(()=>D.zones.at(-1)),zone);
  assert.equal(await page.evaluate(()=>D.pts.length),2);
  assert.equal(await page.evaluate(()=>mapDraftDirty),true);
  clean();
});
