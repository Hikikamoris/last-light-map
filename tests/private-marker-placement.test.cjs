'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const source = readFileSync(join(__dirname, '..', 'rp-social.js'), 'utf8');
const ownerAndDirectory = source.slice(source.indexOf('  function privateMarkerOwnerUid()'), source.indexOf('\n  function renderChannelFilter('));
const placement = source.slice(source.indexOf('  function privateMarkerMapPoint(point)'), source.indexOf('  initEd = function () {'));

function fixture() {
  const window = { LLAuthState: { user: {uid: 'owner-a'}, profile: { role: 'owner' } } };
  const calls = [], directoryRequests = [], toasts = [];
  const api = new Function('window', 'calls', 'directoryRequests', 'toasts', `
    var masterDirectoryOwner = "", masterDirectoryGeneration = 0, masterUsers = [];
    var masterDirectoryReady = false, masterDirectoryBusy = false, masterDirectoryUpdatedAt = 0;
    var pendingPrivateMarkers = new Set(), masterAliases = Object.create(null);
    var privateForm = { visibleTo: [], description: "Описание", design: "Тестовый дизайн", title: "Метка", color: "#abcdef" };
    var W = 1280, H = 715, TOOL = "priv";
    const isMasterNow = () => ["master", "owner"].includes(window.LLAuthState.profile?.role);
    const document = { getElementById: () => null, querySelectorAll: () => [] };
    const privateMarkerDesign = design => design;
    const toast = (...args) => toasts.push(args);
    const populatePlayerPickers = () => {};
    const drawPrivateEditorForm = () => {};
    const renderMasterPlayers = () => {};
    function authApi() {
      return {
        listUsers: () => new Promise(resolve => directoryRequests.push({owner: window.LLAuthState.user.uid, resolve})),
        listMasterNotes: () => Promise.resolve([]),
        createPrivateMarker: payload => new Promise((resolve, reject) => calls.push({owner: window.LLAuthState.user.uid, payload, resolve, reject}))
      };
    }
    ${ownerAndDirectory}
    ${placement}
    return {
      place: placePrivateMarker, coord: privateMarkerMapPoint, load: loadMasterDirectory,
      setSelected: ids => privateForm.visibleTo = ids,
      roster: () => masterUsers.map(user => user.id),
      selected: () => privateForm.visibleTo.slice()
    };
  `)(window, calls, directoryRequests, toasts);
  function player(id) { return { id, role: 'player' }; }
  function changeAccount(uid, role = 'owner') { window.LLAuthState = { user: uid ? { uid } : null, profile: uid ? { role } : null }; }
  async function loadDirectory(ids) {
    const loading = api.load(true);
    directoryRequests.at(-1).resolve(ids.map(player));
    await loading;
  }
  return { ...api, calls, changeAccount, directoryRequests, loadDirectory, player, toasts };
}

test('private marker coordinates match ordinary map geometry and reject foreign sectors', () => {
  const f = fixture();
  assert.deepEqual(f.coord({ lng: 1100.6, lat: 500.2 }), { x: 1101, y: 215 });
  assert.deepEqual(f.coord({ lng: 0, lat: 0 }), { x: 0, y: 715 });
  assert.throws(() => f.coord({ lng: 1280.1, lat: 500 }), /Разведку/);
  assert.throws(() => f.coord({ lng: -0.1, lat: 500 }), /Разведку/);
  assert.throws(() => f.coord({ lng: 0, lat: NaN }), /Не удалось определить/);
});

test('private marker sends each in-flight coordinate once; a failed point may be retried', async () => {
  const f = fixture();
  await f.loadDirectory(['player-a']);
  f.setSelected(['player-a']);
  const first = f.place({ lng: 67.4, lat: 50.3 });
  await f.place({ lng: 67.2, lat: 50.1 });
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.calls[0].payload.visibleTo, ['player-a']);
  assert.deepEqual([f.calls[0].payload.x, f.calls[0].payload.y], [67, 665]);
  const otherPoint = f.place({ lng: 69, lat: 50.3 });
  assert.equal(f.calls.length, 2);
  f.calls[0].reject(new Error('Сбой сети'));
  f.calls[1].resolve();
  await Promise.all([first, otherPoint]);
  assert.ok(f.toasts.some(([message]) => message === 'Сбой сети'));
  const retry = f.place({ lng: 67.4, lat: 50.3 });
  assert.equal(f.calls.length, 3);
  f.calls[2].resolve();
  await retry;
});

test('account switches forget private recipients and ignore the older directory response', async () => {
  const f = fixture();
  await f.loadDirectory(['player-a']);
  f.setSelected(['player-a']);
  const oldDirectory = f.load(true);
  f.changeAccount('owner-b');
  // Even before the account event or directory re-render, no stale targets can be used.
  await f.place({lng: 60, lat: 70});
  assert.equal(f.calls.length, 0);
  assert.deepEqual(f.selected(), []);
  assert.deepEqual(f.roster(), []);
  const newDirectory = f.load();
  assert.equal(f.directoryRequests.length, 3);
  f.directoryRequests[1].resolve([f.player('stale')]);
  await oldDirectory;
  assert.deepEqual(f.roster(), []);
  await f.place({lng: 60, lat: 70});
  assert.equal(f.calls.length, 0);
  f.directoryRequests[2].resolve([f.player('player-b')]);
  await newDirectory;
  assert.deepEqual(f.roster(), ['player-b']);

  f.setSelected(['player-a']);
  await f.place({lng: 60, lat: 70});
  assert.equal(f.calls.length, 0);
  f.setSelected(['player-b']);
  const publish = f.place({lng: 60, lat: 70});
  assert.equal(f.calls[0].owner, 'owner-b');
  assert.deepEqual(f.calls[0].payload.visibleTo, ['player-b']);
  const toastCount = f.toasts.length;
  f.changeAccount(null);
  f.calls[0].resolve();
  await publish;
  assert.equal(f.toasts.length, toastCount);
  await f.place({lng: 60, lat: 70});
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.selected(), []);
});
