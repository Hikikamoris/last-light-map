const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const source = readFileSync(join(__dirname, '..', 'rp-social.js'), 'utf8');
const stateCode = source.slice(source.indexOf('  var studioTemplateBase'), source.indexOf('  function applyPrivateTemplate'));
const operationCode = source.slice(source.indexOf('  function loadStudioTemplate'), source.indexOf('  function studioPoint'));

function fixture({ locks = true } = {}) {
  const initial = { id: 'custom-test', name: 'Шаблон', title: 'Исходный', description: '', symbol: 'post', design: 'figures', color: '#112233', caption: '' };
  let text = JSON.stringify([initial]), tail = Promise.resolve(), seq = 0, lockCount = 0;
  const localStorage = { getItem: () => text, setItem: (_, next) => { text = next; } };
  const request = (_, operation) => {
    lockCount++;
    const next = tail.then(operation);
    tail = next.catch(() => {});
    return next;
  };
  function tab() {
    const env = { localStorage, navigator: locks ? { locks: { request } } : {}, window: { crypto: { randomUUID: () => 'token-' + (++seq) } } };
    return new Function('env', `
      const PRIVATE_DESIGNS_KEY = 'templates';
      const { localStorage, navigator, window } = env;
      const document = { querySelector() { return null; } };
      const shapes = [{ t: 'o' }];
      const parseStudioDesign = value => value === 'figures' ? shapes : null;
      const decodeMarkerDesign = () => shapes;
      const serializeStudioDesign = () => 'figures';
      const encodeMarkerDesign = () => 'post';
      const validPrivateColor = value => value;
      const renderMarkerStudio = () => {};
      const toast = () => {};
      let studioState, studioTool, studioUndo, studioRedo, studioHistoryBaseline;
      const studioSnapshot = () => JSON.stringify(studioState);
      ${stateCode}
      ${operationCode}
      loadStudioTemplate(loadCustomMarkerTemplates()[0]);
      return {
        update(values) { Object.assign(studioState, values); },
        save: saveStudioTemplate,
        remove: removeStudioTemplate,
        base() { return studioTemplateBase; },
        notice() { return studioTemplateNotice; }
      };
    `)(env);
  }
  return { tab, recorded: () => JSON.parse(text), lockCount: () => lockCount };
}

test('concurrent saves reject the stale version, preserving the other tab and the local draft', async () => {
  const { tab, recorded, lockCount } = fixture();
  const a = tab(), b = tab();
  a.update({ title: 'Первая вкладка' });
  b.update({ caption: 'Только мой черновик' });
  const [first, second] = await Promise.all([a.save(), b.save()]);
  assert.equal(lockCount(), 2);
  assert(first);
  assert.equal(second, null);
  assert.equal(recorded()[0].title, 'Первая вкладка');
  assert.equal(recorded()[0].caption, '');
  assert.match(b.notice(), /изменён в другой вкладке/);
  const copy = await b.save(true);
  assert.notEqual(copy.id, first.id);
  assert.equal(copy.caption, 'Только мой черновик');
  assert.equal(recorded().length, 2);
});

test('stale deletion is rejected and a deleted template cannot be silently resurrected', async () => {
  const { tab, recorded } = fixture();
  const a = tab(), b = tab();
  a.update({ description: 'Новая версия' });
  await a.save();
  await assert.rejects(b.remove('custom-test', b.base()), /изменён или удалён/);
  assert.equal(recorded()[0].description, 'Новая версия');
  await a.remove('custom-test', a.base());
  b.update({ title: 'Мой несохранённый заголовок' });
  assert.equal(await b.save(), null);
  assert.match(b.notice(), /удалён в другой вкладке/);
  assert.deepEqual(recorded(), []);
  const copy = await b.save(true);
  assert.notEqual(copy.id, 'custom-test');
  assert.equal(copy.title, 'Мой несохранённый заголовок');
});

test('without Web Locks the same-tab save and later stale checks still work', async () => {
  const { tab, recorded } = fixture({ locks: false });
  const a = tab(), b = tab();
  a.update({ title: 'Актуально' });
  assert(await a.save());
  assert.equal(await b.save(), null);
  assert.equal(recorded()[0].title, 'Актуально');
});
