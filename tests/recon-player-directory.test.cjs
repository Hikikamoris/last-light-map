'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { join } = require('node:path');
const executablePath = process.env.LL_CHROMIUM_PATH;
const playwright = process.env.LL_PLAYWRIGHT_PATH;

test('Разведка K7 finds older active players, explains observers and only saves the chosen recipient',
  { skip: !executablePath || !playwright, timeout: 15000 }, async t => {
  const { chromium } = require(playwright);
  const browser = await chromium.launch({ executablePath, args:['--no-sandbox','--disable-dev-shm-usage'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport:{ width:360,height:800 } });
  await page.setContent('<main>Редактор карты</main>');
  await page.addScriptTag({ content:`
    var LLAuthState={ user:{uid:'test-master'}, profile:{role:'owner'} }, writes=[], loads=[];
    function esc(value){return String(value??'').replace(/[<>&"]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'}[c]));}
    function isMaster(){return LLAuthState.profile?.role==='owner'}
    var observer={role:'player',status:'visitor',id:'observer',displayName:'Новый игрок'};
    var older={role:'player',status:'active',id:'older-active',displayName:'Давний игрок'};
    var failNext=false;
    var LLAuth={
      async listUsers(){loads.push('recent');return [observer];},
      async listMapPreviewPlayers(){loads.push('role');if(failNext){failNext=false;throw new Error('test outage');}return [observer,older];}
    };
    var LLRecon={
      watch(update){update([{id:'r5c8',visibleTo:['prior-reader'],markers:[]}]);return ()=>{};},
      async setAudience(id,selected,before){writes.push({id,selected,before});}
    };
  ` });
  await page.addScriptTag({path:join(__dirname,'..','vendor','leaflet-1.9.4','leaflet.js')});
  await page.addScriptTag({path:join(__dirname,'..','frontier.js')});
  await page.evaluate(()=>{window.dispatchEvent(new Event('ll:recon-ready'));LLFrontier.open({id:'r5c8'});});
  const dialog=page.getByRole('dialog',{name:'Разведка'});
  const names=await dialog.locator('.recon-players').innerText();
  assert.match(names,/Давний игрок/,'eligible older player missing from directory');
  const inactive=dialog.getByRole('checkbox',{name:/Новый игрок/});
  assert.equal(await inactive.isDisabled(),true);
  assert.match(names,/Сначала назначьте отряд/);
  const existing=dialog.getByRole('checkbox',{name:/Ранее открытый доступ/});
  assert.equal(await existing.isChecked(),true);
  assert.deepEqual(await page.evaluate(()=>writes),[]);
  await dialog.getByRole('checkbox',{name:'Давний игрок'}).check();
  await dialog.getByText('Доступ сохранён.',{exact:false}).waitFor();
  assert.deepEqual(await page.evaluate(()=>writes),[{id:'r5c8',selected:['older-active','prior-reader'],before:['prior-reader']}]);
  await page.evaluate(()=>{failNext=true;LLFrontier.open({id:'r5c8'});});
  const retry=dialog.getByRole('button',{name:'Повторить загрузку списка'});
  await retry.click();
  await dialog.getByRole('checkbox',{name:'Давний игрок'}).waitFor();
  assert.deepEqual(await page.evaluate(()=>loads),['role','role','role']);
  assert.equal(await page.evaluate(()=>writes.length),1);
});

test('Разведка updates open K7 access from another tab without clearing a marker draft',
  { skip: !executablePath || !playwright, timeout: 15000 }, async t => {
  const { chromium } = require(playwright);
  const browser = await chromium.launch({ executablePath, args:['--no-sandbox','--disable-dev-shm-usage'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport:{ width:360,height:800 } });
  await page.setContent('<main>Редактор карты</main>');
  await page.addScriptTag({ content:`
    var LLAuthState={user:{uid:'test-master'},profile:{role:'owner'}}, stream, writes=[], rejectSave, resolveSave, loads=0;
    function esc(value){return String(value??'');}
    function isMaster(){return true;}
    var LLAuth={async listMapPreviewPlayers(){loads++;return ['Альфа','Бета','Гамма'].map((displayName,i)=>({displayName,id:'p'+i,role:'player',status:'active'}));}};
    function publish(visibleTo){stream([{id:'r5c8',visibleTo,markers:[]}]);}
    var LLRecon={
      watch(update){stream=update;publish([]);return ()=>{};},
      setAudience(id,selected,before){writes.push({id,selected,before});return new Promise((ok,fail)=>{resolveSave=ok;rejectSave=fail;});}
    };
  ` });
  await page.addScriptTag({path:join(__dirname,'..','vendor','leaflet-1.9.4','leaflet.js')});
  await page.addScriptTag({path:join(__dirname,'..','frontier.js')});
  await page.evaluate(()=>{window.dispatchEvent(new Event('ll:recon-ready'));LLFrontier.open({id:'r5c8'},{lng:1330,lat:-55});});
  const box=page.getByRole('dialog',{name:'Разведка'});
  const check=(name)=>box.getByRole('checkbox',{name});
  await box.getByLabel('Название метки').fill('Наблюдательный пост');
  await box.getByLabel('Описание').fill('Несохранённый черновик');
  await check('Альфа').focus();
  await page.evaluate(()=>publish(['p0']));
  assert.equal(await check('Альфа').isChecked(),true,'the already-open panel did not show a newly granted recipient');
  assert.equal(await check('Альфа').evaluate(el=>el===document.activeElement),true);
  assert.deepEqual(await page.evaluate(()=>writes),[],'a remote update must not trigger another write');
  await check('Гамма').check();
  await page.evaluate(()=>{publish(['p1']);rejectSave(Error('Другой мастер уже изменил доступ. Откройте сектор ещё раз.'));});
  await box.getByText('Доступ изменился в другой вкладке. Список обновлён, повторите выбор.',{exact:true}).waitFor();
  assert.equal(await check('Альфа').isChecked(),false);
  assert.equal(await check('Бета').isChecked(),true);
  assert.equal(await check('Гамма').isChecked(),false);
  await check('Гамма').check();
  await page.evaluate(()=>{publish(['p1','p2']);resolveSave();});
  await box.getByText('Доступ сохранён.',{exact:false}).waitFor();
  assert.deepEqual(await page.evaluate(()=>writes),[
    {id:'r5c8',selected:['p0','p2'],before:['p0']},
    {id:'r5c8',selected:['p1','p2'],before:['p1']},
  ]);
  assert.equal(await box.getByLabel('Название метки').inputValue(),'Наблюдательный пост');
  assert.equal(await box.getByLabel('Описание').inputValue(),'Несохранённый черновик');
  assert.equal(await page.evaluate(()=>loads),1);
});
