'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const executablePath=process.env.LL_CHROMIUM_PATH;
const playwright=process.env.LL_PLAYWRIGHT_PATH;
const html=readFileSync(join(__dirname,'..','app.html'),'utf8');
const range=(start,end)=>html.slice(html.indexOf(start),html.indexOf(end));

test('profile clock drafts survive closing and reopening the profile', {skip:!executablePath||!playwright,timeout:20000}, async t=>{
  const {chromium}=require(playwright);
  const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:360,height:800}});
  await page.setContent('<style>#pop:not(.on){display:none}</style><button id="prof">Профиль</button><div id="pop"></div><div id="clock"></div>');
  await page.addScriptTag({content:`
    var D={turn:3},LLAuthState={user:{uid:'master'},configured:true},worldSyncReady=true,worldCloudExists=true,SEASONS=['Весна','Лето','Осень','Зима'];
    function $(id){return document.getElementById(id)}function me(){return null}function isMaster(){return true}
    function esc(s){return String(s??'')}function ico(){return ''}function toast(){}function go(){}
    ${range('var GAME_CLOCK=null','function isMaster()')}
    ${range("$('prof').onclick=", '// окно мастера')}
  `});
  await page.locator('#prof').click();
  await page.locator('#clock-year').fill('12');
  await page.locator('#clock-step').fill('9');
  await page.locator('#prof').click();
  await page.evaluate(()=>receiveGameClock({turn:3,year:2,month:7,day:4,advanceValue:8,advanceUnit:'days',revision:3}));
  await page.locator('#prof').click();
  assert.equal(await page.locator('#clock-year').inputValue(),'12');
  assert.equal(await page.locator('#clock-step').inputValue(),'9');
  assert.equal(await page.locator('#clock-editor-refresh').isVisible(),true);
  page.once('dialog',d=>d.accept());
  await page.locator('#clock-editor-refresh').click();
  assert.equal(await page.locator('#clock-year').inputValue(),'2');
  assert.equal(await page.locator('#clock-step').inputValue(),'8');
});

test('restore response cannot overwrite a more recent independent world update', {skip:!executablePath||!playwright,timeout:20000}, async t=>{
  const {chromium}=require(playwright);
  const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.setContent('<button id="archive">Архив</button>');
  await page.addScriptTag({content:`
    var LLAuthState={user:{uid:'master'}},D={squads:[{id:'one',food:20}]};
    var GAME_CLOCK={turn:8,year:2,month:7,day:1,revision:8};
    var resolveRestore,restored={...GAME_CLOCK,turn:5,revision:9};
    function isMaster(){return true}function esc(s){return String(s??'')}
    function sharedWorldSnapshot(){return structuredClone(D)}
    function applyCloudWorld(world){D.squads=world.squads}
    function receiveGameClock(value){GAME_CLOCK=value} function go(){} function toast(){}
    var LLAuth={async listTurnSaves(){return {entries:[{id:'prior',clock:restored,kind:'turn',createdMs:100}],current:GAME_CLOCK,expectedHash:'demo'}},
      restoreTurnSave(){return new Promise(resolve=>{resolveRestore=resolve})}};
  `});
  await page.addScriptTag({path:join(__dirname,'..','turn-saves.js')});
  async function restore(newer){
    await page.evaluate(()=>LLTurnSaves.open());
    page.once('dialog',d=>d.accept());
    await page.getByRole('button',{name:'Восстановить выбранное'}).click();
    await page.evaluate(newer=>{
      if(newer){D.squads=[{id:'one',food:99}];GAME_CLOCK=restored;}
      resolveRestore({clock:restored,squads:[{id:'one',food:5}],mapJson:'{}'});
    },newer);
    await page.getByRole('dialog').waitFor({state:'hidden'});
    return page.evaluate(()=>[D.squads[0].food,GAME_CLOCK.turn]);
  }
  assert.deepEqual(await restore(true),[99,5]);
  assert.deepEqual(await restore(false),[5,5]);
});
