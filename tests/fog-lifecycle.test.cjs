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

test('closed neighbours share an opaque corner and feather over known terrain', () => {
  const source = frontier.slice(frontier.indexOf('  function updateFog('), frontier.indexOf('  function forgetImage('));
  const closed = [
    {id:'east', west:1280, top:572},
    {id:'south', west:1120, top:715},
    {id:'corner', west:1280, top:715}
  ];
  const published = new Map();
  let previewUid = '';
  const view = {fogMask:{setAttribute(name, canvas) { view.mask = canvas; }}};
  let paints = 0;
  const update = runInNewContext(source + '\nupdateFog', {
    sectors:closed,
    published, publishedScope:'audit-master:master',
    window:{LLAuthState:{user:{uid:'audit-master'},profile:{role:'owner'}},LLMapPreview:{uid:() => previewUid,canSeeRecon:() => true}},
    document:{
      createElement() {
        const canvas = {
          getContext() {
            return {
              createImageData(width,height) { return {data:new Uint8ClampedArray(width*height*4)}; },
              putImageData(image) { canvas.pixels = image.data; paints++; }
            };
          },
          toDataURL() { return canvas; }
        };
        return canvas;
      }
    }
  });
  const opacity = ({pixels,width,height}, x, y) => {
    const col = Math.floor((x+160)/2);
    const row = Math.floor((y+143)*height/1001);
    return pixels[(row*width+col)*4+3];
  };

  update(view);
  const mask = view.mask;
  for (const [x,y] of [[1281,714],[1279,716],[1281,716]]) assert.equal(opacity(mask,x,y),255);
  assert(opacity(mask,1278,712) > opacity(mask,1260,693));
  assert(opacity(mask,1260,693) > 0);
  assert.equal(opacity(mask,1220,665),0);
  update(view);
  assert.equal(view.mask,mask);
  assert.equal(paints,1);

  published.set('east',{visibleTo:['alice']});
  update(view);
  assert.equal(opacity(view.mask,1320,630),0);
  previewUid = 'bob';
  update(view);
  assert.equal(opacity(view.mask,1320,630),255);
  previewUid = 'alice';
  update(view);
  assert.equal(opacity(view.mask,1320,630),0);
  published.delete('east');
  update(view);
  assert.equal(opacity(view.mask,1320,630),255);
});
