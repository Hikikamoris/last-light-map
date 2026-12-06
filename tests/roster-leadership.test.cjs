const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const source = readFileSync(join(__dirname, '..', 'firebase-auth.js'), 'utf8')
  .replace(/^import .*\r?\n/gm, '').split('const config = window.')[0];
const leader = { id: 'one', n: 'Север' };
const deputy = { id: 'two', n: 'Сова' };
const tail = { id: 'three', n: 'Охотник' };
const stock = { f: 99, food: 15, water: 22, ammo: 3, mats: 2 };
function fixture(extra = {}) {
  let world = { squads: [
    { id: 's1', l: 'Рысь', mem: [leader, deputy, tail], r: stock, dossier: { notes: 'Досье' }, statsRevision: 6, ...extra },
    { id: 's2', l: 'Другой глава', mem: [tail] }
  ] };
  const deps = {
    doc: (_, ...path) => path.join('/'),
    serverTimestamp: () => 1,
    async runTransaction(_, callback) {
      const result = await callback({
        get: async () => ({ exists: () => true, data: () => structuredClone(world) }),
        update: (_, value) => { world = { ...world, ...structuredClone(value) }; }
      });
      return result;
    }
  };
  const api = new Function('window', 'deps', `
    const createReconStore = () => ({api: {}});
    ${source}
    db = {};
    state.user = {uid: 'test-master'};
    state.profile = {role: 'master'};
    ({doc, runTransaction, serverTimestamp} = deps);
    return api;
  `)({}, deps);
  return { api, world: () => world };
}

test('removing a leader promotes the next member and changes only headcount among live resources', async () => {
  const { api, world } = fixture();
  const next = await api.updateSquadDossier('s1', { mem: [deputy, tail] }, { mem: [leader, deputy, tail] });
  assert.equal(next.l, 'Сова');
  assert.deepEqual(next.r, { ...stock, f: 2 });
  assert.deepEqual(next.dossier, { rosterManaged: true, notes: 'Досье' });
  assert.equal(next.statsRevision, 7);
  assert.deepEqual(world().squads[0], next);
  assert.equal(world().squads[1].l, 'Другой глава');
});

test('removing the last member clears the leader and sets the count to zero', async () => {
  const { api } = fixture({ mem: [leader] });
  const next = await api.updateSquadDossier('s1', { mem: [] }, { mem: [leader] });
  assert.equal(next.l, '');
  assert.deepEqual(next.r, { ...stock, f: 0 });
});

test('changing another member or renaming a leader does not override a custom call sign', async () => {
  const { api } = fixture();
  let next = await api.updateSquadDossier('s1', { mem: [leader, deputy] }, { mem: [leader, deputy, tail] });
  assert.equal(next.l, 'Рысь');
  next = await api.updateSquadDossier('s1', { mem: [{ ...leader, n: 'Запад' }, deputy] }, { mem: next.mem });
  assert.equal(next.l, 'Рысь');
});

test('renaming the first member updates the label if it tracked the old name', async () => {
  const { api } = fixture({ l: 'Север' });
  const next = await api.updateSquadDossier('s1', { mem: [{ ...leader, n: 'Запад' }, deputy, tail] }, { mem: [leader, deputy, tail] });
  assert.equal(next.l, 'Запад');
});

test('legacy members without IDs can be promoted and renamed without touching unrelated stats', async () => {
  const old = [{ n: 'Север' }, { n: 'Сова' }];
  const { api } = fixture({ l: 'Север', mem: old });
  let next = await api.updateSquadDossier('s1', { mem: [{ n: 'Запад' }, old[1]] }, { mem: old });
  assert.equal(next.l, 'Запад');
  next = await api.updateSquadDossier('s1', { mem: [old[1]] }, { mem: next.mem });
  assert.equal(next.l, 'Сова');
  assert.deepEqual(next.r, { ...stock, f: 1 });
});

test('adding a first member fills a blank leader, while unrelated changes do not migrate roster fields', async () => {
  const { api } = fixture({ l: '', mem: [] });
  let next = await api.updateSquadDossier('s1', { mor: 70 }, { mor: null });
  assert.equal(next.l, '');
  assert.equal(next.r.f, 99);
  next = await api.updateSquadDossier('s1', { mem: [leader] }, { mem: [] });
  assert.equal(next.l, 'Север');
  assert.equal(next.r.f, 1);
});

test('a stale roster proposal is rejected and leaves leader and count unchanged', async () => {
  const { api, world } = fixture();
  await assert.rejects(api.updateSquadDossier('s1', { mem: [deputy] }, { mem: [leader, deputy] }), /уже изменил другой мастер/);
  assert.equal(world().squads[0].l, 'Рысь');
  assert.equal(world().squads[0].r.f, stock.f);
});

test('the first-slot removal intent disambiguates even identical legacy members', async () => {
  const old = [{ n: 'Сова' }, { n: 'Сова' }, { n: 'Связист' }];
  const { api } = fixture({ mem: old });
  const next = await api.updateSquadDossier('s1', { mem: old.slice(1) }, { mem: old, removedLeader: true });
  assert.equal(next.l, 'Сова');
});
