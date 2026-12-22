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
      for (let n = 0; n < count; n++) rgba[queue[n] * 4 + 3] = 255;
    }
    ctx.putImageData(imageData, 0, 0);
    return canvas;
  }

  function attach(map) {
    if (!['map', 'emap'].includes(map.getContainer().id) || instances.has(map)) return;
    instances.set(map, true);
    const container = map.getContainer();
    const pane = map.createPane('mapAtmosphere');
    pane.style.zIndex = '415';
    pane.style.pointerEvents = 'none';
    const canvas = makeCanvas(1, 1);
    canvas.className = 'leaflet-zoom-hide';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:absolute;pointer-events:none';
    pane.append(canvas);
    const ctx = canvas.getContext('2d');
    const stencil = makeCanvas(1, 1);
    const stencilCtx = stencil.getContext('2d');
    const sectors = new Map();
    const baseRegion = { bounds: oldBounds, mask: null };
    let wave, cloud, crest, viewport, scale, pixelsPerUnit, origin, ratio, extent;
    let visible = true, moving = false, zooming = false, disposed = false, timer = null, dirty = true;
    let activeRegions = [];
    function active() {
      return !disposed && visible && !document.hidden && !reducedMotion.matches &&
        container.offsetWidth > 0 && container.offsetHeight > 0;
    }
    function stop() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    }
    function clear() { ctx.clearRect(0, 0, canvas.width, canvas.height); }

    function project(bounds) {
      const nw = map.latLngToContainerPoint(bounds.getNorthWest());
      const se = map.latLngToContainerPoint(bounds.getSouthEast());
      return [nw.x * ratio, nw.y * ratio, (se.x - nw.x) * ratio, (se.y - nw.y) * ratio];
    }

    function layout() {
      viewport = map.getSize();
      ratio = Math.min(1, 1200 / Math.max(1, viewport.x), 900 / Math.max(1, viewport.y));
      const w = Math.max(1, Math.round(viewport.x * ratio));
      const h = Math.max(1, Math.round(viewport.y * ratio));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = stencil.width = w;
        canvas.height = stencil.height = h;
      }
      canvas.style.width = viewport.x + 'px';
      canvas.style.height = viewport.y + 'px';
      L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
      origin = map.latLngToContainerPoint([715, 0]).multiplyBy(ratio);
      scale = map.options.crs.scale(map.getZoom());
      pixelsPerUnit = scale * ratio;
      extent = map.getBounds();
      activeRegions = [];
      stencilCtx.clearRect(0, 0, w, h);
      for (const region of [baseRegion, ...sectors.values()]) {
        if (!extent.intersects(region.bounds)) continue;
        const rect = project(region.bounds);
        activeRegions.push(rect);
        if (region.mask) stencilCtx.drawImage(region.mask, ...rect);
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
      ctx.save();
      ctx.beginPath();
      for (const rect of activeRegions) ctx.rect(...rect);
      ctx.clip();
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
      ctx.restore();
    }

    function cloudBank(x, y, units, opacity) {
      const w = units * pixelsPerUnit, h = w * cloud.naturalHeight / cloud.naturalWidth;
      const left = origin.x + x * pixelsPerUnit - w / 2;
      const top = origin.y + y * pixelsPerUnit - h / 2;
      if (left + w < 0 || top + h < 0 || left >= canvas.width || top >= canvas.height) return;
      ctx.globalAlpha = opacity;
      ctx.drawImage(cloud, left, top, w, h);
    }

    function tick() {
      timer = null;
      if (!active()) { clear(); return; }
      if (moving || zooming) return;
      if (dirty) layout();
      clear();
      const seconds = performance.now() / 1000;
      if (crest && activeRegions.length) {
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
      if (moving || zooming) { stop(); return; }
      if (!loading) {
        loading = true;
        loadTextures().then(([shoreline, waves, sprite]) => {
          if (disposed) return;
          baseRegion.mask = shoreline;
          wave = waves;
          cloud = sprite;
          crest = wave && ctx.createPattern(wave, 'repeat');
          dirty = true;
          wake();
        });
      }
      if (timer === null && (wave || cloud)) tick();
    }

    function layoutChanged() { dirty = true; wake(); }
    // The pan pane carries the existing frame along with the map. No
    // viewport-sized compositing or mask rebuild is needed during a drag.
    // A series of short swipes should only rebuild the water mask once.
    const touch = matchMedia('(pointer: coarse)').matches;
    let resumeTimer;
    function moveStart() {
      clearTimeout(resumeTimer);
      moving = true;
      stop();
    }
    function resume() { moving = false; layoutChanged(); }
    function moveEnd() {
      clearTimeout(resumeTimer);
      if (touch && moving && !zooming) resumeTimer = setTimeout(resume, 130);
      else resume();
    }
    function zoomStart() { zooming = true; stop(); clear(); }
    function zoomEnd() { zooming = false; layoutChanged(); }
    function addSector(layer) {
      if (!(layer instanceof L.ImageOverlay) || !layer.options.className?.split(/\s+/).includes(authorizedTerrainClass) || sectors.has(layer)) return;
      const region = { bounds: layer.getBounds(), mask: null };
      sectors.set(layer, region);
      function prepare() {
        if (!sectors.has(layer) || reducedMotion.matches || region.mask) return;
        const element = layer.getElement();
        if (!element || !element.complete || !element.naturalWidth) return;
        try { region.mask = waterInSector(element); } catch { /* Cross-origin imagery may forbid pixel reads. */ }
        layoutChanged();
      }
      region.prepare = prepare;
      layer.on('load', prepare);
      prepare();
      layoutChanged();
    }
    function onAdd(e) { addSector(e.layer); }
    function onRemove(e) {
      const region = sectors.get(e.layer);
      if (!region) return;
      e.layer.off('load', region.prepare);
      sectors.delete(e.layer);
      clear();
      layoutChanged();
    }

    function motionChange() {
      if (!reducedMotion.matches) for (const region of sectors.values()) region.prepare();
      layoutChanged();
    }

    const observer = new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      layoutChanged();
    });
    observer.observe(container);
    map.on('resize viewreset', layoutChanged);
    map.on('movestart', moveStart);
    map.on('moveend', moveEnd);
    map.on('zoomstart', zoomStart);
    map.on('zoomend', zoomEnd);
    map.on('layeradd', onAdd);
    map.on('layerremove', onRemove);
    map.eachLayer(addSector);
    reducedMotion.addEventListener('change', motionChange);
    document.addEventListener('visibilitychange', wake);
    map.once('unload', () => {
      disposed = true;
      clearTimeout(resumeTimer);
      stop();
      observer.disconnect();
      reducedMotion.removeEventListener('change', motionChange);
      document.removeEventListener('visibilitychange', wake);
      for (const [layer, region] of sectors) layer.off('load', region.prepare);
      sectors.clear();
      canvas.remove();
    });
    wake();
  }

  L.Map.addInitHook(function () { this.whenReady(() => attach(this)); });
}());
