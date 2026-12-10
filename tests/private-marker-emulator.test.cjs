'use strict';

const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');

test('Firestore emulator: full private marker description and custom design respect the existing recipient list', {
  skip: !process.env.FIRESTORE_EMULATOR_HOST,
}, async () => {
  const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
  const { getDocs, getDoc, doc, collection, setDoc, serverTimestamp } = require('firebase/firestore');
  const rules = readFileSync(join(__dirname, '..', 'firestore.rules'), 'utf8');
  const source = readFileSync(join(__dirname, '..', 'firebase-auth.js'), 'utf8')
    .replace(/^import .*\r?\n/gm, '').split('const config = window.')[0];
  const env = await initializeTestEnvironment({ projectId: 'demo-last-light-marker', firestore: { rules } });
  try {
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      for (const [uid, role] of [['host', 'master'], ['intended', 'player'], ['other', 'player']]) {
        await setDoc(doc(db, 'users', uid), { uid, role, status: 'active' });
      }
    });
    const db = env.authenticatedContext('host').firestore();
    const api = new Function('database', 'deps', `
      const window = {};
      const createReconStore = () => ({ api: {} });
      ${source}
      db = database;
      state.user = { uid: 'host' };
      state.profile = { role: 'master', status: 'active' };
      ({ doc, collection, setDoc, serverTimestamp } = deps);
      return api;
    `)(db, { doc, collection, setDoc, serverTimestamp });
    const description = 'А'.repeat(590) + ' КОНЕЦ ОПИСАНИЯ';
    const design = JSON.stringify({ v: 1, shapes: [{ t: 'c', x: 40, y: 50, s: 9, r: 0, fill: true }] });
    await assertSucceeds(api.createPrivateMarker({
      x: 250, y: 350, title: 'Личная метка', description, design, visibleTo: ['intended'],
    }));
    const docs = (await getDocs(collection(db, 'privateMapMarkers'))).docs;
    assert.equal(docs.length, 1);
    const data = docs[0].data();
    assert.equal(data.description, description);
    assert.ok(data.design);
    assert.deepEqual(data.visibleTo, ['intended']);
    const intended = env.authenticatedContext('intended').firestore();
    const other = env.authenticatedContext('other').firestore();
    const actual = await assertSucceeds(getDoc(doc(intended, 'privateMapMarkers', docs[0].id)));
    assert.equal(actual.data().description, description);
    assert.equal(actual.data().design, data.design);
    await assertFails(getDoc(doc(other, 'privateMapMarkers', docs[0].id)));
    // Previous clients can still store a marker without a separate design field.
    const { design: discarded, ...legacy } = data;
    await assertSucceeds(setDoc(doc(db, 'privateMapMarkers', 'legacy'), legacy));
    await assertFails(setDoc(doc(db, 'privateMapMarkers', 'invalid'), { ...legacy, design: 42 }));
  } finally {
    await env.cleanup();
  }
});

test('Firestore emulator: master map preview reads exactly the selected player’s marker set', {
  skip: !process.env.FIRESTORE_EMULATOR_HOST,
}, async () => {
  const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
  const { getDocs, doc, collection, setDoc, query, where, limit, onSnapshot } = require('firebase/firestore');
  const rules = readFileSync(join(__dirname, '..', 'firestore.rules'), 'utf8');
  const source = readFileSync(join(__dirname, '..', 'firebase-auth.js'), 'utf8')
    .replace(/^import .*\r?\n/gm, '').split('const config = window.')[0];
  const env = await initializeTestEnvironment({ projectId: 'demo-last-light-preview', firestore: { rules } });
  try {
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      for (const [uid, role, status] of [['host','master','active'], ['alice','player','active'], ['bob','player','active'], ['visitor','player','visitor']]) {
        await setDoc(doc(db,'users',uid),{role,status,displayName:uid});
      }
      for (const [id,visibleTo] of [['alice-only',['alice']], ['bob-only',['bob']], ['shared',['alice','bob']]]) {
        await setDoc(doc(db,'privateMapMarkers',id),{visibleTo});
      }
    });
    function makeApi(db, uid, role) {
      return new Function('database', 'deps', 'uid', 'role', `
        const window = {};
        const createReconStore = () => ({ api: {} });
        ${source}
        db = database;
        state.user = { uid };
        state.profile = { role, status: 'active' };
        ({ doc, collection, getDocs, query, where, limit, onSnapshot } = deps);
        return api;
      `)(db,{doc,collection,getDocs,query,where,limit,onSnapshot},uid,role);
    }
    const host = makeApi(env.authenticatedContext('host').firestore(),'host','master');
    const active = await host.listMapPreviewPlayers();
    assert.deepEqual(active.map(x=>[x.id,x.status]).sort(),[['alice','active'],['bob','active'],['visitor','visitor']]);
    const aliceDb = env.authenticatedContext('alice').firestore();
    const aliceApi = makeApi(aliceDb,'alice','player');
    await assert.rejects(aliceApi.listMapPreviewPlayers());
    assert.throws(()=>aliceApi.watchMapPreviewMarkers('bob',()=>{},()=>{}));
    const markerQuery = uid => query(collection(aliceDb,'privateMapMarkers'),where('visibleTo','array-contains',uid),limit(200));
    const aliceDocs = await assertSucceeds(getDocs(markerQuery('alice')));
    await assertFails(getDocs(markerQuery('bob')));
    await assertFails(getDocs(collection(aliceDb,'privateMapMarkers')));
    const signedOut = env.unauthenticatedContext().firestore();
    await assertFails(getDocs(query(collection(signedOut,'privateMapMarkers'),where('visibleTo','array-contains','alice'),limit(200))));
    let stop=()=>{};
    try {
      const preview = await new Promise((resolve,reject) => { stop=host.watchMapPreviewMarkers('alice',resolve,reject); });
      assert.deepEqual(preview.map(marker=>marker.id),aliceDocs.docs.map(d=>d.id));
      assert.deepEqual(preview.map(marker=>marker.id),['alice-only','shared']);
    } finally { stop(); }
  } finally { await env.cleanup(); }
});
