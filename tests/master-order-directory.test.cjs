'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { join } = require('node:path');
const executablePath = process.env.LL_CHROMIUM_PATH;
const playwright = process.env.LL_PLAYWRIGHT_PATH;

async function fixture(t) {
  const { chromium } = require(playwright);
  const browser = await chromium.launch({ executablePath, args:['--no-sandbox','--disable-dev-shm-usage'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport:{ width:360, height:800 } });
  await page.setContent('<main id="cloud-verdicts"></main>');
  await page.addScriptTag({ content:`
    var LLAuthState={user:{uid:'master-a'}}, D={squads:[]}, sub='', at='Вердикты';
    var calls=[], watched=[];
    function esc(value){return String(value??'').replace(/[<>&"]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'}[c]));}
    function isMaster(){return !!LLAuthState.user}
    function rState(){}
    location.hash='#admin';
    var LLAuth={
      listUsers(){return new Promise((resolve,reject)=>calls.push({owner:LLAuthState.user.uid,resolve,reject}));},
      listMasterNotes:async()=>[],
      wallEntries:()=>[],
      watchPlayerOrders(uid,receive){watched.push(uid);receive([]);return ()=>{};}
    };
  ` });
  await page.addScriptTag({path:join(__dirname,'..','squad-orders.js')});
  return page;
}

test('Вердикты: a failed player directory can be retried without leaving the screen',
  {skip:!executablePath||!playwright,timeout:15000},async t=>{
  const p=await fixture(t);
  await p.evaluate(()=>calls[0].reject(new Error('Связь прервалась')));
  await p.getByText('Связь прервалась',{exact:true}).waitFor();
  await p.evaluate(()=>LLSquadOrders.renderMaster());
  assert.equal(await p.evaluate(()=>calls.length),1,'rerender must retain the error until an explicit retry');
  assert.equal(await p.getByText('Игроков пока нет.',{exact:true}).count(),0,'failure is not an empty directory');
  await p.getByRole('button',{name:'Повторить загрузку списка'}).click();
  assert.equal(await p.evaluate(()=>calls.length),2);
  await p.evaluate(()=>calls[1].resolve([{id:'no-squad',role:'player',displayName:'Игрок без отряда'}]));
  await p.getByRole('button',{name:/Игрок без отряда/}).waitFor();
  assert.deepEqual(await p.evaluate(()=>watched),['no-squad']);
});

test('Вердикты: late failure from a previous master does not replace the new loading state',
  {skip:!executablePath||!playwright,timeout:15000},async t=>{
  const p=await fixture(t);
  await p.evaluate(async ()=>{
    LLAuthState.user.uid='master-b';
    window.dispatchEvent(new Event('ll:auth-state'));
    calls[0].reject(new Error('Ошибка старого запроса'));
    await new Promise(resolve=>setTimeout(resolve,0));
    LLSquadOrders.renderMaster();
  });
  assert.equal(await p.getByText('Ошибка старого запроса').count(),0);
  assert.deepEqual(await p.evaluate(()=>calls.map(c=>c.owner)),['master-a','master-b']);
  await p.evaluate(()=>calls[1].resolve([]));
  await p.getByText('Игроков пока нет.',{exact:true}).waitFor();
});
