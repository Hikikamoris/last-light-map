'use strict';

const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const source = readFileSync(join(__dirname, '..', 'firebase-auth.js'), 'utf8')
  .replace(/^import .*\r?\n/gm, '').split('const config = window.')[0];
const WORLD = 'public/world', CLOCK = 'public/gameClock', SAVES = 'public/turnSaves';
const SAVED_ID = 'turnSave_fixture', UNDO = 'public/turnUndo';

function setup(live, archived) {
  const clock = { turn: 6, year: 4, month: 3, day: 24, advanceValue: 7, advanceUnit: 'days', revision: 22 };
  const oldClock = { ...clock, turn: 2, day: 1, revision: 4 };
  const currentWorld = { version: 1, squads: live, mapJson: '{"labels":[{"id":"current"}]}' };
  const oldWorld = { version: 1, squads: archived, mapJson: '{"labels":[{"id":"archived"}]}' };
  const docs = new Map(Object.entries({
    [WORLD]: currentWorld,
    [CLOCK]: clock,
    [SAVES]: { entries: [{ id: SAVED_ID, clock: oldClock }] },
    ['public/' + SAVED_ID]: { before: oldWorld, clock: oldClock },
    'users/player-current': { status: 'active', squadId: '1', role: 'player' },
    'applications/player-current': { applicantUid: 'player-current', status: 'approved' }
  }));
  const calls = [];
  const fake = {
    doc: (_, ...parts) => parts.join('/'),
    serverTimestamp: () => 123,
    async runTransaction(_, action) {
      const pending = [];
      const result = await action({
        get: async key => {
          calls.push(['get', key]);
          assert.equal(pending.length, 0, 'Firestore transactions must read before writing');
          return { exists: () => docs.has(key), data: () => structuredClone(docs.get(key)) };
        },
        set: (key, value) => pending.push(['set', key, value]),
        update: (key, value) => pending.push(['update', key, value]),
        delete: key => pending.push(['delete', key])
      });
      for (const [type, key, value] of pending) {
        calls.push([type, key]);
        if (type === 'delete') docs.delete(key);
        else if (type === 'set') docs.set(key, structuredClone(value));
        else docs.set(key, { ...docs.get(key), ...structuredClone(value) });
      }
      return result;
    }
  };
  const { api, turnStateHash } = new Function('fake', `
    const window = {}, createReconStore = () => ({api: {}});
    ${source}
    db = {}; state.user = {uid: 'master'}; state.profile = {role: 'master'};
    ({doc, serverTimestamp, runTransaction} = fake);
    return {api, turnStateHash};
  `)(fake);
  return {
    api, docs, calls, oldClock, oldWorld, currentWorld,
    async setUndo() {
      docs.set(UNDO, {
        before: oldWorld, clock: oldClock,
        afterHash: await turnStateHash(currentWorld.squads, currentWorld.mapJson, clock)
      });
    }
  };
}

const live = [
  { id: '1', n: 'Мост', ownerUid: 'player-current', npc: 0, reg: 'approved', statsRevision: 19, r: {food: 70} },
  { id: 'release', n: 'Свободный', npc: 1, statsRevision: 12 },
  { id: 'new-npc', n: 'Новый НИП', npc: 1 }
];
const archived = [
  { id: 1, ownerUid: 'player-old', npc: 1, reg: 'pending', statsRevision: 3, r: {food: 40} },
  { id: 'release', ownerUid: 'player-current', npc: 0, statsRevision: 4 },
  { id: 'old-only', ownerUid: 'player-current', npc: 0, statsRevision: 5 }
];

function checkCombined(squads) {
  assert.equal(squads.length, 3);
  assert.deepEqual(squads[0], {
    id: '1', ownerUid: 'player-current', npc: 0, reg: 'approved', statsRevision: 20, r: {food: 40}
  });
  assert.deepEqual(squads[1], { id: 'release', npc: 1, statsRevision: 13 });
  assert.deepEqual(squads[2], { id: 'old-only', npc: 1, statsRevision: 6 });
  assert.equal(squads.filter(s => s.ownerUid === 'player-current').length, 1);
}

test('restore keeps the current assignment while restoring historical world and squad data', async () => {
  const { api, docs, calls, currentWorld, oldClock, oldWorld } = setup(live, archived);
  const manifest = await api.listTurnSaves();
  const restored = await api.restoreTurnSave(SAVED_ID, manifest.expectedHash);
  checkCombined(restored.squads);
  checkCombined(docs.get(WORLD).squads);
  assert.equal(restored.mapJson, oldWorld.mapJson);
  assert.equal(restored.clock.turn, oldClock.turn);
  assert.equal(restored.clock.revision, 23);
  const safety = docs.get(SAVES).entries.at(-1);
  assert.equal(safety.kind, 'restore');
  assert.deepEqual(docs.get('public/' + safety.id).before.squads, currentWorld.squads);
  assert.equal(calls.some(([, key]) => /^(users|applications)\//.test(key)), false);
});

test('a missing current assigned squad blocks restore atomically with a useful message', async () => {
  const { api, docs, calls, setUndo } = setup([...live, {id: 'new', n: 'Форпост', ownerUid: 'player-new', npc: 0}], archived);
  await setUndo();
  const original = structuredClone(docs);
  const manifest = await api.listTurnSaves();
  await assert.rejects(api.restoreTurnSave(SAVED_ID, manifest.expectedHash), /Форпост.*более новое сохранение/);
  assert.deepEqual(docs, original);
  assert.equal(calls.some(([operation]) => operation !== 'get'), false);
});

test('legacy quick rollback preserves assignments with the same consistency checks', async () => {
  const { api, docs, setUndo } = setup(live, archived);
  await setUndo();
  checkCombined((await api.rollbackGameTurn()).squads);
  assert.equal(docs.has(UNDO), false);
  const blocked = setup([...live, {id: 'new', n: 'Форпост', ownerUid: 'player-new', npc: 0}], archived);
  await blocked.setUndo();
  const original = structuredClone(blocked.docs);
  await assert.rejects(blocked.api.rollbackGameTurn(), /Форпост.*более новое сохранение/);
  assert.deepEqual(blocked.docs, original);
});

test('a newer assignment changes the restore hash and must be reviewed before restoring', async () => {
  const { api, docs } = setup(live, archived);
  const manifest = await api.listTurnSaves();
  const changed = structuredClone(docs.get(WORLD));
  changed.squads[0].ownerUid = 'player-newer';
  docs.set(WORLD, changed);
  await assert.rejects(api.restoreTurnSave(SAVED_ID, manifest.expectedHash), /Обновите список/);
  const updatedManifest = await api.listTurnSaves();
  const restored = await api.restoreTurnSave(SAVED_ID, updatedManifest.expectedHash);
  assert.equal(restored.squads[0].ownerUid, 'player-newer');
});
