'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const app = readFileSync(join(__dirname, '..', 'app.html'), 'utf8');
const source = app.slice(app.indexOf('var MAP_KEYS='), app.indexOf('function me(){'));

function map(text) {
  return { lines: [], zones: [], labels: [{ id: 'label', txt: text }], pts: [], zoneTypes: [] };
}
function world(mapText, stock) {
  return { mapJson: JSON.stringify(map(mapText)), squads: [{ id: 7, r: { food: stock } }] };
}

function fixture() {
  const local = new Map(), toasts = [], merges = [], state = { ...map('Исходная карта'), squads: [{ id: 7, r: { food: 3 } }] };
  const window = { addEventListener() {} }, location = { hash: '#editor' };
  const localStorage = { getItem: k => local.get(k) ?? null, setItem: (k,v) => local.set(k,v), removeItem: k => local.delete(k) };
  const features = [];
  const editor = new Function('window','location','localStorage','D','features','toasts','merges',`
    const timeout = () => 1, setTimeout = timeout, clearTimeout = timeout;
    const LLAuthState = { configured: true }, EM = {};
    let UND = [], RED = [], SELO = null;
    const ui = { textContent:'', className:'' };
    function $(id) { return id === 'save-toast' ? { set textContent(v){toasts.push(v)}, set className(v){} } : ui; }
    function drawMap() { features.push(D.squads[0]?.r?.food); }
    function drawFeat() {} function drawLeg() {} function refresh() {}
    function isMaster() { return true; } function rState() {} function rAdm() {}
    ${source}
    const merge = mergeMapDraft;
    mergeMapDraft = (...args) => { merges.push(args); return merge(...args); };
    return { applyCloudWorld, save, beginMapDraft, endMapDraft, discardMapDraft,
      remember(localName) { UND=['undo']; RED=['redo']; SELO={k:'labels',id:'label'}; D.labels[0].txt=localName; save(); },
      ui() { return { UND, RED, SELO, conflict:Boolean(pendingCloudMap),dirty:mapDraftDirty }; }
    };
  `)(window,location,localStorage,state,features,toasts,merges);
  editor.applyCloudWorld(world('Исходная карта', 3));
  editor.beginMapDraft();
  editor.remember('Мой черновик');
  return { editor, local, state, features, toasts, merges };
}

test('squad-only updates continue to arrive when the map draft conflicts', () => {
  const { editor, state, local, features } = fixture();
  editor.applyCloudWorld(world('Другая правка карты', 19));
  assert.equal(state.squads[0].r.food, 19);
  assert.equal(features.at(-1), 19, 'the map squad badges are updated immediately');
  assert.equal(state.labels[0].txt, 'Мой черновик');
  assert.equal(editor.ui().conflict, true);
  assert.equal(JSON.parse(local.get('lastlight')).squads[0].r.food, 19);
});

test('unrelated squad updates do not reset map undo, redo or selection', () => {
  const { editor, state } = fixture();
  editor.applyCloudWorld(world('Исходная карта', 19));
  assert.equal(state.squads[0].r.food, 19);
  assert.equal(state.labels[0].txt, 'Мой черновик');
  assert.deepEqual(editor.ui().UND, ['undo']);
  assert.deepEqual(editor.ui().RED, ['redo']);
  assert.equal(editor.ui().SELO?.id, 'label');
});

test('discarding or closing a conflicted map draft does not restore old squad data', () => {
  for (const action of ['discardMapDraft','endMapDraft']) {
    const { editor, state } = fixture();
    editor.applyCloudWorld(world('Другая правка карты', 19));
    state.squads[0].r.food = 24;
    editor[action]();
    assert.equal(state.squads[0].r.food, 24);
    assert.equal(state.labels[0].txt, 'Другая правка карты');
  }
});

test('the same remote map conflict does not display a new warning for every squad update', () => {
  const { editor, state, toasts } = fixture();
  editor.applyCloudWorld(world('Другая правка карты', 19));
  editor.applyCloudWorld(world('Другая правка карты', 24));
  assert.equal(state.squads[0].r.food,24);
  assert.equal(toasts.filter(t => t.startsWith('Общая карта обновилась.')).length,1);
});

test('unchanged shared geometry skips the merge even if the local map is dirty', () => {
  const { editor, state, merges } = fixture();
  for (const food of [19, 20, 20]) editor.applyCloudWorld(world('Исходная карта', food));
  assert.equal(merges.length, 0);
  assert.equal(state.squads[0].r.food, 20);
  assert.equal(state.labels[0].txt, 'Мой черновик');
  assert.equal(editor.ui().dirty, true);

  editor.applyCloudWorld(world('Удалённая правка', 21));
  assert.equal(merges.length, 1, 'real changes still use the conflict-aware merge');
  assert.equal(editor.ui().conflict, true);
});
