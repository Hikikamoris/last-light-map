/* Ground traces and fires registered to the public terrain. Coordinates use the 1920px overview. */
(function () {
  'use strict';
  if (!window.L) return;

  const bounds = L.latLngBounds([0, 0], [715, 1280]);
  const worldPerPixel = 1280 / 1920;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const layers = new WeakMap();
  const shorelineUrl = new URL('./assets/atmosphere/shoreline.png', document.currentScript.src);
  let shoreline;

  function loadShoreline() {
    if (!shoreline) shoreline = new Promise(resolve => {
      const mask = new Image();
      mask.onload = () => resolve(mask);
      mask.onerror = () => resolve(null);
      mask.src = shorelineUrl.href;
    });
    return shoreline;
  }

  const craters = [
    [454, 417, 6.2], [470, 404, 4.3], [491, 396, 8.5], [512, 405, 3.9],
    [762, 552, 4.3], [771, 566, 6.7], [744, 574, 3.1],
    [656, 693, 7.8], [677, 702, 5.6], [663, 721, 3.3], [691, 690, 4.6],
    [925, 725, 6.8], [943, 732, 4.6], [911, 739, 4.2], [847, 751, 5.3]
  ];
  const cars = [
    // Westbound evacuation queue and a jackknifed box truck.
    [483, 465, 175, 1.42, 1], [477, 468, 142, 1.3, 3], [469, 467, 176, 1, 0],
    [461, 467, 168, 1.03, 2], [454, 465, 118, 1.08, 1], [446, 468, 177, .99, 4],
    [438, 468, 173, 1, 0], [425, 470, 176, .99, 1], [418, 469, 203, 1, 3],
    [406, 471, 175, 1.27, 4], [398, 469, 186, 1, 2], [385, 473, 177, 1, 0],
    [373, 473, 174, 1, 4], [368, 477, 137, 1, 2], [351, 475, 173, 1.2, 1],
    [345, 473, 195, .97, 4], [327, 478, 174, 1, 3], [312, 480, 162, .94, 4],
    [287, 481, 171, 1, 1], [271, 484, 171, .98, 3],
    // Collisions and abandoned vehicles off the road.
    [412, 415, 21, 1.15, 1], [405, 420, 102, 1, 2], [400, 413, 149, .98, 4],
    [543, 614, 32, 1.05, 0], [551, 615, 66, 1.21, 3], [553, 607, -24, .94, 2],
    [963, 254, -33, 1.15, 1], [956, 263, 62, 1, 0], [948, 273, -70, .94, 3],
    [890, 908, 67, 1, 2], [897, 911, 164, 1.35, 1], [884, 905, 36, .93, 4]
  ];
  const fires = [
    { x: 624, y: 501, size: 1.05, phase: 1.2 },
    { x: 927, y: 655, size: .85, phase: 7.1 },
    { x: 552, y: 614, size: .52, phase: 3.7 }
  ];
  const paint = ['#97968a', '#ada58e', '#785044', '#566467', '#6d745a'];

  function randomFrom(seed) {
    return function () {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function spot(ctx, x, y, width, height, angle, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, width, height, angle, 0, Math.PI * 2);
    ctx.fill();
  }

  function halo(ctx, x, y, radius, stops) {
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    stops.forEach(([offset, color]) => gradient.addColorStop(offset, color));
    ctx.fillStyle = gradient;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  function crater(ctx, [x, y, radius], index) {
    const random = randomFrom(457 + index);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(index * 1.38);
    ctx.scale(radius, radius * (.67 + random() * .26));
    halo(ctx, 0, 0, 2.25, [[0, '#201c16bc'], [.46, '#30281c89'], [.78, '#81705b38'], [1, '#60503d00']]);
    ctx.beginPath();
    for (let i = 0; i < 19; i++) {
      const angle = i / 19 * Math.PI * 2;
      const edge = .8 + random() * .32;
      ctx.lineTo(Math.cos(angle) * edge, Math.sin(angle) * edge);
    }
    ctx.closePath();
    const wall = ctx.createLinearGradient(-.9, -.7, .8, .8);
    wall.addColorStop(0, '#b19b7c');
    wall.addColorStop(.35, '#716052');
    wall.addColorStop(.59, '#251f1a');
    wall.addColorStop(1, '#695748');
    ctx.fillStyle = wall;
    ctx.fill();
    halo(ctx, .13, .08, .76, [[0, '#100e0dda'], [.53, '#211812ad'], [1, '#22191100']]);
    for (let i = 0; i < 60; i++) {
      const angle = random() * Math.PI * 2, distance = .6 + random() * 1.45;
      const grain = .02 + random() * .085;
      spot(ctx, Math.cos(angle) * distance, Math.sin(angle) * distance, grain * 1.35, grain,
        angle, i % 3 ? '#ae9a735f' : '#201b169a');
    }
    ctx.restore();
  }

  function car(ctx, [x, y, bearing, scale, color], index) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(bearing * Math.PI / 180);
    ctx.scale(scale, scale);
    const truck = scale >= 1.27;
    if ([0, 13, 20, 24].includes(index)) {
      spot(ctx, -2, 0, 8, 2.8, -.1, '#28262070');
      ctx.fillStyle = '#221f1a89';
      ctx.fillRect(-10, -.85, 9, .35);
      ctx.fillRect(-9, .8, 8, .32);
    }
    spot(ctx, .7, .7, 3.55, 1.6, .04, '#13120ebd');
    ctx.fillStyle = '#23211e';
    ctx.fillRect(-3.25, -1.31, 6.4, 2.62);
    ctx.fillStyle = paint[color];
    ctx.fillRect(-2.99, -1.12, 5.86, 2.24);
    ctx.fillStyle = '#30373a';
    ctx.fillRect(1.0, -.92, .78, 1.84);
    if (truck) {
      ctx.fillStyle = '#c5bdab';
      ctx.fillRect(-3.04, -1.23, 3.6, 2.46);
      ctx.fillStyle = '#958d7d';
      ctx.fillRect(-2.96, .67, 3.4, .43);
    } else {
      ctx.fillRect(-1.78, -.93, .7, 1.86);
      ctx.fillStyle = '#ccc1a76e';
      ctx.fillRect(-.96, -.95, 1.79, .37);
    }
    ctx.fillStyle = '#c1a98b';
    ctx.fillRect(2.53, -.97, .36, .48);
    ctx.fillRect(2.53, .49, .36, .48);
    ctx.fillStyle = '#7e5041';
    ctx.fillRect(-2.98, -.97, .36, .38);
    ctx.fillRect(-2.98, .59, .36, .38);
    ctx.restore();
  }

  function stains(ctx, x, y, spread, seed, count) {
    const random = randomFrom(seed);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(random() * 6);
    ctx.scale(1, .72);
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2;
      const distance = Math.pow(random(), 1.65) * spread;
      const px = Math.cos(angle) * distance, py = Math.sin(angle) * distance;
      const radius = (.23 + random() * .83) * Math.max(1, spread * .13);
      halo(ctx, px, py, radius, [[0, '#6e1914a8'], [.52, '#6519116b'], [1, '#57201300']]);
      spot(ctx, px, py, radius * .36, radius * .15, angle, '#5f17138c');
    }
    ctx.restore();
  }

  function smokeTexture(seed) {
    const bitmap = document.createElement('canvas');
    bitmap.width = bitmap.height = 128;
    const ctx = bitmap.getContext('2d');
    const random = randomFrom(seed);
    for (let i = 0; i < 28; i++) {
      const angle = random() * Math.PI * 2, distance = random() * 32;
      const shade = 28 + Math.floor(random() * 62);
      halo(ctx, 64 + Math.cos(angle) * distance, 64 + Math.sin(angle) * distance, 13 + random() * 18,
        [[0, 'rgba(' + shade + ',' + (shade - 3) + ',' + (shade - 5) + ',.56)'],
          [.55, 'rgba(67,63,60,.23)'], [1, 'rgba(64,60,57,0)']]);
    }
    return bitmap;
  }

  let smokeTextures;
  function fire(ctx, { x, y, size, phase }, time) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    if (!smokeTextures) smokeTextures = [17, 211, 909].map(smokeTexture);
    for (let i = 11; i >= 0; i--) {
      const age = ((time + phase + i * .74) % 8.88) / 8.88;
      const drift = 68 * age ** 1.4;
      const lift = -49 * age ** .8 + Math.sin(age * 7 + i) * 5 * age;
      const diameter = 9 + 55 * age ** .7;
      ctx.globalAlpha = Math.min(age * 12, 1) * (1 - age) ** .75;
      ctx.drawImage(smokeTextures[i % 3], drift - diameter / 2, lift - diameter / 2, diameter, diameter);
    }
    const flicker = Math.sin(time * 17 + phase) * .16 + Math.sin(time * 31 + phase) * .08;
    ctx.globalAlpha = .81 + flicker * .65;
    halo(ctx, 0, 0, 9, [[0, '#ffe8a7ef'], [.18, '#ffa33cdc'], [.37, '#eb641f88'], [.68, '#9f391b2d'], [1, '#b1461c00']]);
    for (let i = 0; i < 3; i++) {
      const tongue = Math.sin(time * (9 + i) + phase + i);
      spot(ctx, (i - 1) * 1.35, -.85 - tongue * .42, .83, 1.7 + tongue * .42, .24,
        i === 1 ? '#ffe7ab' : '#ed822a');
    }
    for (let i = 0; i < 5; i++) {
      const age = (time * .77 + i / 5 + phase) % 1;
      ctx.globalAlpha = (1 - age) * .75;
      spot(ctx, age * (5 + i), -age * (6 + i), .39, .39, 0, '#ffd686');
    }
    ctx.restore();
  }

  function sceneGround(ctx, hazards, water) {
    hazards.points.forEach(([x, y]) => stains(ctx, x, y, 30, Math.round(x * 211 + y * 17), 94));
    hazards.zones.forEach(path => {
      ctx.save();
      ctx.beginPath();
      path.forEach(([x, y]) => ctx.lineTo(x, y));
      ctx.closePath();
      ctx.clip();
      const xs = path.map(([x]) => x), ys = path.map(([, y]) => y);
      const left = Math.max(0, Math.min(...xs)), right = Math.min(1920, Math.max(...xs));
      const top = Math.max(0, Math.min(...ys)), bottom = Math.min(715 / worldPerPixel, Math.max(...ys));
      const seed = Math.round(left * 29 + top * 115);
      const random = randomFrom(seed);
      const count = Math.min(22, Math.max(3, Math.round((right - left) * (bottom - top) / 2300)));
      for (let i = 0; i < count; i++) {
        stains(ctx, left + random() * (right - left), top + random() * (bottom - top), 14 + random() * 12, seed + i, 23);
      }
      ctx.restore();
    });
    if (water) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.drawImage(water, 0, 0, 1920, 715 / worldPerPixel);
      ctx.globalCompositeOperation = 'source-over';
    }
    craters.forEach((entry, index) => crater(ctx, entry, index));
    fires.forEach(({ x, y, size }) => {
      halo(ctx, x, y, size * 14, [[0, '#19130eda'], [.48, '#261e1885'], [1, '#281b1400']]);
    });
    cars.forEach((entry, index) => car(ctx, entry, index));
  }

  function attach(map) {
    const container = map.getContainer();
    if (!['map', 'emap'].includes(container.id)) return;
    const pane = map.createPane('mapAftermath');
    pane.style.zIndex = '413';
    pane.style.pointerEvents = 'none';

    function makeLayer(name) {
      const canvas = document.createElement('canvas');
      canvas.className = 'leaflet-zoom-hide ' + name;
      canvas.setAttribute('aria-hidden', 'true');
      canvas.style.cssText = 'position:absolute;pointer-events:none';
      pane.append(canvas);
      return { canvas, ctx: canvas.getContext('2d') };
    }

    const ground = makeLayer('map-aftermath-ground');
    const air = makeLayer('map-aftermath-fire');
    const surfaces = [ground, air];
    let hazards = { points: [], zones: [] }, signature = '';
    let dirty = true, visible = true, zooming = false, frame = 0, timer = 0;
    let projection, water, onscreenFires = [];

    function paintSurface(layer, draw) {
      const { ctx, canvas } = layer;
      const { x, y, scale } = projection;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      ctx.beginPath();
      ctx.rect(0, 0, 1920, 715 / worldPerPixel);
      ctx.clip();
      draw(ctx);
      ctx.restore();
    }

    function layout() {
      const size = map.getSize();
      const ratio = Math.min(devicePixelRatio || 1, 1.5, 1400 / size.x, 950 / size.y);
      const anchor = map.containerPointToLayerPoint([0, 0]);
      const origin = map.latLngToContainerPoint(bounds.getNorthWest());
      const scale = map.options.crs.scale(map.getZoom()) * worldPerPixel;
      projection = { x: origin.x * ratio, y: origin.y * ratio, scale: scale * ratio };

      surfaces.forEach(({ canvas }) => {
        const width = Math.max(1, Math.round(size.x * ratio)), height = Math.max(1, Math.round(size.y * ratio));
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        canvas.style.width = size.x + 'px';
        canvas.style.height = size.y + 'px';
        L.DomUtil.setPosition(canvas, anchor);
      });
      onscreenFires = fires.filter(({ x, y }) => {
        const px = origin.x + x * scale, py = origin.y + y * scale;
        return px + 115 * scale > 0 && px - 20 * scale < size.x &&
          py + 20 * scale > 0 && py - 70 * scale < size.y;
      });
      paintSurface(ground, ctx => sceneGround(ctx, hazards, water));
      dirty = false;
    }

    function active() {
      return visible && !zooming && !document.hidden && container.clientWidth && container.clientHeight;
    }

    function render() {
      frame = 0;
      if (!active()) return;
      if (dirty) layout();
      const time = motion.matches ? 2.5 : performance.now() / 1000;
      paintSurface(air, ctx => onscreenFires.forEach(source => fire(ctx, source, time)));
      if (!motion.matches && onscreenFires.length) {
        timer = setTimeout(() => { timer = 0; wake(); }, 48);
      }
    }

    function wake() {
      clearTimeout(timer);
      timer = 0;
      if (!frame && active()) frame = requestAnimationFrame(render);
    }

    function invalidate() { dirty = true; wake(); }
    function beginZoom() { zooming = true; wake(); }
    function finishZoom() { zooming = false; invalidate(); }

    const observer = new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      invalidate();
    });
    observer.observe(container);
    map.on('move resize viewreset', invalidate);
    map.on('zoomstart', beginZoom);
    map.on('zoomend', finishZoom);
    motion.addEventListener('change', wake);
    document.addEventListener('visibilitychange', wake);
    map.once('unload', () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      observer.disconnect();
      motion.removeEventListener('change', wake);
      document.removeEventListener('visibilitychange', wake);
      layers.delete(map);
    });

    layers.set(map, function (next) {
      const key = JSON.stringify(next);
      if (key === signature) return;
      signature = key;
      hazards = next;
      invalidate();
    });
    loadShoreline().then(mask => {
      if (!mask || !layers.has(map)) return;
      water = mask;
      invalidate();
    });
    wake();
  }

  function infectedPoint(point) {
    if (point.t === 'horde') return true;
    const tags = Array.isArray(point.tags) ? point.tags : String(point.tags || '').split(/[,;\n]+/);
    return tags.some(tag => /^(зараж|орда(?:\s|$)|очень опасно|смертельно)/i.test(String(tag).trim()));
  }

  function referencePoint(x, y) { return [x / worldPerPixel, y / worldPerPixel]; }
  function coordinate(value) {
    return (typeof value === 'number' || typeof value === 'string' && value.trim() !== '') &&
      Number.isFinite(Number(value));
  }
  function inPublicMap(point) {
    return point && coordinate(point.x) && coordinate(point.y) &&
      point.x >= 0 && point.x <= 1280 && point.y >= 0 && point.y <= 715;
  }

  function setHazards(map, points, zones) {
    const update = layers.get(map);
    if (!update) return;
    update({
      points: points.filter(point => inPublicMap(point) && infectedPoint(point)).map(({ x, y }) => referencePoint(x, y)),
      zones: zones.filter(zone => zone && zone.t === 'infect' && Array.isArray(zone.pts) &&
        zone.pts.length >= 3 && zone.pts.every(pair => pair && coordinate(pair[0]) && coordinate(pair[1])))
        .map(zone => zone.pts.map(([x, y]) => referencePoint(x, y)))
    });
  }

  window.LLMapAftermath = { setHazards };
  L.Map.addInitHook(function () { this.whenReady(() => attach(this)); });
}());
