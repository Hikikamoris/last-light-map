'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const source = readFileSync(join(__dirname, '..', 'firebase-auth.js'), 'utf8').replace(/^import .*\r?\n/gm, '').split('const config = window.')[0];
const rules = readFileSync(join(__dirname, '..', 'firestore.rules'), 'utf8');
const worldRef = 'public/world', appRef = 'applications/player', profileRef = 'users/player';
const squad = { id: 22, n: 'Кордон', l: 'Север', c: '#aa0011', x: 400, y: 300, territoryRadius: 50, lvl: 1, set: true };
const original = {
  applicantUid: 'player', squadName: 'Кордон', callSign: 'Север', status: 'pending',
  updatedAt: { seconds: 200, nanoseconds: 105 }, submittedAt: { seconds: 200, nanoseconds: 105 },
  members: [{ n: 'Север', spec: 'Врач', bio: 'Первое описание' }]
};

function makeClient(deps, uid = 'master', role = 'master') {
  return new Function('window', 'deps', 'uid', 'role', `
    const createReconStore = () => ({ api: {} });
    ${source}
    db=deps.db; state.user={uid}; state.profile={role};
    ({doc, collection, getDocs, runTransaction, serverTimestamp, setDoc}=deps);
    return api;
  `)({}, deps, uid, role);
}

function fixture(uid='master',role='master') {
  const docs = new Map(Object.entries({
    [appRef]: structuredClone(original),
    [worldRef]: { squads: [{ id: 17, n: 'Свободный', npc: 1 }] },
    [profileRef]: { status: 'visitor', role: 'player' }
  }));
  let retry = null;
  const api = makeClient({
    db: {}, doc: (_, ...parts) => parts.join('/'), collection: (_, path) => path,
    getDocs: async () => ({ docs: [{ id: 'player', data: () => docs.get(profileRef) }] }),
    serverTimestamp: () => ({ seconds: 301, nanoseconds: 0 }),
    runTransaction: async (_, work) => {
      while (true) {
        const writes = [];
        const result = await work({
          async get(ref) {
            assert.equal(writes.length, 0, 'reads before writes');
            return { exists: () => docs.has(ref), data: () => structuredClone(docs.get(ref)) };
          },
          set: (ref, value) => writes.push([ref, value, true]),
          update: (ref, value) => writes.push([ref, value])
        });
        if (retry) {
          const replacement = retry;
          retry = null;
          docs.set(appRef, replacement);
          continue; // Firestore discards scheduled writes when it retries.
        }
        for (const [ref, value, replace] of writes) docs.set(ref, { ...(replace ? {} : docs.get(ref)), ...structuredClone(value) });
        return result;
      }
    }
  }, uid, role);
  return { api, docs, replaceOnRetry: app => { retry = app; } };
}

const choices = {
  'create new squad': (api, expected) => api.assignApplication('player', { squad }, expected),
  'attach to existing squad': (api, expected) => api.assignApplication('player', { squadId: '17' }, expected),
  'reject application': (api, expected) => api.decideApplication('player', 'rejected', 'Изучено', expected),
  'assign in squad settings': (api, expected) => api.manageSquad({ ...squad, playerUid: 'player' }, null, true, expected)
};

for (const [name, action] of Object.entries(choices)) {
  test(name + ': reject a replacement differing only at timestamp nanosecond precision', async () => {
    const { api, docs } = fixture();
    const base = api.applicationReviewSnapshot({ id: 'player', ...docs.get(appRef) });
    docs.set(appRef, { ...original, submittedAt: { seconds: 200, nanoseconds: 106 }, updatedAt: { seconds: 200, nanoseconds: 106 } });
    const state = structuredClone(docs);
    await assert.rejects(action(api, base), error => error.code === 'application-review-stale' && /Обновите список заявок/.test(error.message));
    assert.deepEqual(docs, state, 'stale decision writes nothing');
    await action(api, api.applicationReviewSnapshot(docs.get(appRef)));
    assert.notEqual(docs.get(appRef).status, 'pending');
  });
}

test('legacy missing timestamps compare all application content, not object insertion order', async () => {
  const { api, docs } = fixture();
  const { updatedAt, submittedAt, ...legacy } = original;
  docs.set(appRef, legacy);
  const base = api.applicationReviewSnapshot(legacy);
  assert.equal(base, api.applicationReviewSnapshot({
    members: [{ bio: 'Первое описание', spec: 'Врач', n: 'Север' }],
    status: 'pending', callSign: 'Север', squadName: 'Кордон', applicantUid: 'player'
  }));
  docs.set(appRef, { ...legacy, members: [{ ...legacy.members[0], bio: 'Новое описание' }] });
  await assert.rejects(choices['reject application'](api, base), { code: 'application-review-stale' });
  await assert.rejects(choices['reject application'](api), { code: 'application-review-stale' });
  assert.equal(docs.get(appRef).status, 'pending');
});

test('replacement during a Firestore retry discards the stale assignment without partial writes', async () => {
  const { api, docs, replaceOnRetry } = fixture();
  const initialWorld = structuredClone(docs.get(worldRef)), initialProfile = structuredClone(docs.get(profileRef));
  const base = api.applicationReviewSnapshot(docs.get(appRef));
  replaceOnRetry({ ...original, members: [{ n: 'Другой состав' }] });
  await assert.rejects(choices['create new squad'](api, base), { code: 'application-review-stale' });
  assert.equal(docs.get(appRef).status, 'pending');
  assert.deepEqual(docs.get(worldRef), initialWorld);
  assert.deepEqual(docs.get(profileRef), initialProfile);
});

test('Firestore emulator: a newly submitted application rejects a stale master assignment and rejection', {
  skip: !process.env.FIRESTORE_EMULATOR_HOST,
}, async () => {
  const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
  const { doc, collection, getDoc, getDocs, runTransaction, serverTimestamp, setDoc } = require('firebase/firestore');
  const env = await initializeTestEnvironment({ projectId: 'demo-last-light-rules', firestore: { rules } });
  try {
    await env.withSecurityRulesDisabled(async context => {
      const admin = context.firestore();
      await setDoc(doc(admin, 'users', 'master'), { uid:'master', role:'master', status:'active' });
      await setDoc(doc(admin, profileRef), { uid:'player', role:'player', status:'visitor' });
      await setDoc(doc(admin, worldRef), { squads:[{id:17,n:'Свободный',npc:1}] });
    });
    const db = env.authenticatedContext('master').firestore();
    const api = makeClient({ db, doc, collection, getDocs, runTransaction, serverTimestamp, setDoc });
    const applicant = makeClient({
      db: env.authenticatedContext('player').firestore(), doc, collection, getDocs, runTransaction, serverTimestamp, setDoc,
    }, 'player', 'player');
    const appDoc = doc(db, appRef);
    const firstSubmission = { name: 'Старая заявка', callSign: 'Север', members: [{ n: 'Север', bio: 'Первое описание' }] };
    await applicant.submitApplication(firstSubmission);
    const opened = api.applicationReviewSnapshot({ id: 'player', ...(await getDoc(appDoc)).data() });
    await choices['reject application'](api, opened);
    await applicant.submitApplication({ ...firstSubmission, name: 'Новая заявка', members: [{ n: 'Север', bio: 'Новое описание' }] });
    await assert.rejects(choices['attach to existing squad'](api, opened), { code:'application-review-stale' });
    await assert.rejects(choices['reject application'](api, opened), { code:'application-review-stale' });
    assert.equal((await getDoc(appDoc)).data().status, 'pending');
    assert.equal((await getDoc(doc(db, worldRef))).data().squads[0].ownerUid, undefined);
    const fresh = api.applicationReviewSnapshot((await getDoc(appDoc)).data());
    await choices['attach to existing squad'](api, fresh);
    assert.equal((await getDoc(appDoc)).data().status, 'approved');
    assert.equal((await getDoc(doc(db, worldRef))).data().squads[0].ownerUid, 'player');
  } finally { await env.cleanup(); }
});

test('player can register after losing squad, including with a previous approval', async () => {
  const {api,docs,replaceOnRetry}=fixture('player','player');
  const draft={name:'Маяк',callSign:'Север',members:[{n:'Иван',bio:'Врач'}]};
  const approved={...original,status:'approved',reviewedBy:'master'};
  docs.set(appRef,approved);
  docs.set(profileRef,{role:'player',status:'active',squadId:'old'});
  docs.set(worldRef,{squads:[{id:17,ownerUid:'player'}]});
  await assert.rejects(api.submitApplication(draft),/закреплён/);
  docs.set(worldRef,{squads:[]});
  replaceOnRetry(original);
  await assert.rejects(api.submitApplication(draft),/на рассмотрении/);
  assert.deepEqual(docs.get(appRef),original);
  for(const previous of [approved,{...original,status:'rejected'},undefined]){
    if(previous)docs.set(appRef,previous);else docs.delete(appRef);
    await api.submitApplication(draft);
    assert.equal(docs.get(appRef).status,'pending');
    assert.equal(docs.get(appRef).reviewedBy,undefined);
    assert.equal(docs.get(appRef).squadName,draft.name);
    await assert.rejects(api.submitApplication(draft),/на рассмотрении/);
  }
});

test('registration accepts optional per-character call signs and legacy leader input', async()=>{
  for(const [leader,legacy,expected] of [[undefined,undefined,''],['  Дым  ',undefined,'Дым'],[undefined,'Лис','Лис']]){
    const {api,docs}=fixture('player','player');
    docs.delete(appRef);
    await api.submitApplication({name:'Дозор',callSign:legacy,members:[
      {n:'Иван',bio:'Врач',callSign:leader},{n:'Анна',bio:'Связист',callSign:' Ива '}
    ]});
    const result=docs.get(appRef);
    assert.equal(result.callSign,expected);
    assert.deepEqual(result.members.map(m=>m.callSign),[expected,'Ива']);
  }
});

for(const role of ['master','owner'])test(role+' registers personally and keeps the same role after assignment',async()=>{
  const {api,docs}=fixture('player',role);
  docs.delete(appRef);
  docs.set(profileRef,{role,status:'visitor'});
  await api.submitApplication({name:'Дозор',members:[{n:'Иван',bio:'Врач'}]});
  const app=docs.get(appRef);
  assert.equal(app.status,'pending');
  assert.equal(app.submittedBy,'player');
  await api.assignApplication('player',{squad},api.applicationReviewSnapshot(app));
  assert.equal(docs.get(profileRef).role,role);
  assert.equal(docs.get(profileRef).squadId,String(squad.id));
  assert.deepEqual(docs.get(worldRef).squadOwners,['player']);
});
