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
