const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const read = (file) => readFileSync(join(__dirname, '..', file), 'utf8');
const authSource = read('firebase-auth.js').replace(/^import .*\r?\n/gm, '').split('const config = window.')[0];
const setup = { id: 22, n: 'Дозор', l: 'Север', c: '#aa0011', x: 400, y: 300, territoryRadius: 50, lvl: 1, set: true };
const draft = {
  applicantUid: 'applicant', status: 'pending', email: 'applicant@example.test',
  members: [
    { n: '  Север ', spec: '  Врач ', age: 41, sex: 'text', bio: 'private story', inv: 'private inventory', dossier: { notes: 'private notes' }, id: 'supplied' },
    { n: 'Сова', inv: 'other inventory' }
  ]
};

function fixture(squads = [], application = draft) {
  const documents = new Map([
    ['public/world', { squads: structuredClone(squads) }],
    ['applications/applicant', structuredClone(application)],
    ['users/applicant', { status: 'visitor', role: 'player' }]
  ]);
  const transactionReturns = [];
  const snapshot = key => ({ exists: () => documents.has(key), data: () => structuredClone(documents.get(key)) });
  const deps = {
    doc: (_, ...keys) => keys.join('/'),
    collection: (_, path) => path,
    getDocs: async () => ({ docs: [{ id: 'applicant', data: () => documents.get('users/applicant') }] }),
    serverTimestamp: () => 1,
    async runTransaction(_, callback) {
      // Firestore can run the same callback twice; only the last attempt commits.
      for (let attempt = 0; attempt < 2; attempt++) {
        const writes = [];
        const result = await callback({
          get: async key => {
            assert.equal(writes.length, 0, 'read after write inside transaction');
            return snapshot(key);
          },
          update: (key, value) => writes.push(() => {
            assert(documents.has(key));
            documents.set(key, { ...documents.get(key), ...structuredClone(value) });
          })
        });
        transactionReturns.push(structuredClone(result));
        if (attempt === 1) {
          writes.forEach(commit => commit());
          return result;
        }
      }
    }
  };
  const api = new Function('window', 'deps', `
    const createReconStore = () => ({ api: {} });
    ${authSource}
    db = {};
    state.user = {uid: 'master'};
    state.profile = {role: 'master'};
    ({doc, collection, getDocs, runTransaction, serverTimestamp} = deps);
    return api;
  `)({}, deps);
  return { api, documents, transactionReturns };
}

function economy(squad) {
  const window = {}, document = {
    addEventListener() {},
    createElement() { return { addEventListener() {} }; },
    body: { append() {} }
  };
  new Function('window', 'document', 'esc', 'LLDevelopment', read('squad-economy.js'))(
    window, document, String, { render() {}, settlements: () => [], buildings: () => [] }
  );
  return window.LLEconomy.rows(squad);
}

test('create from application saves a stable minimized roster and updates the player in one transaction', async () => {
  const { api, documents, transactionReturns } = fixture();
  const squad = await api.assignApplication('applicant', { squad: { ...setup, r: { f: 100, water: 40 } } }, api.applicationReviewSnapshot(draft));
  assert.deepEqual(squad.mem, [
    { id: 'application-member-22-1', n: 'Север', spec: 'Врач' },
    { id: 'application-member-22-2', n: 'Сова' }
  ]);
  assert.deepEqual(transactionReturns[0].mem, transactionReturns[1].mem);
  assert.equal(squad.r.f, 2);
  assert.equal(squad.r.water, 40);
  assert.equal(squad.dossier.rosterManaged, true);
  assert.equal(squad.ownerUid, 'applicant');
  assert.deepEqual(documents.get('public/world').squads, [squad]);
  assert.equal(documents.get('applications/applicant').status, 'approved');
  assert.deepEqual(documents.get('applications/applicant').members, draft.members, 'private application keeps its original fields');
  assert.equal(documents.get('users/applicant').status, 'active');
  assert.equal(documents.get('users/applicant').squadId, '22');
  assert.equal(economy(squad).find(row => row.key === 'food').consumption, 2);
});

test('attaching to an existing squad does not alter the roster, including a deliberately empty one', async () => {
  for (const mem of [[], [{ id: 'existing', n: 'Своя команда' }]]) {
    const existing = { id: 17, mem, dossier: { rosterManaged: true }, r: { f: 4, food: 24 } };
    const { api, documents } = fixture([existing]);
    const result = await api.assignApplication('applicant', { squadId: '17' }, api.applicationReviewSnapshot(draft));
    assert.deepEqual(result.mem, mem);
    assert.deepEqual(result.dossier, existing.dossier);
    assert.deepEqual(result.r, existing.r);
    assert.equal(documents.get('users/applicant').squadId, '17');
  }
});

test('new squad created via settings is hydrated only if an applicant is assigned', async () => {
  const { api, documents } = fixture();
  const assigned = await api.manageSquad({ ...setup, playerUid: 'applicant' }, null, true, api.applicationReviewSnapshot(draft));
  assert.deepEqual(assigned.mem.map(member => member.n), ['Север', 'Сова']);
  assert.equal(assigned.dossier.rosterManaged, true);
  assert.equal(assigned.r.f, 2);
  assert.equal(documents.get('applications/applicant').status, 'approved');
  const npc = await api.manageSquad({ ...setup, id: 23, playerUid: '' }, null, true);
  assert.equal(npc.npc, 1);
  assert.equal(npc.r.f, 0);
  assert.deepEqual(npc.mem, []);
});

test('a malformed application cannot create a squad with an empty shared roster', async () => {
  const { api, documents } = fixture([], { ...draft, members: [{ n: ' ' }, { spec: 'Врач' }] });
  const reviewed = api.applicationReviewSnapshot(documents.get('applications/applicant'));
  await assert.rejects(api.assignApplication('applicant', { squad: setup }, reviewed), /нет персонажей с именем/);
  assert.deepEqual(documents.get('public/world').squads, []);
  assert.equal(documents.get('applications/applicant').status, 'pending');
  assert.equal(documents.get('users/applicant').status, 'visitor');
});

test('new squad keeps each supplied call sign and does not invent missing ones',async()=>{
  const application={...draft,members:[{n:'Иван'},{n:'Анна',callSign:' Ива '}]};
  const {api}=fixture([],application);
  const squad=await api.assignApplication('applicant',{squad:{...setup,l:'Иван'}},api.applicationReviewSnapshot(application));
  assert.equal(squad.mem[0].callSign,undefined);
  assert.equal(squad.mem[1].callSign,'Ива');
});
