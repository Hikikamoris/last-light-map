const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const source = readFileSync(join(__dirname, '..', 'firebase-auth.js'), 'utf8')
  .replace(/^import .*\r?\n/gm, '').split('const config = window.')[0];

function fixture(role = 'master') {
  const time = (n) => ({ seconds: 123, nanoseconds: n });
  const documents = new Map([
    ['posts/shared-id', { text: 'Начало', authorUid: 'writer', updatedAt: time(1) }],
    ['broadcasts/shared-id', { text: 'Объявление', audience: 'selected', visibleTo: ['one'], updatedAt: time(2) }],
    ['orders/shared-id', { text: 'Приказ', authorUid: 'writer', status: 'Ожидает вердикта', verdict: '' }]
  ]);
  let writes = 0, tick = 3;
  const deps = {
    doc: (_, ...parts) => parts.join('/'),
    serverTimestamp: () => time(tick++),
    async runTransaction(_, callback) {
      const queued = [];
      const result = await callback({
        get: async (key) => ({ exists: () => documents.has(key), data: () => structuredClone(documents.get(key)) }),
        update: (key, patch) => queued.push(() => {
          writes++;
          documents.set(key, { ...documents.get(key), ...structuredClone(patch) });
        })
      });
      queued.forEach((write) => write());
      return result;
    }
  };
  const api = new Function('window', 'deps', 'role', `const createReconStore = () => ({ api: {} });
    ${source}
    db = {};
    state.user = {uid: 'writer'};
    state.profile = {role};
    ({doc, runTransaction, serverTimestamp} = deps);
    return api;
  `)({}, deps, role);
  return { api, documents, writes: () => writes };
}

test('post edits use a base snapshot and reject a stale second save without overwriting', async () => {
  const { api, documents, writes } = fixture();
  const initial = api.wallEditSnapshot(documents.get('posts/shared-id'));
  assert.deepEqual(initial, { text: 'Начало', revision: '123:1' });
  await api.updateWallEntry('shared-id', 'post', 'Первая вкладка', initial);
  let latest;
  await assert.rejects(
    api.updateWallEntry('shared-id', 'post', 'Черновик второй вкладки', initial),
    (err) => {
      latest = err.latest;
      return err.code === 'wall-edit-conflict';
    }
  );
  assert.equal(latest.text, 'Первая вкладка');
  assert.equal(documents.get('posts/shared-id').text, 'Первая вкладка');
  assert.equal(writes(), 1);
  await api.updateWallEntry('shared-id', 'post', 'Правка после проверки', latest);
  assert.equal(documents.get('posts/shared-id').text, 'Правка после проверки');
  assert.equal(writes(), 2);
});

test('broadcast revision protects unchanged text and editing preserves the audience', async () => {
  const { api, documents, writes } = fixture();
  const path = 'broadcasts/shared-id';
  const initial = api.wallEditSnapshot(documents.get(path));
  documents.set(path, { ...documents.get(path), updatedAt: { seconds: 124, nanoseconds: 2 } });
  await assert.rejects(api.updateWallEntry('shared-id', 'broadcast', 'Новый текст', initial), { code: 'wall-edit-conflict' });
  const latest = api.wallEditSnapshot(documents.get(path));
  await api.updateWallEntry('shared-id', 'broadcast', latest.text, latest);
  assert.equal(writes(), 0);
  await api.updateWallEntry('shared-id', 'broadcast', 'Новый текст', latest);
  assert.equal(documents.get(path).audience, 'selected');
  assert.deepEqual(documents.get(path).visibleTo, ['one']);
  assert.equal(documents.get('posts/shared-id').text, 'Начало');
});

test('editing a publication requires a valid base and the master role', async () => {
  const { api, documents, writes } = fixture();
  await assert.rejects(api.updateWallEntry('shared-id', 'post', 'Текст'), /откройте публикацию/);
  const base = api.wallEditSnapshot(documents.get('posts/shared-id'));
  documents.delete('posts/shared-id');
  await assert.rejects(api.updateWallEntry('shared-id', 'post', 'Текст', base), /больше недоступна/);
  assert.equal(writes(), 0);
  const player = fixture('player');
  await assert.rejects(player.api.updateWallEntry('shared-id', 'post', 'Текст', base), /только мастер/);
  assert.equal(player.writes(), 0);

  const order = player.api.orderSnapshot(player.documents.get('orders/shared-id'));
  await player.api.updateWallEntry('shared-id', 'order', 'Обновлённый приказ', order);
  assert.equal(player.documents.get('orders/shared-id').text, 'Обновлённый приказ');
});
