const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const source = readFileSync(join(__dirname, '..', 'firebase-auth.js'), 'utf8')
  .replace(/^import .*\r?\n/gm, '').split('const config = window.')[0];
const clockKey = 'public/gameClock', worldKey = 'public/world';
const initial = {turn:5,year:8,month:3,day:1,advanceValue:7,advanceUnit:'days'};
function setup(clock = initial) {
  const docs = new Map([[clockKey,structuredClone(clock)],[worldKey,{
    version:1,squads:[{id:'test',r:{food:40}}],mapJson:JSON.stringify({lines:[],zones:[],labels:[],pts:[]})
  }]]);
  const deps = {
    doc: (_, ...parts) => parts.join('/'),
    serverTimestamp: () => 123,
    async runTransaction(_, action) {
      const writes = [];
      const result = await action({
        get: async key => {
          assert.equal(writes.length,0);
          return {exists:()=>docs.has(key),data:()=>structuredClone(docs.get(key))};
        },
        set: (k,v) => writes.push(()=>docs.set(k,structuredClone(v))),
        update: (k,v) => writes.push(()=>docs.set(k,{...docs.get(k),...structuredClone(v)})),
        delete: k => writes.push(()=>docs.delete(k))
      });
      for(const write of writes) write();
      return result;
    }
  };
  const api = new Function('window','deps',`
    const createReconStore=()=>({api:{}});
    ${source}
    db={};state.user={uid:'tester'};state.profile={role:'owner'};
    ({doc,serverTimestamp,runTransaction}=deps);
    return api;
  `)({LLEconomy:{advance:squads=>squads.map(s=>({...s,r:{food:s.r.food-1}}))}},deps);
  return {api,docs};
}

test('same turn number on a different date is not advanced by an outdated client',async()=>{
  const {api,docs}=setup({...initial,month:9,day:15});
  await assert.rejects(()=>api.advanceGameClock(initial),/Обновите страницу/);
  assert.equal(docs.get(worldKey).squads[0].r.food,40);
  assert.equal(docs.has('public/turnSaves'),false);
});

test('restoring a turn gives it a fresh revision even with identical visible values',async()=>{
  const fresh = {...initial,revision:8};
  const {api,docs}=setup(fresh);
  const id='turnSave_prior';
  docs.set('public/turnSaves',{entries:[{id,clock:initial}]});
  docs.set('public/'+id,{before:structuredClone(docs.get(worldKey)),clock:initial});
  const archive=await api.listTurnSaves();
  const restored=await api.restoreTurnSave(id,archive.expectedHash);
  assert.deepEqual(restored.clock,{...initial,revision:9});
  await assert.rejects(()=>api.advanceGameClock(fresh),/Обновите страницу/);
  assert.equal(docs.get(worldKey).squads[0].r.food,40);
  assert.equal((await api.advanceGameClock(restored.clock)).clock.revision,10);
  assert.equal(docs.get(worldKey).squads[0].r.food,39);
});

test('existing clocks upgrade on first write; rollback, reset and settings keep revisions moving forward',async()=>{
  const {api,docs}=setup();
  const advanced=await api.advanceGameClock(initial);
  assert.equal(advanced.clock.revision,1);
  const rolled=await api.rollbackGameTurn();
  assert.deepEqual(rolled.clock,{...initial,revision:2});
  assert.equal(docs.get(worldKey).squads[0].r.food,40);
  const date=await api.saveGameDate(8,4,9,rolled.clock);
  const step=await api.saveGameClockStep(2,'months',date);
  assert.deepEqual([date.revision,step.revision],[3,4]);
  const archive=await api.listTurnSaves();
  const reset=await api.resetTurnNumber(archive.expectedHash);
  assert.deepEqual([reset.turn,reset.day,reset.revision],[1,9,5]);
});

test('stale date form cannot overwrite a newer clock from another tab', async () => {
  const { api, docs } = setup();
  const opened = structuredClone(docs.get(clockKey));
  const date = await api.saveGameDate(8, 9, 7, opened);
  await assert.rejects(() => api.saveGameDate(8, 10, 16, opened), { code: 'game-clock-stale' });
  assert.equal(docs.get(clockKey).day, date.day);
  assert.equal(docs.get(clockKey).month, date.month);
});

test('stale period form cannot overwrite a newer period from another tab', async () => {
  const { api, docs } = setup();
  const opened = structuredClone(docs.get(clockKey));
  const confirmed = await api.saveGameClockStep(2, 'months', opened);
  await assert.rejects(() => api.saveGameClockStep(14, 'days', opened), { code: 'game-clock-stale' });
  assert.equal(docs.get(clockKey).advanceUnit, confirmed.advanceUnit);
  assert.equal(docs.get(clockKey).advanceValue, confirmed.advanceValue);
});

test('Firestore emulator: simultaneous restore attempts from two masters apply only once', {
  skip: !process.env.FIRESTORE_EMULATOR_HOST,
}, async () => {
  const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
  const { doc, getDoc, runTransaction, setDoc, serverTimestamp } = require('firebase/firestore');
  const rules = readFileSync(join(__dirname, '..', 'firestore.rules'), 'utf8');
  const env = await initializeTestEnvironment({ projectId: 'demo-last-light-turn-concurrency', firestore: { rules } });
  const world = { version: 1, squads: [{ id: 'test', r: { food: 40 } }], mapJson: '{"lines":[],"zones":[],"labels":[],"pts":[]}' };
  const save = 'turnSave_shared';
  function client(uid) {
    const database=env.authenticatedContext(uid).firestore();
    const api=new Function('window','database','uid','deps',`
      const createReconStore=()=>({api:{}});
      ${source}
      db=database;state.user={uid};state.profile={role:'master'};
      ({doc,serverTimestamp,runTransaction}=deps);
      return api;
    `)({}, database, uid, { doc, serverTimestamp, runTransaction });
    return { api, database };
  }
  try {
    await env.withSecurityRulesDisabled(async context => {
      const db=context.firestore();
      for (const uid of ['a','b']) await setDoc(doc(db,'users',uid),{uid,role:'master',status:'active'});
      await setDoc(doc(db,clockKey),initial);
      await setDoc(doc(db,worldKey),world);
      const old={...initial,turn:2};
      await setDoc(doc(db,'public',save),{before:{...world,squads:[{id:'test',r:{food:20}}]},clock:old});
      await setDoc(doc(db,'public','turnSaves'),{entries:[{id:save,clock:old}]});
    });
    const a=client('a'),b=client('b');
    const [first,second]=await Promise.all([a.api.listTurnSaves(),b.api.listTurnSaves()]);
    assert.equal(first.expectedHash,second.expectedHash);
    const attempts=await Promise.allSettled([a.api.restoreTurnSave(save,first.expectedHash),b.api.restoreTurnSave(save,second.expectedHash)]);
    assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
    assert.match(attempts.find(x=>x.status==='rejected').reason.message,/данные изменились/);
    const data=(await getDoc(doc(a.database,'public','turnSaves'))).data();
    assert.equal(data.entries.length,2);
    assert.equal((await getDoc(doc(a.database,worldKey))).data().squads[0].r.food,20);
    assert.equal((await getDoc(doc(a.database,clockKey))).data().revision,1);
  } finally { await env.cleanup(); }
});

test('fractional date or period values are rejected, not silently truncated',async()=>{
  for(const [method,args] of [
    ['saveGameDate',[1.9,3,1]],['saveGameDate',[8,3,1.9]],['saveGameClockStep',[2.7,'days']],
  ]){
    const {api,docs}=setup();
    await assert.rejects(()=>api[method](...args,initial),/Укажите|В этом месяце/);
    assert.deepEqual(docs.get(clockKey),initial);
  }
});
