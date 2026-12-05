'use strict';

const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const html = readFileSync(join(__dirname, '..', 'app.html'), 'utf8');
const source = html.slice(html.indexOf('var MAP_KEYS='), html.indexOf('function me(){'));
const blank = { lines: [], zones: [], labels: [], pts: [], zoneTypes: [] };
const storage = (records = new Map()) => ({
  records, get length() { return records.size; }, key: i => [...records.keys()][i] ?? null,
  getItem: k => records.get(k) ?? null, setItem: (k,v) => records.set(k,v), removeItem: k => records.delete(k),
});
let id = 0;
function open(local, session = storage(), uid = 'master', initialLabel) {
  const state = { ...structuredClone(blank), squads: [] };
  const token = 'tab-' + (++id);
  const api = new Function('window','localStorage','sessionStorage','D','uid','token',`
    const LLAuthState = { configured: true, user: { uid }, profile: { role: 'owner' } };
    const EM = null, location = { hash: '#editor' }, crypto = { randomUUID: () => token };
    const setTimeout = () => 1, clearTimeout = () => {};
    function $() { return null; }
    function drawMap() {} function drawFeat() {} function drawLeg() {} function isMaster() {return true;}
    ${source}
    const cases = { beginMapDraft, endMapDraft, discardMapDraft, save, applyCloudWorld,
      record(label) { D.labels = [{ id: 'poi', txt: label }]; save(); },
      label() { return D.labels[0]?.txt; },
      list() { return storedMapDrafts().map(row => row.draft.data.labels[0]?.txt).sort(); }
    };
    return cases;
  `)({ addEventListener(){} }, local, session, state, uid, token);
  if (initialLabel) api.applyCloudWorld({ map: { ...blank, labels: [{ id: 'poi', txt: initialLabel }] }, squads: [] });
  api.beginMapDraft();
  return { api, session };
}

test('a second tab saving and clearing its own draft never replaces the first draft', () => {
  const local = storage(), a = open(local), b = open(local);
  a.api.record('Вкладка А'); b.api.record('Вкладка Б');
  assert.equal(open(local, a.session).api.label(), 'Вкладка А');
  assert.deepEqual(a.api.list(), ['Вкладка А','Вкладка Б']);
  b.api.discardMapDraft();
  assert.deepEqual(a.api.list(), ['Вкладка А']);
  assert.equal(open(local, a.session).api.label(), 'Вкладка А');
});

test('duplicated session forks on edit; a new account cannot list those drafts', () => {
  const local = storage(), a = open(local);
  a.api.record('Исходный черновик');
  const clone = storage(new Map(a.session.records)), b = open(local, clone);
  assert.equal(b.api.label(), 'Исходный черновик');
  assert.deepEqual(a.api.list(), ['Исходный черновик']);
  b.api.record('Изменение в копии');
  assert.deepEqual(a.api.list(), ['Изменение в копии','Исходный черновик'].sort());
  assert.equal(open(local, a.session).api.label(), 'Исходный черновик');
  const other = open(local, a.session, 'other');
  assert.equal(other.api.label(), undefined);
  assert.deepEqual(other.api.list(), []);
});


test('reopening after conflicting shared edits keeps every older copy available', () => {
  const local = storage(), session = storage();
  local.setItem('lastlight_map_draft_previous', JSON.stringify({ v: 2, updated: 1, base: blank, data: { ...blank, labels: [{ id: 'poi', txt: 'Старая копия' }] } }));
  open(local, session).api.record('Мой черновик');
  const current = open(local, session, 'master', 'Общая новая карта');
  assert.equal(current.api.label(), 'Общая новая карта');
  assert.deepEqual(current.api.list(), ['Мой черновик','Старая копия']);
  current.api.record('Следующий черновик');
  assert.deepEqual(current.api.list(), ['Мой черновик','Следующий черновик','Старая копия']);
});

test('the same page can reopen its draft even when session storage is unavailable', () => {
  const local = storage();
  const session = { getItem() { throw Error('disabled'); }, setItem() { throw Error('disabled'); } };
  const { api } = open(local, session);
  api.record('Черновик');
  api.endMapDraft();
  api.beginMapDraft();
  assert.equal(api.label(), 'Черновик');
  assert.deepEqual(api.list(), ['Черновик']);
});
