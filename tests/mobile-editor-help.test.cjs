'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {readFile}=require('node:fs/promises');
const {join,extname}=require('node:path');
const executablePath=process.env.LL_CHROMIUM_PATH;
const playwright=process.env.LL_PLAYWRIGHT_PATH;
const leaflet=process.env.LL_LEAFLET_PATH;
const app='http://last-light.test';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aCHcAAAAASUVORK5CYII=','base64');
const types={'.html':'text/html;charset=utf-8','.css':'text/css;charset=utf-8','.js':'application/javascript;charset=utf-8'};
test('map editor help is optional on touch screens and drawing controls remain usable', {skip:!executablePath||!playwright||!leaflet,timeout:35000}, async t=>{
  const {chromium}=require(playwright);
  const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(()=>browser.close());
  for(const viewport of [{width:360,height:800},{width:667,height:375},{width:1024,height:800}]){
    const mobile=viewport.width<=700;
    const page=await browser.newPage({viewport,hasTouch:mobile});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(4500);
    await page.route('**/*',async r=>{
      const url=new URL(r.request().url()),path=url.pathname;
      if(url.hostname==='cdnjs.cloudflare.com'&&path.endsWith('/leaflet.js'))return r.fulfill({path:join(leaflet,'leaflet.js'),contentType:'application/javascript'});
      if(url.origin!==app)return r.abort();
      if(/firebase-(auth|config)\.js$/.test(path))return r.fulfill({body:'',contentType:'application/javascript'});
      if(path.startsWith('/assets/')||path.endsWith('.ico'))return r.fulfill({body:png,contentType:'image/png'});
      const file=path.endsWith('/')?path+'index.html':path;
      try{return r.fulfill({body:await readFile(join(__dirname,'..',file)),contentType:types[extname(file)]})}
      catch{return r.fulfill({status:404})}
    });
    await page.goto(app+'/');
    const frame=page.frameLocator('#app');
    await frame.locator('#v-map.on #map').waitFor();
    const inside=page.frames().find(f=>f.url().includes('app.html'));
    await inside.evaluate(()=>{LLAuthState.user={uid:'specimen'};LLAuthState.profile={role:'owner'};location.hash='#editor'});
    await frame.locator('#v-editor.on #emap .leaflet-map-pane').waitFor({state:'attached'});
    const panel=frame.locator('#einsp'),toggle=frame.locator('#editor-panel-toggle'),tooltip=frame.locator('#ehint');
    if(!mobile){
      assert.equal(await panel.isVisible(),true);
      assert.equal(await tooltip.isVisible(),true);
      assert.equal(await toggle.isVisible(),false);
      assert.equal(await frame.locator('#emap .leaflet-control-zoom-in').isVisible(),true);
    }else{
      const zoom=frame.locator('#emap .leaflet-control-zoom-in');
      assert.equal(await panel.isVisible(),false);
      assert.equal(await zoom.isVisible(),true);
      assert.equal(await tooltip.isVisible(),false);
      assert.equal(await toggle.textContent(),'Подсказка');
      await toggle.tap();
      assert.equal(await toggle.getAttribute('aria-expanded'),'true');
      assert.match(await panel.locator('.editor-touch-hint').innerText(),/Нажмите на объект/);
      const rect=await panel.boundingBox();
      assert.ok(rect.height<viewport.height*.4);
      assert.equal(await zoom.isVisible(),false);
      assert.ok(rect.width>viewport.width-20);
      await toggle.tap();
      assert.equal(await panel.isVisible(),false);
      assert.equal(await zoom.isVisible(),true);
      const pointTool=frame.locator('[data-t=pt]');
      await pointTool.tap();
      await toggle.tap();
      const toolColor=panel.locator('#pt-color'),toolCaption=panel.locator('#pt-caption');
      await toolColor.fill('#3c802f');
      await toolCaption.fill('Новая точка');
      await toggle.tap();
      const pointCount=await inside.evaluate(()=>D.pts.length);
      const pointMap=await frame.locator('#emap').boundingBox();
      const pointPosition=await inside.evaluate(()=>{
        const rect=EM.getContainer().getBoundingClientRect();
        for(const y of [.44,.51,.58])for(const x of [.25,.35,.55,.65,.75]){
          const dx=rect.width*x,dy=rect.height*y;
          if(document.elementFromPoint(rect.x+dx,rect.y+dy)?.matches('#emap .leaflet-image-layer'))return [dx,dy];
        }
        throw new Error('No visible map surface for placing an icon');
      });
      await page.touchscreen.tap(pointMap.x+pointPosition[0],pointMap.y+pointPosition[1]);
      await inside.waitForFunction(count=>D.pts.length===count+1,pointCount);
      await toggle.tap();
      const editColor=panel.locator('input[data-ip=c]'),editCaption=panel.locator('input[data-ip=caption]');
      assert.equal(await panel.locator('input[type=color]').count(),1);
      assert.equal(await toolCaption.count(),0);
      assert.equal(await editColor.inputValue(),'#3c802f');
      assert.equal(await editCaption.inputValue(),'Новая точка');
      await editColor.fill('#2050aa');
      await editCaption.fill('Правка');
      const marker=frame.locator('#emap .pin-wrap').filter({hasText:'Правка'});
      await marker.waitFor();
      assert.equal(await marker.locator('.pin').evaluate(el=>el.style.getPropertyValue('--pin-color')),'#2050aa');
      assert.deepEqual(await inside.evaluate(()=>[SO().c,SO().caption,PT_COLOR,PT_CAPTION]),['#2050aa','Правка','#3c802f','Новая точка']);
      await toggle.tap();
      await marker.tap();
      await toggle.tap();
      assert.equal(await panel.locator('input[type=color]').count(),1);
      assert.equal(await editColor.inputValue(),'#2050aa');
      await frame.locator('#save-toast').waitFor({state:'hidden',timeout:8500});
      await pointTool.tap();
      assert.equal(await panel.locator('input[type=color]').count(),1);
      assert.equal(await toolColor.inputValue(),'#3c802f');
      assert.equal(await toolCaption.inputValue(),'Новая точка');
      await toggle.tap();
      await inside.evaluate(()=>{
        D.pts.push({id:'mobile-test',t:'post',n:'Пробный значок',d:'Описание значка',x:640,y:350});
        pick('pts','mobile-test');
      });
      assert.equal(await toggle.textContent(),'Свойства');
      await toggle.tap();
      const description=panel.locator('textarea[data-ip=d]');
      await description.fill('Строка 1\nСтрока 2');
      assert.equal(await description.evaluate(el=>document.activeElement===el),true);
      assert.equal(await zoom.isVisible(),false);
      if(viewport.height===800){
        // Simulate the smaller content viewport presented by an on-screen keyboard.
        await page.setViewportSize({width:viewport.width,height:390});
        assert.equal(await description.evaluate(el=>document.activeElement===el),true);
        assert.equal(await zoom.isVisible(),false);
        await description.press('End');
        await description.press('X');
        assert.equal(await inside.evaluate(()=>D.pts.find(p=>p.id==='mobile-test').d),'Строка 1\nСтрока 2X');
        await page.setViewportSize(viewport);
      }
      await toggle.tap();
      assert.equal(await zoom.isVisible(),true);
      await frame.locator('[data-t=line]').tap();
      assert.equal(await toggle.textContent(),'Настройки');
      assert.equal(await panel.isVisible(),false);
      const finish=frame.locator('#editor-draw-actions [data-ia=fin]');
      assert.equal(await finish.isVisible(),true);
      const map=await frame.locator('#emap').boundingBox();
      const points=await inside.evaluate(()=>{
        const rect=document.querySelector('#emap').getBoundingClientRect();
        const pts=[];
        for(const y of [.37,.44,.51,.58])for(const x of [.25,.35,.55,.65,.75]){
          const dx=rect.width*x,dy=rect.height*y;
          if(document.elementFromPoint(rect.x+dx,rect.y+dy)?.matches('#emap .leaflet-image-layer'))pts.push([dx,dy]);
        }
        const first=pts[0];
        return first?[first,pts.find(([x,y])=>Math.hypot(x-first[0],y-first[1])>60)]:[];
      });
      assert.equal(points.filter(Boolean).length,2);
      await page.touchscreen.tap(map.x+points[0][0],map.y+points[0][1]);
      await inside.waitForFunction(()=>dpts.length===1);
      await page.waitForTimeout(425); // Avoid Leaflet's double-tap gesture.
      await page.touchscreen.tap(map.x+points[1][0],map.y+points[1][1]);
      await inside.waitForFunction(()=>dpts.length===2);
      assert.equal(await inside.evaluate(()=>dpts.length),2);
      const count=await inside.evaluate(()=>D.lines.length);
      await finish.tap();
      assert.equal(await inside.evaluate(()=>D.lines.length),count+1);
      assert.equal(await panel.isVisible(),false);
      await frame.locator('[data-t=sel]').tap();
      assert.equal(await finish.isVisible(),false);
      await toggle.tap();
      await inside.evaluate(()=>{location.hash='#map'});
      await frame.locator('#v-map.on').waitFor();
      await inside.evaluate(()=>{location.hash='#editor'});
      await frame.locator('#v-editor.on').waitFor();
      assert.equal(await panel.isVisible(),false);
    }
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
