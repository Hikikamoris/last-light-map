/* Geographic water and cloud animation. One small canvas per visible map, below all markings. */
(function () {
  'use strict';
  if (!window.L) return;
  const assetUrl = new URL('./assets/atmosphere/', document.currentScript.src);
  const oldBounds = L.latLngBounds([0, 0], [715, 1280]);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const instances = new WeakMap();
  const authorizedTerrainClass = 'recon-terrain';
  let textures;

  function image(name) {
    return new Promise(resolve => {
      const element = new Image();
      element.decoding = 'async';
      element.onload = () => resolve(element);
      element.onerror = () => resolve(null);
      element.src = new URL(name, assetUrl).href;
    });
  }

  function loadTextures() {
    if (!textures) textures = Promise.all(['shoreline.png', 'wind-ripples.png', 'cloud-wisp.png'].map(image));
    return textures;
  }

  function makeCanvas(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return canvas;
  }

  // Classify only the imagery already granted to this viewer. No new-sector
  // silhouettes, landmarks or unsigned image URLs are part of the public app.
  function waterInSector(element) {
    const width = Math.min(256, element.naturalWidth);
    const height = Math.max(1, Math.round(width * element.naturalHeight / element.naturalWidth));
    if (!width || !height) return null;
    const canvas = makeCanvas(width, height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(element, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);
    const rgba = imageData.data;
    const size = width * height;
    const candidate = new Uint8Array(size);
    let foundWater = false;
    const queue = new Int32Array(size);
    for (let i = 0; i < size; i++) {
      const j = i * 4, r = rgba[j], g = rgba[j + 1], b = rgba[j + 2];
      candidate[i] = rgba[j + 3] > 200 && r < 66 && g < 63 && b < 66 &&
        g - b < 9 && r - b < 12 && Math.abs(r - g) < 13 ? 1 : 0;
      rgba[j + 3] = 0;
    }
    for (let i = 0; i < size; i++) {
      if (!candidate[i]) continue;
      candidate[i] = 0;
      let count = 1, total = 0, tint = 0;
      queue[0] = i;
      for (let n = 0; n < count; n++) {
        const p = queue[n];
        total += rgba[4 * p];
        tint += rgba[4 * p + 1] - rgba[4 * p + 2];
        if (p >= width && candidate[p - width]) { queue[count++] = p - width; candidate[p - width] = 0; }
        if (p + width < size && candidate[p + width]) { queue[count++] = p + width; candidate[p + width] = 0; }
        if (p % width > 0 && candidate[p - 1]) { queue[count++] = p - 1; candidate[p - 1] = 0; }
        if ((p + 1) % width > 0 && candidate[p + 1]) { queue[count++] = p + 1; candidate[p + 1] = 0; }
      }
      if (count < 90 || total / count > 46 || tint / count > 5.2) continue;
      foundWater = true;
      for (let n = 0; n < count; n++) rgba[queue[n] * 4 + 3] = 255;
    }
    if (!foundWater) return null;
    ctx.putImageData(imageData, 0, 0);
    return canvas;
  }

  // A conservative occupancy index of the actual shoreline alpha. Only a
  // proven empty viewport may skip ripples. Mask sampling stays full quality.
  const cell = 16;
  let coverage;
  function indexShore(mask) {
    if (coverage) return coverage;
    coverage = new Promise(resolve => {
      const w = mask.naturalWidth, h = mask.naturalHeight;
      const cols = Math.ceil(w / cell);
      const wet = new Uint8Array(cols * Math.ceil(h / cell));
      const strip = makeCanvas(w, 96);
      const read = strip.getContext('2d', {willReadFrequently:true});
      let top = 0;
      function sample() {
        try {
          const height = Math.min(strip.height, h - top);
          read.clearRect(0,0,w,height);
          read.drawImage(mask,0,top,w,height,0,0,w,height);
          const pixels = read.getImageData(0,0,w,height).data;
          for (let y = 0; y < height; y++) {
            const row = Math.floor((top+y)/cell) * cols;
            for (let x = 0; x < w; x++) {
              if (pixels[4*(y*w+x)+3]) wet[row+Math.floor(x/cell)] = 1;
            }
          }
          top += height;
          if (top < h) idle(sample);
          else resolve({w,h,cols,wet});
        } catch { resolve(null); }
      }
      idle(sample);
    });
    return coverage;
  }
  function idle(fn) {
    if (window.requestIdleCallback) window.requestIdleCallback(fn, {timeout: 300});
    else setTimeout(fn, 35);
  }
  function hasWater(index, rect, w, h) {
    if (!index) return true;
    const [left,top,width,height] = rect;
    const u = index.w / (cell*width), v = index.h / (cell*height);
    // Include neighbouring cells for bilinear filtering near a shoreline.
    const x0 = Math.max(0, Math.floor(-left*u)-1);
    const y0 = Math.max(0, Math.floor(-top*v)-1);
    const x1 = Math.min(index.cols, Math.ceil((w-left)*u)+1);
    const y1 = Math.min(Math.ceil(index.h/cell), Math.ceil((h-top)*v)+1);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      if (index.wet[y*index.cols+x]) return true;
    }
    return false;
  }

  function attach(map) {
    if (!['map', 'emap'].includes(map.getContainer().id) || instances.has(map)) return;
    instances.set(map, true);
    const container = map.getContainer();
    const pane = map.createPane('mapAtmosphere');
    pane.style.zIndex = '415';
    pane.style.pointerEvents = 'none';
    const canvas = makeCanvas(1, 1);
    canvas.className = 'leaflet-zoom-animated';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:absolute;pointer-events:none';
    pane.append(canvas);
    const ctx = canvas.getContext('2d');
    const stencil = makeCanvas(1, 1);
    const stencilCtx = stencil.getContext('2d');
    const sectors = new Map();
    const baseRegion = { bounds: oldBounds, mask: null };
    let wave, cloud, crest, viewport, scale, pixelsPerUnit, origin, ratio, extent;
    let visible = false, paused = false, disposed = false, timer = null, dirty = true;
    let activeRegions = [];
    let wet = false, painted = false, anchor, frameZoom, padX = 0, padY = 0;
    let pendingMask = false;
    function active() {
      return !disposed && visible && !document.hidden && !reducedMotion.matches && !container.classList.contains('dei3d-active');
    }
    function stop() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    }
    function clear() {
      if (painted) ctx.clearRect(0, 0, canvas.width, canvas.height);
      painted = false;
    }

    function project(bounds) {
      const nw = map.latLngToContainerPoint(bounds.getNorthWest());
      const se = map.latLngToContainerPoint(bounds.getSouthEast());
      return [(nw.x+padX) * ratio, (nw.y+padY) * ratio, (se.x - nw.x) * ratio, (se.y - nw.y) * ratio];
    }

    function layout() {
      viewport = map.getSize();
      ratio = Math.min(1, 1200 / Math.max(1, viewport.x), 900 / Math.max(1, viewport.y));
      // Keep short pans covered by the last rendered frame. Never reduce
      // pixel density or exceed the original 1200 x 900 canvas budget.
      padX = touch ? Math.max(0, Math.floor(Math.min(viewport.x*.25,(1200/ratio-viewport.x)/2))) : 0;
      padY = touch ? Math.max(0, Math.floor(Math.min(viewport.y*.14,(900/ratio-viewport.y)/2))) : 0;
      const width = viewport.x+2*padX, height = viewport.y+2*padY;
      const w = Math.max(1, Math.round(width * ratio));
      const h = Math.max(1, Math.round(height * ratio));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = stencil.width = w;
        canvas.height = stencil.height = h;
      }
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      anchor = map.containerPointToLatLng([-padX, -padY]);
      frameZoom = map.getZoom();
      L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([-padX, -padY]));
      origin = map.latLngToContainerPoint([715, 0]).add([padX,padY]).multiplyBy(ratio);
      scale = map.options.crs.scale(map.getZoom());
      pixelsPerUnit = scale * ratio;
      extent = L.latLngBounds(anchor, map.containerPointToLatLng([viewport.x+padX, viewport.y+padY]));
      wet = false;
      activeRegions = [];
      for (const region of [baseRegion, ...sectors.values()]) {
        region.rect = null;
        if (!extent.intersects(region.bounds)) continue;
        const rect = project(region.bounds);
        activeRegions.push(rect);
        region.rect = rect;
        if (region.mask && hasWater(region.index, rect, w, h)) {
          if (!wet) stencilCtx.clearRect(0, 0, w, h);
          wet = true;
          stencilCtx.drawImage(region.mask, ...rect);
        }
      }
      dirty = false;
    }

    function ripples(t, factor, dx, dy, opacity) {
      const size = Math.max(45 * ratio, 86 * pixelsPerUnit) * factor / wave.naturalWidth;
      const transform = new DOMMatrix().translate(
        (origin.x + dx * t * pixelsPerUnit) % (wave.naturalWidth * size),
        (origin.y + dy * t * pixelsPerUnit) % (wave.naturalHeight * size)
      ).scale(size);
      crest.setTransform(transform);
      ctx.globalAlpha = opacity;
      ctx.fillStyle = crest;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    // Slow-moving banks follow the same wind across the geography. Paths are
    // staggered with quiet intervals, and each bank dissolves at either end.
    function clouds(t) {
      if (!cloud || !activeRegions.length) return;
      const elapsed = t + 42;
      const cycle = Math.floor(elapsed / 138);
      const age = elapsed % 138;
      if (age < 102) {
        const fade = Math.min(1, age / 10, (102 - age) / 14);
        const yPaths = [250, 96, 402, 492, 180, 95];
        const cx = -220 + 18.5 * age;
        const cy = yPaths[cycle % yPaths.length] + age * .9;
        cloudBank(cx, cy, 278, .19 * fade);
        cloudBank(cx - 118, cy + 40, 135, .12 * fade);
        cloudBank(cx + 166, cy - 36, 104, .095 * fade);
      }
    }

    function cloudBank(x, y, units, opacity) {
      const w = units * pixelsPerUnit, h = w * cloud.naturalHeight / cloud.naturalWidth;
      const left = origin.x + x * pixelsPerUnit - w / 2;
      const top = origin.y + y * pixelsPerUnit - h / 2;
      if (left + w < 0 || top + h < 0 || left >= canvas.width || top >= canvas.height) return;
      ctx.save();
      ctx.beginPath();
      for (const rect of activeRegions) ctx.rect(...rect);
      ctx.clip();
      ctx.globalAlpha = opacity;
      ctx.drawImage(cloud, left, top, w, h);
      ctx.restore();
      painted = true;
    }

    function tick() {
      timer = null;
      if (!active()) { clear(); return; }
      if (paused) return;
      if (dirty) layout();
      clear();
      const seconds = performance.now() / 1000;
      if (crest && wet) {
        painted = true;
        ripples(seconds, 1, .10, .19, .40);
        ripples(seconds, 1.77, -.05, .11, .26);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'destination-in';
        ctx.drawImage(stencil, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
      }
      clouds(seconds);
      ctx.globalAlpha = 1;
      timer = setTimeout(tick, viewport.x < 750 ? 82 : 65);
    }

    let loading = false;
    function wake() {
      if (!active()) { stop(); clear(); return; }
      if (paused) return;
      if (!loading) {
        loading = true;
        loadTextures().then(([shoreline, waves, sprite]) => {
          if (disposed) return;
          baseRegion.mask = shoreline;
          if (shoreline) indexShore(shoreline).then(index => {
            if (disposed || !index) return;
            baseRegion.index = index;
            dirty = true;
          });
          wave = waves;
          cloud = sprite;
          crest = wave && ctx.createPattern(wave, 'repeat');
          dirty = true;
          wake();
        });
      }
      if (timer === null && (wave || cloud)) timer = setTimeout(tick, 0);
    }

    function layoutChanged() { dirty = true; wake(); }
    // Keep plumes, clouds and water on one gesture clock. Leaflet may end
    // inertia at the next touch, emit a second moveend without movestart,
    // or end a pinch before the final moveend. Keep the last frame in the
    // map pane through all of these, and rebuild once after the last swipe.
    const touch = matchMedia('(pointer: coarse)').matches;
    let resumeTimer, moving = false, zooming = false, quietMs = 0;
    function pause(event) {
      clearTimeout(resumeTimer);
      if (event.type === 'movestart') moving = true;
      if (event.type === 'zoomstart') zooming = true;
      if (touch) quietMs = Math.max(quietMs, zooming ? 410 : 300);
      if (paused) return;
      paused = true;
      stop();
      map.fire('ll:effects-pause');
    }
    function resume() {
      paused = false;
      quietMs = 0;
      prepareMasks();
      layoutChanged();
      map.fire('ll:effects-resume');
    }
    function settle(event) {
      if (event.type === 'moveend') moving = false;
      if (event.type === 'zoomend') zooming = false;
      if (moving || zooming) return;
      clearTimeout(resumeTimer);
      if (quietMs) resumeTimer = setTimeout(resume, quietMs);
      else resume();
    }
    function nextTouch() {
      // Cover the time between finger contact and Leaflet's drag threshold.
      // A simple tap must never leave the animation suspended.
      if (paused && !moving && !zooming) {
        clearTimeout(resumeTimer);
        resumeTimer = setTimeout(resume, quietMs);
      }
    }
    // The upper-left point and scale are relative to the original frame,
    // including across several continuous pinch gestures. No clear per zoom.
    function transformFrame(event) {
      if (!painted || !anchor) return;
      const anim = event.type === 'zoomanim';
      const position = anim ? map._latLngToNewLayerPoint(anchor,event.zoom,event.center)
        : map.latLngToLayerPoint(anchor);
      L.DomUtil.setTransform(canvas,position,map.getZoomScale(anim ? event.zoom : map.getZoom(),frameZoom));
    }
    // Read pixels from at most one granted image between gestures. A job
    // pending at revocation only sees the still-authorized regions.
    function prepareMasks() {
      if (pendingMask || paused || !active() || !sectors.size) return;
      if (![...sectors.values()].some(region => !region.sampled)) return;
      pendingMask = true;
      idle(() => {
        pendingMask = false;
        if (!active() || paused) return;
        for (const [layer, region] of sectors) {
          if (region.sampled) continue;
          const element = layer.getElement();
          if (!element?.complete || !element.naturalWidth) continue;
          region.sampled = true;
          try { region.mask = waterInSector(element); } catch { /* No read access. */ }
          layoutChanged();
          prepareMasks();
          break;
        }
      });
    }
    function addSector(layer) {
      if (!(layer instanceof L.ImageOverlay) || !layer.options.className?.split(/\s+/).includes(authorizedTerrainClass) || sectors.has(layer)) return;
      const region = { bounds: layer.getBounds(), mask: null };
      sectors.set(layer, region);
      layer.on('load', prepareMasks);
      prepareMasks();
      layoutChanged();
    }
    function onAdd(e) { addSector(e.layer); }
    function onRemove(e) {
      const region = sectors.get(e.layer);
      if (!region) return;
      e.layer.off('load', prepareMasks);
      sectors.delete(e.layer);
      if (painted && region.rect) ctx.clearRect(...region.rect);
      layoutChanged();
    }

    function motionChange() {
      prepareMasks();
      layoutChanged();
    }

    const observer = new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      if (visible) prepareMasks();
      layoutChanged();
    });
    observer.observe(container);
    map.on('resize viewreset', layoutChanged);
    map.on('movestart zoomstart', pause);
    map.on('moveend zoomend', settle);
    if (touch) container.addEventListener('touchstart', nextTouch, { capture: true, passive: true });
    map.on('zoom zoomanim viewreset', transformFrame);
    map.on('layeradd', onAdd);
    map.on('layerremove', onRemove);
    map.eachLayer(addSector);
    reducedMotion.addEventListener('change', motionChange);
    document.addEventListener('visibilitychange', motionChange);
    map.once('unload', () => {
      disposed = true;
      clearTimeout(resumeTimer);
      stop();
      observer.disconnect();
      reducedMotion.removeEventListener('change', motionChange);
      document.removeEventListener('visibilitychange', motionChange);
      map.off('movestart zoomstart', pause);
      map.off('moveend zoomend', settle);
      if (touch) container.removeEventListener('touchstart', nextTouch, true);
      map.off('zoom zoomanim viewreset', transformFrame);
      for (const layer of sectors.keys()) layer.off('load', prepareMasks);
      sectors.clear();
      canvas.remove();
    });
    wake();
  }

  L.Map.addInitHook(function () { this.whenReady(() => attach(this)); });
}());
