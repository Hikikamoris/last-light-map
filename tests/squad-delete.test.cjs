'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {join,extname}=require('node:path');
const {readFileSync}=require('node:fs');
const {readFile}=require('node:fs/promises');
const source=readFileSync(join(__dirname,'..','firebase-auth.js'),'utf8').replace(/^import .*\r?\n/gm,'').split('const config = window.')[0];

test('a master deletes only the selected squad and territory, keeps history, and releases its player atomically',{skip:!process.env.FIRESTORE_EMULATOR_HOST},async()=>{
  const {initializeTestEnvironment}=require('@firebase/rules-unit-testing');
  const {doc,setDoc,getDoc,runTransaction,serverTimestamp}=require('firebase/firestore');
  const rules=readFileSync(join(__dirname,'..','firestore.rules'),'utf8');
  const env=await initializeTestEnvironment({projectId:'demo-last-light-squad-delete',firestore:{rules}});
  const wanted={id:1,n:'Дозор',ownerUid:'player',statsRevision:3,mem:[{n:'Лис'}],r:{food:8}},other={id:2,n:'Мост',npc:1};
  const removed={id:'a',t:'terr',squadId:'1'},kept={id:'b',t:'terr',squadId:2},danger={id:'c',t:'danger',squadId:1};
  const map={lines:[],zones:[removed,kept,danger],labels:[],pts:[]};
  const clock={turn:2,year:1,month:3,day:1,advanceValue:7,advanceUnit:'days'};
  let role='master';
  const client=env.authenticatedContext('master').firestore();
  const api=new Function('window','dbClient','deps',`
    const createReconStore=()=>({api:{}});
    ${source}
    db=dbClient;state.user={uid:'master'};state.profile={role:'master'};
    ({doc,serverTimestamp,runTransaction}=deps);
    return api;
  `)({},client,{doc,serverTimestamp,runTransaction});
  try{
    await env.withSecurityRulesDisabled(async context=>{
      const db=context.firestore();
      for(const [path,value] of [
        ['users/master',{uid:'master',role,status:'active'}],
        ['users/player',{uid:'player',role:'player',status:'active',squadId:'1'}],
        ['applications/player',{applicantUid:'player',status:'approved'}],
        ['orders/old',{authorUid:'player',text:'Прежний приказ'}],
        ['public/gameClock',clock],
        ['public/world',{squads:[wanted,other],mapJson:JSON.stringify(map),version:1}],
      ])await setDoc(doc(db,path),value);
    });
    const beforeHide=await api.setSquadTerritoryVisible(1,false,true);
    assert.deepEqual(beforeHide.squads,[{...wanted,statsRevision:4,territoryHidden:true},other]);
    assert.deepEqual(JSON.parse(beforeHide.mapJson),map);
    await assert.rejects(()=>api.setSquadTerritoryVisible(1,false,true),/Видимость территории уже изменили/);
    await env.withSecurityRulesDisabled(async context=>{
      const db=context.firestore();
      assert.equal((await getDoc(doc(db,'users/player'))).data().squadId,'1');
      assert.equal((await getDoc(doc(db,'public/turnSaves'))).exists(),false);
    });
    const shown=await api.setSquadTerritoryVisible(1,true,false);
    const current=shown.squads[0];
    assert.deepEqual(current,{...wanted,statsRevision:5});
    assert.deepEqual(JSON.parse(shown.mapJson),map);
    await assert.rejects(()=>api.deleteSquad(1,wanted),/Отряд изменился/);
    const out=await api.deleteSquad('1',current);
    assert.deepEqual(out.squads,[other]);
    assert.deepEqual(JSON.parse(out.mapJson).zones,[kept,danger]);
    await assert.rejects(()=>api.deleteSquad(1,wanted),/уже удалён/);
    await env.withSecurityRulesDisabled(async context=>{
      const db=context.firestore(),read=async p=>(await getDoc(doc(db,p))).data();
      assert.equal((await read('users/player')).status,'visitor');
      assert.equal((await read('users/player')).squadId,'');
      assert.equal((await read('applications/player')).status,'approved');
      assert.equal((await read('orders/old')).text,'Прежний приказ');
      const {entries}=await read('public/turnSaves');
      assert.equal(entries.length,1);
      assert.equal(entries[0].kind,'squad-delete');
      assert.deepEqual((await read('public/'+entries[0].id)).before.squads,[current,other]);
    });
    const archive=await api.listTurnSaves();
    const restored=await api.restoreTurnSave(archive.entries[0].id,archive.expectedHash);
    assert.equal(restored.squads[0].npc,1);
    assert.equal(restored.squads[0].ownerUid,undefined);
    assert.deepEqual(JSON.parse(restored.mapJson).zones,[removed,kept,danger]);
  }finally{await env.cleanup();}
});

const chromiumPath=process.env.LL_CHROMIUM_PATH, playwright=process.env.LL_PLAYWRIGHT_PATH;
test('settings from the map and dossier use the same named confirmation and keep dirty map drafts intact',{skip:!chromiumPath||!playwright,timeout:22000},async t=>{
  const {chromium}=require(playwright);
  const browser=await chromium.launch({executablePath:chromiumPath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:360,height:800}});
  const app='http://last-light.test';
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aCHcAAAAASUVORK5CYII=','base64');
  const types={'.html':'text/html;charset=utf-8','.css':'text/css;charset=utf-8','.js':'application/javascript;charset=utf-8'};
  await page.route('**/*',async r=>{
    const url=new URL(r.request().url()),path=url.pathname;
    if(url.origin!==app)return r.abort();
    if(/firebase-(auth|config)\.js$/.test(path))return r.fulfill({body:'',contentType:'application/javascript'});
    if(path.startsWith('/assets/')||path.endsWith('.ico'))return r.fulfill({body:png,contentType:'image/png'});
    const file=path.endsWith('/')?path+'index.html':path;
    try{return r.fulfill({body:await readFile(join(__dirname,'..',file)),contentType:types[extname(file)]})}
    catch{return r.fulfill({status:404})}
  });
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(app+'/');
  const inside=page.frames().find(f=>f.url().includes('app.html'));
  await inside.waitForFunction(()=>typeof LLSquadSettings==='object');
  const f=page.frameLocator('#app');
  await inside.evaluate(()=>{
    LLAuthState.user={uid:'master'};LLAuthState.profile={role:'master'};
    D.squads=[{id:'one',n:'Дозор',x:200,y:200,c:'#aabbcc',lvl:1,r:{}},{id:'two',n:'Мост',x:350,y:250,c:'#bbaa99',lvl:1,r:{}}];
    D.me='one';worldSyncReady=true;worldCloudExists=true;window.deleted=[];
    D.lines=[];D.labels=[];D.pts=[];
    D.zones=[{id:'one-border',t:'terr',squadId:'one',pts:[[190,190],[210,190],[210,210],[190,210]],fo:.2,txt:'Дозор'}];
    window.capturedZone=JSON.stringify(D.zones[0]);window.sharedMockMap=copyMapState(D);
    drawFeat();
    window.LLAuth={listUsers:async()=>[],listApplications:async()=>[],
      async setSquadTerritoryVisible(id,visible){
        return {squads:D.squads.map(s=>s.id!==id?s:{...s,territoryHidden:!visible}),map:sharedMockMap};
      },
      async deleteSquad(id,expected){window.deleted.push([id,expected.n]);return {squads:D.squads.filter(s=>s.id!==id),map:{...copyMapState(D),zones:D.zones.filter(z=>z.squadId!==id)}};}};
    drawLeg();
  });
  await f.locator('#b-leg').click();
  await f.locator('#leg [data-squad-id=two]').click();
  const remove=f.getByRole('button',{name:'Удалить отряд',exact:true});
  assert.equal(await f.locator('dialog[open] [name=n]').inputValue(),'Мост');
  let prompt='';
  page.once('dialog',async d=>{prompt=d.message();await d.dismiss();});
  await remove.click();
  assert.match(prompt,/«Мост»/);
  assert.deepEqual(await inside.evaluate(()=>deleted),[]);
  await f.locator('dialog[open] [data-settings-close]').first().click();
  await inside.evaluate(()=>{location.hash='#editor'});
  await f.locator('#v-editor.on #emap .leaflet-map-pane').waitFor({state:'attached'});
  await f.locator('[data-ib=territories]').click();
  const visibility=f.locator('#einsp [data-squad-territory-visibility=one]');
  await inside.evaluate(()=>{D.labels.push({id:'draft-label',x:900,y:450,txt:'Неопубликовано'});save();});
  page.once('dialog',d=>d.accept());
  await visibility.click();
  await f.locator('#einsp [data-squad-territory-visibility=one]').filter({hasText:'Вернуть территорию'}).waitFor();
  assert.deepEqual(await inside.evaluate(()=>[
    D.squads[0].territoryHidden,D.squads.length,JSON.stringify(D.zones[0])===capturedZone,mapDraftDirty,
    zoneOnMap(D.zones[0]),selectAt(toLL([200,200]))?.id??null,D.labels.some(l=>l.id==='draft-label'),
    fx.getLayers().some(l=>l.getLatLngs&&l.options.color==='#aabbcc'),
  ]),[true,2,true,true,false,null,true,false]);
  await visibility.click();
  await f.locator('#einsp [data-squad-territory-visibility=one]').filter({hasText:'Убрать территорию'}).waitFor();
  assert.deepEqual(await inside.evaluate(()=>[zoneOnMap(D.zones[0]),JSON.stringify(D.zones[0])===capturedZone]),[true,true]);
  await f.locator('#einsp [data-squad-id=one]').click();
  await inside.evaluate(()=>{mapDraftDirty=true;});
  await remove.click();
  assert.match(await f.locator('[data-settings-error]').textContent(),/черновик карты/);
  assert.deepEqual(await inside.evaluate(()=>deleted),[]);
  await inside.evaluate(()=>{D.labels=D.labels.filter(l=>l.id!=='draft-label');save();});
  page.once('dialog',d=>d.accept());
  await remove.click();
  await remove.waitFor({state:'hidden'});
  assert.deepEqual(await inside.evaluate(()=>[deleted,D.squads.map(s=>s.id)]),[[['one','Дозор']],['two']]);
  await inside.evaluate(()=>{location.hash='#state'});
  await f.locator('#state [data-squad-settings=edit]').click();
  assert.equal(await f.locator('dialog[open] [name=n]').inputValue(),'Мост');
  assert.equal(await remove.isEnabled(),true);
  assert.deepEqual(errors,[]);
});
