/* Ground traces and fires registered to the public terrain. Coordinates use the 1920px overview. */
(function () {
  'use strict';
  if (!window.L) return;

  const worldPerPixel = 1280 / 1920;
  const mapHeight = 715;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');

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
    { x: 624, y: 501, plume: .95, flame: 1, phase: 1.2 },
    { x: 927, y: 655, plume: .68, flame: .73, phase: 7.1 },
    { x: 551.1, y: 615.3, plume: .52, flame: .6, phase: 3.7 }
  ];
  const paint = ['#818077', '#a39c88', '#67564a', '#5a6060', '#6e705d'];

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
    // Match the real vehicles and roads in the full detail raster at this scale.
    const truck = scale >= 1.27;
    const halfLength = truck ? 1.78 + (scale - 1.27) * 1.7 : 1.18 * scale;
    const halfWidth = truck ? .63 : .48;
    ctx.beginPath();
    ctx.roundRect(-halfLength + .13, -halfWidth + .14, halfLength * 2, halfWidth * 2, .18);
    ctx.fillStyle = '#1717138c';
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(-halfLength, -halfWidth, halfLength * 2, halfWidth * 2, truck ? .08 : .28);
    ctx.fillStyle = paint[color];
    ctx.fill();
    ctx.fillStyle = '#363b37';
    if (truck) {
      ctx.fillRect(halfLength - .41, -.39, .17, .78);
      ctx.fillStyle = '#9a9487';
      ctx.fillRect(-halfLength + .07, -.55, halfLength * 1.32, 1.1);
      ctx.fillStyle = '#cdc1a442';
      ctx.fillRect(-halfLength + .13, -.54, halfLength * 1.27, .16);
    } else {
      ctx.fillRect(halfLength * .35, -.36, .23, .72);
      ctx.fillRect(-halfLength * .53, -.33, .16, .66);
      ctx.fillStyle = '#bfbaa44d';
      ctx.fillRect(-halfLength * .31, -.28, halfLength * .55, .31);
    }
    const random = randomFrom(2121 + index);
    for (let i = 0; i < 8; i++) {
      spot(ctx, (random() - .5) * halfLength * 1.45, (random() - .5) * halfWidth * 1.3,
        .035 + random() * .09, .045, .1, i % 2 ? '#372b244b' : '#a3957c3d');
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
  function drawFire(ctx, source, time) {
    const { x, y, plume, flame, phase } = source;
    ctx.save();
    ctx.translate(x, y);
    if (!smokeTextures) smokeTextures = [17, 211, 909].map(smokeTexture);

    // Embers stay on the ground. Only the smoke drifts with the wind.
    ctx.save();
    ctx.scale(flame, flame);
    for (let i = 0; i < 5; i++) {
      const flicker = .55 + Math.sin(time * (9 + i * 1.7) + phase + i * 2) * .24;
      const xOffset = (i - 2) * .55;
      ctx.globalAlpha = flicker;
      halo(ctx, xOffset, -.18, 1.05, [[0, '#d89155e6'], [.34, '#ba5e2fa9'], [.72, '#863a202e'], [1, '#863a2000']]);
      spot(ctx, xOffset - .06, -.22 - flicker * .19, .17, .28 + flicker * .3, .22, '#edd0a0bc');
    }
    ctx.restore();

    ctx.scale(plume, plume);
    for (let i = 10; i >= 0; i--) {
      const age = ((time + phase + i * .87) % 9.57) / 9.57;
      const drift = 59 * age ** 1.35;
      const lift = -41 * age ** .83 + Math.sin(age * 6 + i) * 4 * age;
      const diameter = 4.6 + 42 * age ** .8;
      ctx.globalAlpha = Math.min(age * 19 + .13, 1) * (1 - age) ** 1.08 * .76;
      ctx.drawImage(smokeTextures[i % 3], drift - diameter / 2, lift - diameter / 2, diameter, diameter);
    }
    ctx.restore();
  }

  function drawGround(ctx) {
    craters.forEach((entry, index) => crater(ctx, entry, index));
    fires.forEach(({ x, y, flame }) => {
      halo(ctx, x, y, flame * 5.5, [[0, '#221e18bb'], [.45, '#28211967'], [1, '#28211900']]);
    });
    cars.forEach((entry, index) => car(ctx, entry, index));
  }

  // Let Leaflet position each surface just like the terrain image, including
  // during pinch zoom and inertial dragging. The bitmap is never viewport-relative.
  const CanvasOverlay = L.ImageOverlay.extend({
    _initImage() {
      const canvas = this._image = this._url;
      if (this._zoomAnimated) canvas.classList.add('leaflet-zoom-animated');
    }
  });

  function makeSurface(map, rect, name, resolution) {
    const [left, top, right, bottom] = rect;
    const bounds = L.latLngBounds(
      [mapHeight - bottom * worldPerPixel, left * worldPerPixel],
      [mapHeight - top * worldPerPixel, right * worldPerPixel]
    );
    const canvas = document.createElement('canvas');
    canvas.className = 'map-aftermath-surface ' + name;
    canvas.width = Math.ceil((right - left) * resolution);
    canvas.height = Math.ceil((bottom - top) * resolution);
    canvas.setAttribute('aria-hidden', 'true');
    new CanvasOverlay(canvas, bounds, { pane: 'mapAftermath' }).addTo(map);
    const ctx = canvas.getContext('2d');
    const scaleX = canvas.width / (right - left), scaleY = canvas.height / (bottom - top);
    return {
      bounds,
      paint(draw) {
        ctx.resetTransform();
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.setTransform(scaleX, 0, 0, scaleY, -left * scaleX, -top * scaleY);
        draw(ctx);
      }
    };
  }

  function attach(map) {
    const container = map.getContainer();
    if (!['map', 'emap'].includes(container.id)) return;
    const pane = map.createPane('mapAftermath');
    pane.style.zIndex = '413';
    pane.style.pointerEvents = 'none';

    // These bounds cover all of the ground art, including loose debris.
    const ground = makeSurface(map, [252, 372, 992, 925], 'map-aftermath-ground', 3);
    ground.paint(drawGround);

    const air = fires.map(source => {
      const { x, y, plume } = source;
      const surface = makeSurface(map, [x - 16 * plume, y - 66 * plume, x + 86 * plume, y + 8 * plume],
        'map-aftermath-fire', 4);
      return { source, surface };
    });

    let timer = 0, visible = true;
    let onscreen = [];

    function stop() {
      clearTimeout(timer);
      timer = 0;
    }
    function active() {
      return visible && !document.hidden && container.clientWidth && container.clientHeight && onscreen.length;
    }
    function paint(time) {
      onscreen.forEach(({ surface, source }) => surface.paint(ctx => drawFire(ctx, source, time)));
    }
    function tick() {
      timer = 0;
      if (!active() || motion.matches) return;
      paint(performance.now() / 1000);
      timer = setTimeout(tick, 50);
    }
    function refresh() {
      const view = map.getBounds();
      onscreen = air.filter(({ surface }) => view.intersects(surface.bounds));
      if (!active()) { stop(); return; }
      if (motion.matches) { stop(); paint(2.5); return; }
      if (!timer) tick();
    }

    const observer = new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      refresh();
    });
    observer.observe(container);
    map.on('moveend zoomend resize', refresh);
    motion.addEventListener('change', refresh);
    document.addEventListener('visibilitychange', refresh);
    map.once('unload', () => {
      stop();
      observer.disconnect();
      map.off('moveend zoomend resize', refresh);
      motion.removeEventListener('change', refresh);
      document.removeEventListener('visibilitychange', refresh);
    });
    refresh();
  }

  L.Map.addInitHook(function () { this.whenReady(() => attach(this)); });
}());
