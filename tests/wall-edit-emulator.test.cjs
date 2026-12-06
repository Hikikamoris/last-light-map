'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

test('Firestore emulator: concurrent Wall edits reject a stale broadcast while preserving its audience', {
  skip: !process.env.FIRESTORE_EMULATOR_HOST,
}, async () => {
  const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
  const { doc, getDoc, runTransaction, serverTimestamp, setDoc } = require('firebase/firestore');
  const source = readFileSync(join(__dirname, '..', 'firebase-auth.js'), 'utf8')
    .replace(/^import .*\r?\n/gm, '').split('const config = window.')[0];
  const rules = readFileSync(join(__dirname, '..', 'firestore.rules'), 'utf8');
  const env = await initializeTestEnvironment({ projectId: 'demo-last-light-wall-edit', firestore: { rules } });
  function client(uid, role) {
    const database = env.authenticatedContext(uid).firestore();
    const api = new Function('database', 'uid', 'role', 'deps', `
      const window = {};
      const createReconStore = () => ({ api: {} });
      ${source}
      db = database;
      state.user = { uid };
      state.profile = { role, status: 'active' };
      ({ doc, runTransaction, serverTimestamp } = deps);
      return api;
    `)(database, uid, role, { doc, runTransaction, serverTimestamp });
    return { api, ref: doc(database, 'broadcasts', 'selected') };
  }
  try {
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      for (const [uid, role] of [['first', 'master'], ['second', 'owner'], ['chosen', 'player']]) {
        await setDoc(doc(db, 'users', uid), { uid, role, status: 'active' });
      }
      await setDoc(doc(db, 'broadcasts', 'selected'), {
        authorUid: 'first', senderName: 'Ведущий', channel: 'События',
        text: 'Первый текст', audience: 'selected', visibleTo: ['chosen'], status: 'Событие',
      });
    });
    const first = client('first', 'master');
    const second = client('second', 'owner');
    const guest = client('outside', 'player');
    const firstView = (await getDoc(first.ref)).data();
    const secondView = (await getDoc(second.ref)).data();
    const result = await Promise.allSettled([
      first.api.updateWallEntry('selected', 'broadcast', 'Правка первой вкладки', first.api.wallEditSnapshot(firstView)),
      second.api.updateWallEntry('selected', 'broadcast', 'Правка второй вкладки', second.api.wallEditSnapshot(secondView)),
    ]);
    const outcome = result.map(value => value.status);
    assert.equal(outcome.filter(status => status === 'fulfilled').length, 1);
    assert.equal(result.find(value => value.status === 'rejected').reason.code, 'wall-edit-conflict');
    const winner = outcome[0] === 'fulfilled' ? 'Правка первой вкладки' : 'Правка второй вкладки';
    assert.deepEqual(await getDoc(first.ref).then(snapshot => {
      const { text, audience, visibleTo } = snapshot.data();
      return { text, audience, visibleTo };
    }), { text: winner, audience: 'selected', visibleTo: ['chosen'] });
    await assert.rejects(() => getDoc(guest.ref), { code: 'permission-denied' });
  } finally {
    await env.cleanup();
  }
});
