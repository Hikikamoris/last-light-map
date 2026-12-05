'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const rules = readFileSync(join(__dirname, '..', 'firestore.rules'), 'utf8');

test('turn snapshots are excluded from public reads and collection queries', () => {
  assert.match(rules, /function isTurnArchiveDocument\(document\)\s*\{\s*return document in \['turnSaves', 'turnUndo'\] \|\| document\.matches\('turnSave_\.\*'\);/);
  const block = rules.match(/match \/public\/\{document\}\s*\{([^}]+)\}/);
  assert.ok(block);
  assert.match(block[1], /allow get: if !isTurnArchiveDocument\(document\) \|\| isMaster\(\);/);
  assert.match(block[1], /allow list, write: if isMaster\(\);/);
  assert.doesNotMatch(block[1], /allow\s+read\s*:/);
});

// Optional integration check: run with the Firestore emulator and
// @firebase/rules-unit-testing + firebase available in Node's module path.
test('Firestore emulator: archive stays private without breaking turn transactions', {
  skip: !process.env.FIRESTORE_EMULATOR_HOST,
}, async () => {
  const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
  const { collection, doc, getDoc, getDocs, runTransaction, setDoc } = require('firebase/firestore');
  const env = await initializeTestEnvironment({ projectId: 'demo-last-light-rules', firestore: { rules } });
  try {
    const archive = ['turnSaves', 'turnUndo', 'turnSave_test-123'];
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      for (const role of ['player', 'master', 'owner']) {
        await setDoc(doc(db, 'users', role), { uid: role, role, status: 'active' });
      }
      for (const id of [...archive, 'world', 'gameClock', 'gameRules', 'portrait_test', 'rulemediaTest', 'turnSave_prune-master', 'turnSave_prune-owner']) {
        await setDoc(doc(db, 'public', id), { auditFixture: true });
      }
    });
    for (const context of [env.unauthenticatedContext(), env.authenticatedContext('player')]) {
      const db = context.firestore();
      for (const id of archive) await assertFails(getDoc(doc(db, 'public', id)));
      for (const id of ['world', 'gameClock', 'gameRules', 'portrait_test', 'rulemediaTest']) {
        await assertSucceeds(getDoc(doc(db, 'public', id)));
      }
      await assertFails(getDocs(collection(db, 'public')));
      await assertFails(setDoc(doc(db, 'public', 'turnSave_unauthorized'), {}));
    }
    for (const role of ['master', 'owner']) {
      const db = env.authenticatedContext(role).firestore();
      await assertSucceeds(runTransaction(db, async tx => {
        const docs = [...archive, 'world', 'gameClock'].map(id => doc(db, 'public', id));
        for (const ref of docs) assert.ok((await tx.get(ref)).exists());
        tx.set(doc(db, 'public', 'turnSave_' + role), { auditFixture: true });
        tx.set(docs[0], { entries: [] });
        tx.set(docs[3], { squads: [] });
        tx.set(docs[4], { turn: 2 });
        tx.set(docs[1], { auditFixture: true });
        tx.delete(doc(db, 'public', 'turnSave_prune-' + role));
      }));
    }
  } finally {
    await env.cleanup();
  }
});
