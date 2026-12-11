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
  const listeners = new Map(), documentListeners = new Map();
  const host = { clientWidth: 500, clientHeight: 600, appendChild() {} };
  const pane = { style: {} };
  let sizeChanged, disconnected = false;
  function rect([w,e,s,n]) {
    return { getWest:() => w, getEast:() => e, getSouth:() => s, getNorth:() => n };
  }
  const map = {
    getPane() { return pane; },
    getContainer() { return host; },
    getZoom() { return zoom; },
    getBounds() { return rect(bounds); },
    on(names, fn) { for(const name of names.split(' ')) events.set(name, fn); },
    fire() {},
    once(name, fn) { events.set(name, fn); },
    off(names) { for(const name of names.split(' ')) events.delete(name); },
    whenReady(fn) { fn(); },
    removeLayer(layer) { visible.delete(layer); }
  };
  const context = {
    URL, document: { baseURI:'http://local/', hidden:false, createElement() { return status; },
      addEventListener(name, fn) { documentListeners.set(name, fn); },
      removeEventListener(name) { documentListeners.delete(name); }
    },
    window: { addEventListener(name, fn) { listeners.set(name, fn); },
      removeEventListener(name) { listeners.delete(name); },
      L: { imageOverlay(image) {
      const overlay = { image, on() {}, addTo() { visible.add(this); return this; } };
      overlays.push(overlay);
      return overlay;
    } } },
    Image: class {
      set src(value) { this.url = value; attempts.push(this); }
      removeAttribute(name) { assert.equal(name, 'src'); this.cancelled = true; }
      resolve(ok) {
        this.naturalWidth = this.naturalHeight = ok ? 1280 : 0;
        if(ok) this.onload?.(); else this.onerror?.();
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
    level: (position) => context.window.LLMapDetail.terrainLevelAt(map, rect(position)),
    move(next) { bounds = next; events.get('moveend')(); },
    drag(next) { bounds = next; },
    show(on) { host.clientHeight = on ? 600 : 0; sizeChanged?.(); },
    zoom(next) { zoom = next; events.get('zoomend')(); },
    disconnected: () => disconnected,
    online() { listeners.get('online')?.(); },
    tab(visible) { context.document.hidden = !visible; documentListeners.get('visibilitychange')?.(); },
    listening: () => listeners.size + documentListeners.size,
    tick(ms) {
      now += ms;
      for(const [id,t] of timers) if(t.at<=now) { timers.delete(id); t.fn(); }
    }
  };
}
const origin = [1,150,600,700], next = [161,310,600,700];

test('a ready area keeps its detail while a neighbouring tile loads', () => {
  const h = fixture();
  assert.equal(h.level(origin), -1);
  h.attempts[0].resolve(true);
  assert.equal(h.level(origin), 2);
  const both = [1,310,600,700];
  h.drag(both);
  assert.equal(h.level(origin), 2);
  assert.equal(h.level(next), -1);
  h.move(both);
  h.attempts[1].resolve(true);
  assert.equal(h.level(both), 2);
});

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
  assert.equal(new URL(h.attempts[0].url).pathname, new URL(h.attempts[2].url).pathname);
  assert.notEqual(h.attempts[0].url, h.attempts[2].url);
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

test('visible details recover immediately on reconnect without reloading ready tiles', () => {
  const h = fixture();
  h.move([1,310,600,700]);
  h.attempts[0].resolve(true);
  h.attempts[1].resolve(false);
  h.tick(2000);
  h.online();
  assert.equal(h.attempts.length, 3);
  assert.notEqual(h.attempts[2].url, h.attempts[1].url);
  assert.equal([...h.visible][0].image, h.attempts[0]);
  h.online();
  assert.equal(h.attempts.length, 3);
  h.attempts[2].resolve(true);
  assert.equal(h.visible.size, 2);
});

test('a background tab defers the reconnect retry until it is visible', () => {
  const h = fixture();
  h.attempts[0].resolve(false);
  h.tab(false);
  h.online();
  h.tick(1000);
  assert.equal(h.attempts.length, 1);
  h.tab(true);
  assert.equal(h.attempts.length, 2);
  h.controller.destroy();
  assert.equal(h.listening(), 0);
});

test('four stalled detail requests time out and let the next tile load', () => {
  const h = fixture();
  h.move([1,790,600,700]);
  assert.equal(h.attempts.length, 4);
  const oldOnload = h.attempts[0].onload;
  h.tick(44999);
  assert.equal(h.attempts.length, 4);
  h.tick(1);
  assert.equal(h.attempts.length, 5);
  assert.ok(h.attempts.slice(0,4).every(photo => photo.cancelled));
  h.attempts[0].naturalWidth = h.attempts[0].naturalHeight = 1280;
  oldOnload();
  assert.equal(h.visible.size, 0, 'a late callback is ignored');
  h.attempts[4].resolve(true);
  assert.equal(h.visible.size, 1);
  h.online();
  assert.equal(h.attempts.length, 9);
  assert.ok(h.attempts.slice(5).every(photo => /[?&]retry=/.test(photo.url)));
});

test('unloading the map cancels a stalled image and its timeout', () => {
  const h = fixture();
  h.controller.destroy();
  assert.equal(h.attempts[0].cancelled, true);
  assert.equal(h.timers.size, 0);
  h.tick(100000);
  assert.equal(h.attempts.length, 1);
});

test('panning frees only as many slots as newly visible tiles need', () => {
  const h = fixture();
  h.move([1,630,600,700]);
  assert.equal(h.attempts.length,4);
  const oldOnload=h.attempts[0].onload;
  h.drag([641,790,600,700]);
  assert.equal(h.attempts.length,4,'no churn before moveend');
  h.move([641,790,600,700]);
  assert.equal(h.attempts.length,5,'new viewport does not wait behind old requests');
  assert.equal(h.attempts.slice(0,4).filter(photo=>photo.cancelled).length,1);
  h.attempts[0].naturalWidth=h.attempts[0].naturalHeight=1280;
  oldOnload();
  assert.equal(h.visible.size,0);
  h.attempts[4].resolve(true);
  h.move([1,630,600,700]);
  assert.equal(h.attempts.length,6,'cancelled requests do not cause retry cooldown on return');
  assert.equal(h.attempts[5].url,h.attempts[0].url);
});

function baseFixture(){
  let now=0,zoom=1,visible=true,serial=0;
  const attempts=[],timers=new Map(),events=new Map(),listeners=new Map(),layers=new Set();
  const map={
    getContainer:()=>({clientWidth:360,clientHeight:visible?500:0}),getZoom:()=>zoom,
    on(names,fn){for(const name of names.split(' '))events.set(name,fn);},off(){},
    fire(){},
    once(name,fn){events.set(name,fn);},removeLayer(layer){layers.delete(layer);}
  };
  const window={L:{imageOverlay(url,bounds,opts){
    const hooks=new Map();
    const layer={url,opts,opacity:opts.opacity,once(name,fn){hooks.set(name,fn);},
      addTo(){attempts.push(this);layers.add(this);},setOpacity(value){this.opacity=value;},
      fire(name){const fn=hooks.get(name);hooks.delete(name);fn?.();}};
    return layer;
  }},addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)};
  runInNewContext(source,{URL,document:{baseURI:'http://local/'},window,
    Date:{now:()=>now},setTimeout(fn,delay){timers.set(++serial,{fn,at:now+delay});return serial;},
    clearTimeout(id){timers.delete(id);}});
  const overview=window.LLMapDetail.attachBase(map,[[0,0],[715,1280]]);
  return {attempts,layers,overview,timers,
    level:()=>window.LLMapDetail.terrainLevelAt(map),
    zoom(n){zoom=n;events.get('zoomend')();},show(on){visible=on;events.get('resize')();},
    online(){listeners.get('online')?.();},unload(){events.get('unload')();},
    tick(ms){now+=ms;for(const [id,t] of timers){if(t.at<=now){timers.delete(id);t.fn();}}}
  };
}

test('coarse imagery supplies a fallback until the higher resolution base arrives',()=>{
  const h=baseFixture();
  h.zoom(.5);
  assert.equal(h.level(),-1);
  h.overview.fire('load');
  assert.equal(h.level(),0);
  h.zoom(1);
  assert.equal(h.level(),0);
  h.attempts[1].fire('load');
  assert.equal(h.level(),1);
});

test('the base image recovers on its own after one failure, even if the overview failed too',()=>{
  for(const overviewWorks of [true,false]){
    const f=baseFixture();
    if(!overviewWorks)f.zoom(0);
    f.overview.fire(overviewWorks?'load':'error');
    f.attempts[1].fire('error');
    f.tick(14999);
    assert.equal(f.attempts.length,2);
    f.tick(1);
    assert.equal(f.attempts.length,3);
    assert.notEqual(f.attempts[2].url,f.attempts[1].url);
    assert.equal(f.attempts[2].opacity,0);
    assert.equal(f.layers.has(f.overview),overviewWorks);
    f.attempts[2].fire('load');
    assert.equal(f.attempts[2].opacity,1);
    assert.equal(f.layers.has(f.overview),false);
  }
});

test('the base image does not spin on errors or retry an invisible or zoomed-out map',()=>{
  const f=baseFixture();
  f.overview.fire('load');
  f.attempts[1].fire('error');
  f.zoom(0);
  f.tick(15000);
  assert.equal(f.attempts.length,2);
  f.show(false);
  f.zoom(1);
  assert.equal(f.attempts.length,2);
  f.show(true);
  assert.equal(f.attempts.length,3);
  f.attempts[2].fire('error');
  f.tick(60000);
  assert.equal(f.attempts.length,3);
  f.online();
  assert.equal(f.attempts.length,4);
  f.attempts[3].fire('error');
  assert.equal(f.timers.size,1);
  f.unload();
  f.tick(60000);
  assert.equal(f.attempts.length,4);
  assert.equal(f.timers.size,0);
});

test('pending overview falls back at low zoom, late overview cannot replace full imagery',()=>{
  const h=baseFixture();
  h.zoom(0);
  h.tick(14999);
  assert.equal(h.attempts.length,1);
  h.tick(1);
  assert.equal(h.attempts.length,2);
  h.attempts[1].fire('load');
  h.overview.fire('load');
  assert.equal(h.level(),1);
  assert.equal(h.layers.has(h.overview),false);
  assert.equal(h.overview.opacity,0);
});

test('quick overview clears the fallback timer, and unloading clears a pending fallback',()=>{
  const quick=baseFixture();
  quick.zoom(0);
  quick.overview.fire('load');
  assert.equal(quick.timers.size,0);
  quick.tick(20000);
  assert.equal(quick.attempts.length,1);
  const stopped=baseFixture();
  assert.equal(stopped.timers.size,1);
  stopped.unload();
  assert.equal(stopped.timers.size,0);
  stopped.tick(20000);
  assert.equal(stopped.attempts.length,1);
});
