'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const appSource = readFileSync(join(__dirname, '..', 'firebase-auth.js'), 'utf8')
  .replace(/^import .*\r?\n/gm, '').split('const config = window.')[0];
const rules = readFileSync(join(__dirname, '..', 'firestore.rules'), 'utf8');
const PENDING = 'Ожидает вердикта';

function auth(role, uid, storage) {
  return new Function('fake', 'role', 'uid', `
    const window = {};
    const createReconStore = () => ({ api: {} });
    ${appSource}
    db = fake.db;
    state.user = { uid };
    state.profile = { role, status: 'active' };
    ({ doc, runTransaction, serverTimestamp } = fake);
    return api;
  `)(storage, role, uid);
}

function mockDatabase(initial) {
  let record = { ...initial }, queue = Promise.resolve(), tick = 0;
  const db = {};
  return {
    db, doc: (_, ...segments) => segments.join('/'),
    serverTimestamp: () => ++tick,
    read: () => ({ ...record }),
    runTransaction(_, body) {
      const result = queue.then(async () => {
        let update = null;
        const tx = {
          get: async ref => {
            assert.equal(ref, 'orders/test');
            const data = { ...record };
            return { exists: () => true, data: () => data };
          },
          update: (ref, patch) => { assert.equal(ref, 'orders/test'); update = { ...patch }; },
        };
        await body(tx);
        if (update) record = { ...record, ...update };
      });
      queue = result.catch(() => {});
      return result;
    },
  };
}

test('stale verdicts and order edits fail; a verified order can only reopen deliberately', async () => {
  // Old orders may have neither status nor verdict.
  const db = mockDatabase({ authorUid: 'player', text: 'Разведать мост' });
  const player = auth('player', 'player', db);
  const a = auth('master', 'master-a', db);
  const b = auth('owner', 'master-b', db);

  const old = a.orderSnapshot(db.read());
  assert.equal(old.status, PENDING);
  await player.updateWallEntry('test', 'order', 'Разведать северный мост', old);
  await assert.rejects(a.decideOrder('test', 'Принято', 'Старый текст', old), /изменился/);

  const current = a.orderSnapshot(db.read());
  const outcomes = await Promise.allSettled([
    a.decideOrder('test', 'Принято', 'Доклад принят', current),
    b.decideOrder('test', 'Отклонено', 'Второй мастер', current),
  ]);
  assert.deepEqual(outcomes.map(result => result.status), ['fulfilled', 'rejected']);
  assert.equal(db.read().verdict, 'Доклад принят');

  const decided = a.orderSnapshot(db.read());
  await assert.rejects(player.updateWallEntry('test', 'order', 'Переписанный приказ', decided), /уже вынес вердикт/);
  await assert.rejects(a.updateWallEntry('test', 'order', 'Уточнённый приказ', decided), /подтвердите отмену/);
  await a.updateWallEntry('test', 'order', decided.text, decided, true);
  assert.equal(db.read().verdict, 'Доклад принят');

  // A master may deliberately revise the current verdict without changing the order.
  await b.decideOrder('test', 'Отклонено', 'Обновлённый вердикт', decided);
  assert.equal(db.read().verdict, 'Обновлённый вердикт');
  await assert.rejects(a.updateWallEntry('test', 'order', 'Уточнённый приказ', decided, true), /изменился/);
  await a.updateWallEntry('test', 'order', 'Уточнённый приказ', a.orderSnapshot(db.read()), true);
  assert.deepEqual(a.orderSnapshot(db.read()), { text: 'Уточнённый приказ', status: PENDING, verdict: '' });
  assert.equal(db.read().reviewedBy, '');
});

test('Firestore emulator: author edit is restricted to pending orders and stale verdicts cannot win', {
  skip: !process.env.FIRESTORE_EMULATOR_HOST,
}, async () => {
  const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
  const { doc, getDoc, runTransaction, serverTimestamp, setDoc, updateDoc } = require('firebase/firestore');
  const env = await initializeTestEnvironment({ projectId: 'demo-last-light-rules', firestore: { rules } });
  try {
    await env.withSecurityRulesDisabled(async context => {
      const adminDb = context.firestore();
      for (const [uid, role] of [['p', 'player'], ['m', 'master'], ['o', 'owner']]) {
        await setDoc(doc(adminDb, 'users', uid), { uid, role, status: 'active' });
      }
      // Historical absence of status/verdict, and a historical verdict with no status.
      await setDoc(doc(adminDb, 'orders', 'test'), { authorUid: 'p', text: 'Приказ' });
      await setDoc(doc(adminDb, 'orders', 'legacy'), { authorUid: 'p', text: 'Приказ', verdict: 'Уже рассмотрен' });
    });
    const playerDb = env.authenticatedContext('p').firestore();
    const masterDb = env.authenticatedContext('m').firestore();
    const ownerDb = env.authenticatedContext('o').firestore();
    const m = auth('master', 'm', { db: masterDb, doc, runTransaction, serverTimestamp });
    const o = auth('owner', 'o', { db: ownerDb, doc, runTransaction, serverTimestamp });
    const playerOrder = doc(playerDb, 'orders', 'test');
    const masterOrder = doc(masterDb, 'orders', 'test');
    const original = (await getDoc(masterOrder)).data();

    await assertSucceeds(updateDoc(playerOrder, { text: 'Уточнение' }));
    await assertFails(updateDoc(doc(playerDb, 'orders', 'legacy'), { text: 'Правка после вердикта' }));
    await assert.rejects(m.decideOrder('test', 'Принято', 'Неактуально', original), /изменился/);
    const current = (await getDoc(masterOrder)).data();
    const decisions = await Promise.allSettled([
      m.decideOrder('test', 'Принято', 'Первый вердикт', current),
      o.decideOrder('test', 'Отклонено', 'Второй вердикт', current),
    ]);
    assert.equal(decisions.filter(item => item.status === 'fulfilled').length, 1);
    assert.match(decisions.find(item => item.status === 'rejected').reason.message, /изменился/);
    await assertFails(updateDoc(playerOrder, { text: 'Правка после вердикта' }));
    await assertFails(updateDoc(masterOrder, { text: 'Подмена текста без сброса вердикта' }));
    await assertSucceeds(m.updateWallEntry('test', 'order', 'Новый текст', (await getDoc(masterOrder)).data(), true));
    assert.equal((await getDoc(masterOrder)).data().status, PENDING);
    await assertSucceeds(updateDoc(playerOrder, { text: 'Уточнение после возврата на рассмотрение' }));
  } finally {
    await env.cleanup();
  }
});
