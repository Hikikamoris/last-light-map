'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const { test } = require('node:test');
const frontier = readFileSync(join(__dirname, '..', 'frontier.js'), 'utf8');
const source = frontier.slice(frontier.indexOf('  const drifting = new Set();'), frontier.indexOf('  function shadeFog('));

for (const hidden of [false, true]) {
  test('fog keeps one frame and pauses and resumes (initially hidden: ' + hidden + ')', () => {
    const events = {}, queue = new Map(), cancelled = [];
    let id = 0;
    const match = { matches: false, addEventListener: (type, callback) => events[type] = callback };
    const document = { hidden, addEventListener: (type, callback) => events[type] = callback };
    runInNewContext(source, {
      matchMedia: () => match, document,
      requestAnimationFrame(callback) { const frame = id++; queue.set(frame, callback); return frame; },
      cancelAnimationFrame(frame) { cancelled.push(frame); queue.delete(frame); },
    });
    assert.equal(queue.size, hidden ? 0 : 1);
    document.hidden = false;
    events.visibilitychange();
    match.matches = true;
    events.change();
    assert.equal(queue.size, 0);
    assert.deepEqual(cancelled, [0]);

    match.matches = false;
    events.change();
    events.change();
    events.visibilitychange();
    assert.equal(queue.size, 1);
    for (let i = 0; i < 4; i++) {
      const [frame, callback] = queue.entries().next().value;
      queue.delete(frame);
      callback();
      assert.equal(queue.size, 1);
    }
    document.hidden = true;
    events.visibilitychange();
    assert.equal(queue.size, 0);
    document.hidden = false;
    events.visibilitychange();
    assert.equal(queue.size, 1);
  });
}
