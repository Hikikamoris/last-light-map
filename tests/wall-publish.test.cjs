'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const source = readFileSync(join(__dirname, '..', 'rp-social.js'), 'utf8');
const helpers = source.slice(source.indexOf('  var pendingBroadcasts ='), source.indexOf('  function renderMasterWallComposer'));
const clickStart = source.indexOf('  document.getElementById("wall").addEventListener("click", async function (event)', source.indexOf("function trackBroadcastDraft"));
const clickEnd = source.indexOf("\n  });", clickStart);
const click = source.slice(clickStart, clickEnd + "\n  });".length);

function fixture() {
  const window = { LLAuthState: { user: { uid: 'first' } } };
  const location = { hash: '#wall' };
  const requests = [], notifications = [], data = new Map();
  const wall = { addEventListener(_, handler) { wall.handle = handler; } };
  const localStorage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key)
  };
  const status = {};
  let current = null;
  let renders = 0;
  const document = {
    getElementById(id) {
      return ({ wall, 'broadcast-text': current?.field, 'broadcast-draft-status': status })[id] ?? null;
    },
    querySelector(selector) {
      return selector.includes('[data-broadcast-publish]') ? current?.button ?? null : current?.card ?? null;
    }
  };
  function key(owner) { return 'fixture:' + owner + ':broadcast:main'; }
  const { sync, restore, persist } = new Function('window', 'document', 'localStorage', 'location', 'authApi', 'isMasterNow', 'renderWall', 'toast', 'wallDraftKey',
    helpers + '\n' + click + '\nreturn {sync:syncBroadcastPublishButton,restore:restoreBroadcastDraft,persist:saveBroadcastDraft};'
  )(window, document, localStorage, location, () => ({
    createBroadcast(payload) {
      return new Promise((resolve, reject) => requests.push({ payload, resolve, reject }));
    }
  }), () => true, () => ++renders, (...args) => notifications.push(args), () => key(window.LLAuthState.user.uid));

  function save(owner, text, extras = {}) {
    data.set(key(owner), JSON.stringify({
      version: 2, savedAt: Date.now(), text, channel: 'События', customChannel: '',
      sender: 'Диспетчер', audience: 'all', recipients: [], ...extras
    }));
  }
  function mount(owner = window.LLAuthState.user.uid, visible = []) {
    window.LLAuthState.user.uid = owner;
    const field = { value: '', dataset: {} };
    const fields = {
      '#broadcast-text': field, '#broadcast-audience': { value: 'all' }, '#broadcast-channel': { value: 'События' },
      '#broadcast-sender': { value: 'Диспетчер' }, '#broadcast-custom-channel': { value: '' },
      '#broadcast-target-wrap': { style: {} }, '#broadcast-custom-channel-wrap': { style: {} }
    };
    const card = {
      dataset: { broadcastOwner: owner },
      querySelector: selector => fields[selector],
      querySelectorAll: () => JSON.parse(card.dataset.broadcastRecipients || '[]')
        .filter(id => visible.includes(id)).map(value => ({ value }))
    };
    const button = { closest: () => card, setAttribute(name, value) { this[name] = value; } };
    current = { card, field, button, fields };
    restore(card);
    sync();
    return current;
  }
  function publish() {
    return wall.handle({ target: { closest: () => current.button }, preventDefault() {} });
  }
  return { requests, notifications, data, mount, save, key, publish, persist, status, renders: () => renders };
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


test('Wall draft restores a selected audience, custom channel, sender and confirmed recipients', async () => {
  const f = fixture();
  f.save('first', 'Для игроков', {
    audience: 'selected', recipients: ['p2', 'p1'], channel: 'custom', customChannel: 'Закрытый эфир', sender: 'Разведчик'
  });
  const { card, fields } = f.mount('first', ['p1', 'p2']);
  assert.equal(fields['#broadcast-audience'].value, 'selected');
  assert.equal(fields['#broadcast-channel'].value, 'custom');
  assert.equal(fields['#broadcast-custom-channel'].value, 'Закрытый эфир');
  assert.equal(fields['#broadcast-sender'].value, 'Разведчик');
  assert.equal(fields['#broadcast-target-wrap'].style.display, 'block');
  assert.equal(fields['#broadcast-custom-channel-wrap'].style.display, 'block');
  assert.deepEqual(JSON.parse(card.dataset.broadcastRecipients), ['p1', 'p2']);
  const result = f.publish();
  assert.deepEqual(f.requests[0].payload, {
    audience: 'selected', visibleTo: ['p1', 'p2'], channel: 'Закрытый эфир', senderName: 'Разведчик', text: 'Для игроков'
  });
  // A metadata-only edit is a new draft even if the body stays identical.
  fields['#broadcast-sender'].value = 'Новый диспетчер';
  f.persist(card);
  f.requests[0].resolve();
  await result;
  assert.equal(fields['#broadcast-text'].value, 'Для игроков');
  assert.equal(JSON.parse(f.data.get(f.key('first'))).sender, 'Новый диспетчер');
});

test('legacy text and partially available private audiences cannot fall back to public publishing', async () => {
  const f = fixture();
  f.data.set(f.key('first'), JSON.stringify({ text: 'Возможно, личная запись', savedAt: Date.now() }));
  const former = f.mount();
  assert.equal(former.field.value, 'Возможно, личная запись');
  assert.equal(former.fields['#broadcast-audience'].value, '');
  assert.match(f.status.textContent, /заново выберите/);
  await f.publish();
  assert.equal(f.requests.length, 0);

  f.save('first', 'Личная запись', { audience: 'selected', recipients: ['p1', 'p2'] });
  const partial = f.mount('first', ['p1']);
  assert.equal(partial.fields['#broadcast-audience'].value, 'selected');
  await f.publish();
  assert.equal(f.requests.length, 0);
  assert.match(f.notifications.at(-1)[0], /Проверьте получателей/);
  assert.deepEqual(JSON.parse(f.data.get(f.key('first'))).recipients, ['p1', 'p2']);
});
