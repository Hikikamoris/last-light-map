const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const read = (name) => readFileSync(join(__dirname, '..', name), 'utf8');
const auth = read('firebase-auth.js');
const source = auth.slice(auth.indexOf('let initializeApp'), auth.indexOf('const config = window.'));

function harness() {
  const listeners = [], accepted = [], reads = [], timers = new Map(), emitted = [];
  const ids = Array.from({ length: 30 }, (_, i) => String(i));
  let id = 0, allowed = new Set(), pending = [];
  const context = {
    window: { dispatchEvent: (event) => emitted.push(event) },
    CustomEvent: class { constructor(type, { detail }) { Object.assign(this, { type, detail }); } },
    createReconStore: () => ({
      api: {}, suspend() {}, sync() {}, acceptShared(snap) { accepted.push(snap.docs.map((d) => d.id)); }, sharedFailure() {}
    }),
    isReconRecord: (id) => id.startsWith('recon-v1-'),
    reconSectorIds: ids, sectorCount: ids.length, queueMicrotask,
    setTimeout: (fn, ms) => { timers.set(++id, { fn, ms }); return id; },
    clearTimeout: (id) => timers.delete(id),
    hooks: {
      doc: (_, ...p) => p.join('/'),
      collection: (_, name) => name,
      query: (...args) => args,
      orderBy: (...args) => args,
      limit: (...args) => args,
      where: (...args) => args,
      onSnapshot: (target, ...args) => {
        const row = { target, next: args.at(-2), error: args.at(-1), stopped: false };
        listeners.push(row);
        return () => { row.stopped = true; };
      },
      getDocFromServer: (ref) => {
        reads.push(ref);
        const key = ref.split('recon-v1-')[1];
        return new Promise((resolve, reject) => {
          const readable = allowed.has(key);
          pending.push(() => readable
            ? resolve({ exists: () => true, id: key })
            : reject({ code: 'permission-denied' }));
        });
      }
    }
  };
  runInNewContext(read('recon-access.js').replace('export async','async') + '\n' + source + `
    db = {};
    ({doc, collection, query, orderBy, limit, where, onSnapshot, getDocFromServer} = hooks);
    state.user = {uid:'player-a'};
    state.profile = {role:'player',status:'active'};
    this.session = state;
  `, context);
  function pulse() { return listeners.findLast((l) => l.target === 'public/reconPulse_'+context.session.user.uid); }
  function denyPrivate() {
    listeners.findLast((l) => Array.isArray(l.target) && l.target[0] === 'broadcasts' && l.target[1]?.[1] === 'array-contains')
      .error({code:'permission-denied'});
  }
  function fire(ms) {
    const row = [...timers].find(([, entry]) => entry.ms === ms);
    assert.ok(row, 'expected timer '+ms);
    timers.delete(row[0]);
    row[1].fn();
  }
  async function finish() {
    const batch = pending;
    pending = [];
    batch.forEach((fn) => fn());
    await new Promise((resolve) => setImmediate(resolve));
  }
  return { context, listeners, accepted, reads, pulse, denyPrivate, finish, fire, timers, emitted,
    grant(...keys) { allowed = new Set(keys); } };
}
function snapshot(updatedAt, fromCache = false, hasPendingWrites = false) {
  return { metadata: { fromCache, hasPendingWrites }, exists: () => updatedAt !== null,
    data: () => ({ updatedAt: { seconds: updatedAt, nanoseconds: 0 } }) };
}

test('wall streams survive repeated snapshots in the same session, but change on role/account switch', () => {
  const h = harness(), { context: c, listeners: list } = h;
  c.startWallListeners();
  assert.equal(list.length, 4);
  c.session.application = {status:'pending'};
  c.startWallListeners();
  assert.equal(list.length, 4);
  assert.ok(list.every((l) => !l.stopped));
  c.session.profile = { role: 'master' };
  c.startWallListeners();
  assert.ok(list.slice(0,4).every((l) => l.stopped));
  assert.equal(list.length, 7);
  c.session.profile = { role: 'owner' };
  c.startWallListeners();
  assert.equal(list.length, 7);
  const stale = list[5];
  c.clearListeners();
  c.session.user = {uid:'player-b'};
  c.session.profile = {role:'player'};
  c.startWallListeners();
  assert.equal(list.length, 11);
  const events = h.emitted.length;
  stale.next({docs:[{id:'old-order',data:()=>({text:'old'})}]});
  assert.equal(h.emitted.length, events, 'late callbacks cannot publish the previous role or session');
});

test('first server signal starts one scan; later grants and revocations are still picked up', async () => {
  const h = harness();
  h.context.startWallListeners();
  h.denyPrivate();
  const p = h.pulse();
  p.next(snapshot(null, true));
  p.next(snapshot(1, false, true));
  assert.equal(h.reads.length, 0);
  p.next(snapshot(1));
  assert.equal(h.reads.length, 30);
  p.next(snapshot(1)); // unchanged metadata transition
  await h.finish();
  assert.equal(h.reads.length, 30);
  assert.deepEqual(JSON.parse(JSON.stringify(h.accepted)), [[]]);

  h.grant('4');
  p.next(snapshot(2));
  assert.equal(h.reads.length, 60);
  await h.finish();
  assert.deepEqual(JSON.parse(JSON.stringify(h.accepted.at(-1))), ['4']);
  h.grant();
  p.next(snapshot(3));
  assert.equal(h.reads.length, 90);
  await h.finish();
  assert.deepEqual(JSON.parse(JSON.stringify(h.accepted.at(-1))), []);
  h.fire(900000);
  assert.equal(h.reads.length, 120);
  await h.finish();
});

test('signal during an in-flight scan replaces stale results; a slow initial signal cannot stall loading', async () => {
  const h = harness();
  h.context.startWallListeners();
  h.denyPrivate();
  h.grant('4');
  h.fire(1000);
  assert.equal(h.reads.length, 30);
  h.grant();
  h.pulse().next(snapshot(2));
  await h.finish();
  assert.equal(h.accepted.length, 0);
  assert.equal(h.reads.length, 60);
  await h.finish();
  assert.deepEqual(JSON.parse(JSON.stringify(h.accepted)), [[]]);
});

test('a signal listener error still starts one scan, and changing account cancels pending work', async () => {
  const h = harness();
  h.context.startWallListeners();
  h.denyPrivate();
  h.pulse().error({code:'unavailable'});
  assert.equal(h.reads.length, 30);
  h.context.clearListeners();
  h.context.session.user = {uid:'player-b'};
  h.context.startWallListeners();
  await h.finish();
  assert.equal(h.accepted.length, 0);
  assert.equal(h.timers.size, 0);
});
