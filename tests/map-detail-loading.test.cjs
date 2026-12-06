const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const source = readFileSync(join(__dirname, '..', 'map-detail-layer.js'), 'utf8');
function fixture() {
  let now = 0, nextTimer = 0, zoom = 2, bounds = [1, 150, 600, 700];
  const attempts = [], overlays = [], visible = new Set(), timers = new Map(), events = new Map();
  const status = { setAttribute() {}, style: {}, remove() {} };
  const host = { clientWidth: 500, clientHeight: 600, appendChild() {} };
  const pane = { style: {} };
  let sizeChanged, disconnected = false;
  const map = {
    getPane() { return pane; },
    getContainer() { return host; },
    getZoom() { return zoom; },
    getBounds() {
      const [w,e,s,n] = bounds;
      return { getWest:() => w, getEast:() => e, getSouth:() => s, getNorth:() => n };
    },
    on(names, fn) { for(const name of names.split(' ')) events.set(name, fn); },
    once(name, fn) { events.set(name, fn); },
    off(names) { for(const name of names.split(' ')) events.delete(name); },
    whenReady(fn) { fn(); },
    removeLayer(layer) { visible.delete(layer); }
  };
  const context = {
    URL, document: { baseURI:'http://local/', createElement() { return status; } },
    window: { L: { imageOverlay(image) {
      const overlay = { image, on() {}, addTo() { visible.add(this); return this; } };
      overlays.push(overlay);
      return overlay;
    } } },
    Image: class {
      set src(value) { this.url = value; attempts.push(this); }
      resolve(ok) {
        this.naturalWidth = this.naturalHeight = ok ? 1280 : 0;
        if(ok) this.onload(); else this.onerror();
      }
    },
    Date: { now() { return now; } },
    setTimeout(fn, delay) { timers.set(++nextTimer,{fn, at:now+delay}); return nextTimer; },
    clearTimeout(id) { timers.delete(id); },
    ResizeObserver: class {
      constructor(fn) { sizeChanged = fn; }
      observe(el) { assert.equal(el, host); }
      disconnect() { disconnected = true; }
    }
  };
  runInNewContext(source, context);
  return { attempts, overlays, visible, timers, status,
    controller: context.window.LLMapDetail.attach(map),
    move(next) { bounds = next; events.get('moveend')(); },
    show(on) { host.clientHeight = on ? 600 : 0; sizeChanged?.(); },
    zoom(next) { zoom = next; events.get('zoomend')(); },
    disconnected: () => disconnected,
    tick(ms) {
      now += ms;
      for(const [id,t] of timers) if(t.at<=now) { timers.delete(id); t.fn(); }
    }
  };
}
const origin = [1,150,600,700], next = [161,310,600,700];

test('the overlay uses the already loaded image, including after panning away and back', () => {
  const h = fixture();
  const decoded = h.attempts[0];
  decoded.resolve(true);
  assert.equal(h.overlays[0].image, decoded);
  h.move(next);
  h.attempts[1].resolve(true);
  h.move(origin);
  assert.equal(h.attempts.length, 2);
  assert.equal([...h.visible][0].image, decoded);
});

test('one visible failed tile retries by itself, and panning does not reset cooldown', () => {
  const h = fixture();
  h.attempts[0].resolve(false);
  assert.equal(h.status.hidden, true);
  h.move(next);
  h.attempts[1].resolve(true);
  h.move(origin);
  assert.equal(h.attempts.length, 2);
  h.tick(59999);
  assert.equal(h.attempts.length, 2);
  h.tick(1);
  assert.equal(h.attempts.length, 3);
  assert.equal(h.attempts[0].url, h.attempts[2].url);
  h.attempts[2].resolve(true);
  assert.equal(h.visible.size, 1);
});

test('hidden map queues no more tiles and resumes on return; destroy cancels callbacks', () => {
  const h = fixture();
  h.show(false);
  h.attempts[0].resolve(false);
  h.move(next);
  assert.equal(h.attempts.length, 1);
  h.tick(60000);
  assert.equal(h.attempts.length, 1);
  h.show(true);
  assert.equal(h.attempts.length, 2);
  h.controller.destroy();
  assert.equal(h.disconnected(), true);
  h.attempts[1].resolve(true);
  assert.equal(h.visible.size, 0);
  assert.equal(h.timers.size, 0);
});
