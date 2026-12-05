'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const source = readFileSync(join(__dirname, '..', 'rp-social.js'), 'utf8');
const helpers = source.slice(source.indexOf('  var pendingBroadcasts ='), source.indexOf('  function renderMasterWallComposer'));
const clickStart = source.indexOf('  document.getElementById("wall").addEventListener("click", async function (event)');
const click = source.slice(clickStart, source.indexOf('\n\n  document.getElementById("wall").addEventListener("click"', clickStart + 1));

function fixture() {
  const window = { LLAuthState: { user: { uid: 'first' } } };
  const location = { hash: '#wall' };
  const requests = [], notifications = [], data = new Map();
  const wall = { addEventListener(_, handler) { wall.handle = handler; } };
  const localStorage = {
    getItem: key => data.get(key) ?? null,
    removeItem: key => data.delete(key)
  };
  const status = {};
  let current = null;
  let renders = 0;
  const document = {
    getElementById(id) {
      return ({ wall, 'broadcast-text': current?.field, 'broadcast-draft-status': status })[id] ?? null;
    },
    querySelector() { return current?.button ?? null; }
  };
  const sync = new Function('window', 'document', 'localStorage', 'location', 'authApi', 'isMasterNow', 'renderWall', 'toast',
    helpers + '\n' + click + '\nreturn syncBroadcastPublishButton;'
  )(window, document, localStorage, location, () => ({
    createBroadcast(payload) {
      return new Promise((resolve, reject) => requests.push({ payload, resolve, reject }));
    }
  }), () => true, () => ++renders, (...args) => notifications.push(args));

  function key(owner) { return 'fixture:' + owner + ':broadcast:main'; }
  function save(owner, text) { data.set(key(owner), JSON.stringify({ text, savedAt: Date.now() })); }
  function mount(owner = window.LLAuthState.user.uid) {
    window.LLAuthState.user.uid = owner;
    const draftKey = key(owner);
    const field = { value: data.has(draftKey) ? JSON.parse(data.get(draftKey)).text : '', dataset: { wallDraftKey: draftKey } };
    const card = {
      dataset: { broadcastOwner: owner },
      querySelector(selector) {
        return ({
          '#broadcast-text': field, '#broadcast-audience': { value: 'all' },
          '#broadcast-channel': { value: 'События' }, '#broadcast-sender': { value: 'Диспетчер' }
        })[selector];
      }
    };
    const button = { closest: () => card, setAttribute(name, value) { this[name] = value; } };
    current = { card, field, button };
    sync();
    return current;
  }
  function publish() {
    return wall.handle({ target: { closest: () => current.button }, preventDefault() {} });
  }
  return { requests, notifications, data, mount, save, key, publish, renders: () => renders };
}

test('wall publish locks across repeated clicks and replacing the composer', async () => {
  const f = fixture();
  f.save('first', 'Запись для всех');
  const first = f.mount();
  const result = f.publish();
  assert.equal(first.button.disabled, true);
  assert.equal(first.button.textContent, 'Публикую…');
  await f.publish();
  const rerendered = f.mount();
  assert.equal(rerendered.button.disabled, true);
  await f.publish();
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].payload.text, 'Запись для всех');

  rerendered.field.value = 'Следующая запись';
  f.save('first', rerendered.field.value);
  f.requests[0].resolve();
  await result;
  assert.equal(rerendered.button.disabled, false);
  assert.equal(rerendered.field.value, 'Следующая запись');
  assert.equal(JSON.parse(f.data.get(f.key('first'))).text, 'Следующая запись');
  assert.equal(f.renders(), 1);
});

test('failed wall publish retains the draft and allows a retry; success only clears the sent text', async () => {
  const f = fixture();
  f.save('first', 'Первая запись');
  const { field, button } = f.mount();
  const failed = f.publish();
  f.requests[0].reject(new Error('Сбой сети'));
  await failed;
  assert.equal(field.value, 'Первая запись');
  assert.ok(f.data.has(f.key('first')));
  assert.equal(button.disabled, false);
  assert.equal(f.notifications.at(-1)[0], 'Сбой сети');

  const successful = f.publish();
  assert.equal(f.requests.length, 2);
  f.requests[1].resolve();
  await successful;
  assert.equal(f.data.has(f.key('first')), false);
  assert.equal(field.value, '');
  assert.equal(button.disabled, false);
});

test('finishing in another account clears only the unchanged draft of the author', async () => {
  const f = fixture();
  f.save('first', 'Запись первого');
  f.mount();
  const result = f.publish();
  f.save('second', 'Запись второго');
  const { field, button } = f.mount('second');
  assert.equal(button.disabled, false);
  f.requests[0].resolve();
  await result;
  assert.equal(f.data.has(f.key('first')), false);
  assert.equal(JSON.parse(f.data.get(f.key('second'))).text, 'Запись второго');
  assert.equal(field.value, 'Запись второго');
  assert.equal(f.notifications.length, 0);
});
