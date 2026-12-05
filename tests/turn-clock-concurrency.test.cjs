const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const source = readFileSync(join(__dirname, '..', 'firebase-auth.js'), 'utf8')
  .replace(/^import .*\n/, '').split('const config = window.')[0];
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
  const date=await api.saveGameDate(8,4,9,initial);
  const step=await api.saveGameClockStep(2,'months',date);
  assert.deepEqual([date.revision,step.revision],[3,4]);
  const archive=await api.listTurnSaves();
  const reset=await api.resetTurnNumber(archive.expectedHash);
  assert.deepEqual([reset.turn,reset.day,reset.revision],[1,9,5]);
});
