const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const app = readFileSync(join(__dirname, '..', 'app.html'), 'utf8');
const navigation = app.slice(app.indexOf("var V=['map','wall'"), app.indexOf("window.addEventListener('hashchange',go);"));

test('quick editor exit cancels hidden initialization, and reopening lays it out once', () => {
  const timers = new Map();
  const elements = new Map();
  const editorEvents = [];
  let nextTimer = 0;
  const context = {
    currentView: 'map',
    location: { hash: '#map' },
    $: (id) => {
      if (!elements.has(id)) {
        const classes = new Set();
        elements.set(id, {
          children: [],
          style: {},
          classList: {
            toggle: (name, add) => (add ? classes.add(name) : classes.delete(name)),
            remove: (name) => classes.delete(name),
            contains: (name) => classes.has(name)
          }
        });
      }
      return elements.get(id);
    },
    isMaster: () => true,
    beginMapDraft: () => editorEvents.push('begin draft'),
    endMapDraft: () => editorEvents.push('end draft'),
    rRules: () => {},
    initEd: () => {
      assert(context.$('v-editor').classList.contains('on'), 'editor must be visible when Leaflet starts');
      editorEvents.push('layout');
    },
    setTimeout: (callback) => {
      timers.set(++nextTimer, callback);
      return nextTimer;
    },
    clearTimeout: (id) => timers.delete(id)
  };
  runInNewContext(navigation, context);
  function view(hash) {
    context.location.hash = hash;
    context.go();
  }
  function flush() {
    for (const [id, callback] of timers) {
      timers.delete(id);
      callback();
    }
  }

  for (let i = 0; i < 4; i++) {
    view('#editor');
    assert.equal(timers.size, 1);
    view('#rules');
    assert.equal(timers.size, 0);
    flush();
  }
  assert.deepEqual(editorEvents, Array(4).fill(['begin draft', 'end draft']).flat());

  view('#editor');
  view('#editor'); // A duplicate hash event should not start a second layout.
  assert.equal(timers.size, 1);
  flush();
  assert.deepEqual(editorEvents.slice(-2), ['begin draft', 'layout']);
});

test('quick map exit cannot consume the first visible layout', () => {
  let nextTimer = 0;
  const timers = new Map(), events = [];
  const el = { clientWidth: 0, clientHeight: 0 };
  const context = {
    currentView: 'rules',
    location: { hash: '#rules' },
    isMaster: () => false,
    rRules: () => {},
    $: () => ({ children: [], style: {}, classList: { remove() {}, toggle() {} } }),
    map: {
      getContainer: () => el,
      invalidateSize: () => events.push('size'),
      fitBounds: () => events.push('fit'),
      getZoom: () => -1,
      getMaxZoom: () => 3,
      setZoom: (value) => events.push(value)
    },
    window: { matchMedia: () => ({ matches: true }) },
    LLFrontier: { bounds: [] },
    setTimeout(fn) { timers.set(++nextTimer, fn); return nextTimer; },
    clearTimeout(id) { timers.delete(id); }
  };
  runInNewContext(navigation, context);
  function view(hash) { context.location.hash = hash; context.go(); }
  function flush() {
    for (const [id, fn] of timers) { timers.delete(id); fn(); }
  }

  view('#map');
  view('#rules');
  assert.equal(timers.size, 0);
  assert.equal(context.mapViewInitialized, false);

  view('#map');
  flush();
  assert.deepEqual(events, []);
  assert.equal(context.mapViewInitialized, false, 'zero-sized map must not become initialized');

  el.clientWidth = 360;
  el.clientHeight = 618;
  view('#map');
  view('#map');
  assert.equal(timers.size, 1);
  flush();
  assert.deepEqual(events, ['size', 'fit', 0]);
  assert.equal(context.mapViewInitialized, true);

  view('#rules');
  view('#map');
  flush();
  assert.deepEqual(events, ['size', 'fit', 0, 'size'], 'reopening must retain the user’s zoom');
});

test('map containers resize independently of the window, but only while visible', () => {
  let notify, observed, calls = 0;
  const el = { clientWidth: 360, clientHeight: 618 };
  const map = {
    getContainer: () => el,
    invalidateSize() { calls++; }
  };
  const context = {
    currentView: 'map',
    ResizeObserver: class {
      constructor(fn) { notify = fn; }
      observe(target) { observed = target; }
    }
  };
  runInNewContext(navigation, context);
  context.mapViewInitialized = true;
  context.watchMapSize(map, 'map');
  assert.equal(observed, el);
  notify();
  assert.equal(calls, 1);
  el.clientHeight = 0;
  notify();
  el.clientHeight = 500;
  context.currentView = 'editor';
  notify();
  assert.equal(calls, 1);
  context.watchMapSize(map, 'editor');
  notify();
  assert.equal(calls, 2);
});
