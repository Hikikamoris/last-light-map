'use strict';

const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const js = readFileSync(join(__dirname, '..', 'squad-dossier.js'), 'utf8');
const selectionCode = js.slice(js.indexOf(' function dossierActor('), js.indexOf(' function button('));

function selectionFixture() {
  const auth = { user: { uid: 'master-one' } };
  const api = new Function('LLAuthState','roster','isMaster',`
    let selectionSerial = 0;
    ${selectionCode}
    return { selectMember, resolveMember };
  `)(auth, s => s.mem, () => true);
  return { auth, ...api };
}

test('dossier selection follows the same member rather than its old index', () => {
  const { selectMember, resolveMember } = selectionFixture();
  const first = { id:'one', n:'Командир' }, second = { id:'two', n:'Связист' }, last = { id:'three', n:'Врач' };
  const s = { id:5, mem:[first, second, last] };
  const selection = selectMember(s, 1);
  assert.equal(resolveMember(s, [second, last], selection),0);
  assert.equal(resolveMember(s, [{ ...second, n:'Новое имя' }, last], selection),0);
  assert.equal(resolveMember(s, [first, last], selection),-1);
  assert.equal(resolveMember(s, [second, { ...second }], selection),-1);
  assert.equal(resolveMember({ id:6 }, [second, last], selection),-1);
});

test('a legacy roster without reliable IDs never shows a different member silently', () => {
  const { auth, selectMember, resolveMember } = selectionFixture();
  const first = { n:'Одинаковое имя' }, second = { n:'Одинаковое имя' }, third = { n:'Врач' };
  const squad = { id:5, mem:[first, second, third] };
  const selection = selectMember(squad, 1);
  assert.equal(resolveMember(squad, structuredClone(squad.mem), selection),1);
  assert.equal(resolveMember(squad,[second,third],selection),-1);
  auth.user.uid='master-two';
  assert.equal(resolveMember(squad,squad.mem,selection),-1);
});

test('a dossier transaction that starts as one master cannot commit as another', async () => {
  const auth = readFileSync(join(__dirname, '..', 'firebase-auth.js'), 'utf8').replace(/^import .*\r?\n/gm, '').split('const config = window.')[0];
  let unblock, writes = 0;
  const wait = new Promise(resolve => { unblock = resolve; });
  const deps = {
    doc: (_, ...args) => args.join('/'),
    serverTimestamp: () => 1,
    runTransaction: async (_, work) => work({
      async get() { await wait; return { exists:()=>true, data:()=>({ squads:[{ id:1,mor:40 }] }) }; },
      update() { writes++; },
    }),
  };
  const f = new Function('window','deps',`
    const createReconStore=()=>({api:{}});
    ${auth}
    db={};state.user={uid:'first'};state.profile={role:'owner'};
    ({doc,serverTimestamp,runTransaction}=deps);
    return { api, switchUser(){state.user={uid:'second'};} };
  `)({}, deps);
  const saving = f.api.updateSquadDossier(1,{mor:60},{mor:40});
  f.switchUser();
  unblock();
  await assert.rejects(saving,/Аккаунт мастера изменился/);
  assert.equal(writes,0);
});
