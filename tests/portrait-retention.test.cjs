const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const source = readFileSync(join(__dirname, '..', 'firebase-auth.js'), 'utf8')
  .replace(/^import .*\r?\n/gm, '')
  .split('const config = window.')[0];
const worldKey = 'public/world';
const indexKey = 'public/turnSaves';
const undoKey = 'public/turnUndo';
const savedKey = 'public/turnSave_existing-1';
const portrait = 'portrait_123456789abcd';
const portraitKey = 'public/' + portrait;
const clock = { turn: 1, year: 1, month: 3, day: 1, advanceValue: 7, advanceUnit: 'days' };
const makeWorld = (referenced) => ({
  squads: [{ id: 's1', mem: referenced ? [{ dossier: { portrait: { id: portrait } } }] : [] }],
  mapJson: JSON.stringify({ lines: [], zones: [], labels: [], pts: [] }),
  version: 1
});

function start() {
  const docs = new Map([
    [worldKey, makeWorld(false)],
    ['public/gameClock', clock],
    [portraitKey, { kind: 'characterPortrait', image: 'data:image/png;base64,AA==' }]
  ]);
  const getDoc = async (key) => ({
    exists: () => docs.has(key),
    data: () => structuredClone(docs.get(key))
  });
  const deps = {
    doc: (_, ...keys) => keys.join('/'),
    getDoc,
    serverTimestamp: () => 1,
    async runTransaction(_, callback) {
      const writes = [];
      const result = await callback({
        get: async (key) => {
          assert.equal(writes.length, 0, 'Firestore transaction reads must precede writes');
          return getDoc(key);
        },
        set: (key, value) => writes.push(() => docs.set(key, structuredClone(value))),
        update: (key, value) => writes.push(() => docs.set(key, { ...docs.get(key), ...structuredClone(value) })),
        delete: (key) => writes.push(() => docs.delete(key))
      });
      for (const write of writes) write();
      return result;
    }
  };
  const api = new Function('window', 'deps', `
    const createReconStore = () => ({api: {}});
    ${source}
    db = {};
    state.user = {uid: 'test-owner'};
    state.profile = {role: 'owner'};
    ({doc, getDoc, runTransaction, serverTimestamp} = deps);
    return api;
  `)({}, deps);
  return { docs, api };
}

test('a portrait referenced in the current world cannot be deleted', async () => {
  const { docs, api } = start();
  docs.set(worldKey, makeWorld(true));
  assert.equal(await api.deleteCharacterPortrait(portrait), false);
  assert.equal(docs.has(portraitKey), true);
});

test('a portrait in a retained turn snapshot can still be read after restore', async () => {
  const { docs, api } = start();
  docs.set(indexKey, { entries: [{ id: savedKey.split('/')[1], clock }] });
  docs.set(savedKey, { before: makeWorld(true), clock });
  assert.equal(await api.deleteCharacterPortrait(portrait), false);
  const archive = await api.listTurnSaves();
  await api.restoreTurnSave(archive.entries[0].id, archive.expectedHash);
  assert.equal((await api.readCharacterPortrait(portrait)).size, 1);
});

test('a legacy rollback also keeps its referenced portrait', async () => {
  const { docs, api } = start();
  // The legacy rollback can still be restored even when a normal archive exists.
  docs.set(indexKey, { entries: [{ id: savedKey.split('/')[1], clock }] });
  docs.set(savedKey, { before: makeWorld(false), clock });
  docs.set(undoKey, { before: makeWorld(true), clock });
  assert.equal(await api.deleteCharacterPortrait(portrait), false);
  assert.equal(docs.has(portraitKey), true);
});

test('cleanup deletes an unreferenced portrait without altering the stored turn', async () => {
  const { docs, api } = start();
  const saved = { before: makeWorld(false), clock };
  docs.set(indexKey, { entries: [{ id: savedKey.split('/')[1], clock }] });
  docs.set(savedKey, saved);
  assert.equal(await api.deleteCharacterPortrait(portrait), true);
  assert.equal(docs.has(portraitKey), false);
  assert.deepEqual(docs.get(savedKey), saved);
});

test('cleanup does not delete when archive metadata cannot be verified', async () => {
  const { docs, api } = start();
  docs.set(indexKey, { entries: [{ id: 'invalid' }] });
  assert.equal(await api.deleteCharacterPortrait(portrait), false);
  assert.equal(docs.has(portraitKey), true);
});
