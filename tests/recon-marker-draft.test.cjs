'use strict';
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const file = readFileSync(join(__dirname, '..', 'frontier.js'), 'utf8');
const draftLogic = file.slice(file.indexOf('  const markerDrafts='), file.indexOf('  function clearForm('));

function fixture() {
  const window = { LLAuthState: { user: { uid: 'master-1' } } };
  const panel = {
    dataset: { id: 'r-1c0', draftOwner: 'master-1' },
    addEventListener(kind, handle) { this[kind] = handle; },
    title: { value: '' }, description: { value: '' }, review: { hidden: true }, actions: [{ disabled: false }, { disabled: false }],
    querySelector(sel) { return ({ '[data-title]': this.title, '[data-description]': this.description, '[data-review-markers]': this.review })[sel]; },
    querySelectorAll() { return this.actions; },
  };
  let notice;
  const api = new Function('window', 'panel', 'isMaster', 'note', `
    let picked = { x: 35, y: -40 };
    ${draftLogic}
    return { markerDrafts, syncDraftOwner, rememberMarkerDraft, markersChanged, flagMarkerReview,
      point(value) { picked = value; }};
  `)(window, panel, () => Boolean(window.LLAuthState.user), message => { notice = message; });
  return { api, window, panel, notice: () => notice };
}

test('recon drafts are kept by sector with original point and never shared between users', () => {
  const { api, window, panel } = fixture();
  panel.title.value = 'Первый';
  panel.description.value = 'Описание';
  panel.input({ target: { matches: () => true } });
  panel.dataset.id = 'r-1c1';
  api.point({ x: 200, y: -85 });
  panel.title.value = 'Второй';
  api.rememberMarkerDraft();
  assert.deepEqual(api.markerDrafts.get('r-1c0'), { point: { x: 35, y: -40 }, title: 'Первый', description: 'Описание' });
  assert.equal(api.markerDrafts.get('r-1c1').title, 'Второй');
  window.LLAuthState.user = { uid: 'master-2' };
  api.rememberMarkerDraft();
  assert.equal(api.markerDrafts.size, 0);
});

test('a remote marker change locks editing until review without clearing the draft fields', () => {
  const { api, panel, notice } = fixture();
  assert.equal(api.markersChanged({ markers: [] }, { markers: [] }), false);
  assert.equal(api.markersChanged({ markers: [] }, { markers: [{ id: 'remote' }] }), true);
  panel.title.value = 'Черновик';
  api.flagMarkerReview();
  assert.equal(panel.review.hidden, false);
  assert.ok(panel.actions.every(action => action.disabled));
  assert.equal(panel.title.value, 'Черновик');
  assert.match(notice(), /Черновик сохранён/);
});
