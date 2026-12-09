/* Approved aerial photo details and atmospheric effects for Chernolessk. */
(function () {
  'use strict';
  if (!window.L) return;

  const terrain = new URL('./assets/maps/chernolessk/', document.currentScript.src);
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  // Register the approved 1016×759 crop to the main 1280×715 map.
  // These are edge coordinates, fitted against the full terrain raster.
  const originX = 326.726, originY = 239.038, unit = .3536, mapHeight = 715;
  const damage = [
    [233, 278, 281, 328],
    [636, 426, 678, 464],
    [284, 543, 370, 605],
    [736, 489, 780, 527],
    [195, 148, 245, 182],
    [490, 198, 528, 238],
    [462, 454, 494, 484],
    [537, 590, 567, 618],
    [677, 427, 721, 459]
  ];
  const sources = [
    { x:255.5, y:299.6, plume:1, heat:1, seed:9 },
    { x:756.7, y:508.8, plume:.77, heat:.69, seed:42 },
    { x:219.8, y:166.7, plume:.58, heat:0, seed:53, density:.69 },
    { x:508.6, y:217.7, plume:.67, heat:0, seed:71, density:.82 }
  ];

  function boundsOf([left, top, right, bottom]) {
    const north = mapHeight - originY - top * unit;
    const south = mapHeight - originY - bottom * unit;
    return L.latLngBounds([south, originX + left * unit], [north, originX + right * unit]);
  }

  function bitmap(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  function clamp(v,lo=0,hi=1) { return Math.max(lo,Math.min(hi,v)); }
  function fade(v) { const t=clamp(v); return t*t*(3-2*t); }
  function hash(x,y,seed) {
    const z=Math.imul(x+51,374761393)^Math.imul(y+29,668265263)^Math.imul(seed,1446648773);
    return ((Math.imul(z^(z>>>13),1274126177)>>>0)%65536)/65536;
  }
  function noise(x,y,seed) {
    const ix=Math.floor(x), iy=Math.floor(y);
    const a=fade(x-ix), b=fade(y-iy);
    const lo=hash(ix,iy,seed)*(1-a)+hash(ix+1,iy,seed)*a;
    const hi=hash(ix,iy+1,seed)*(1-a)+hash(ix+1,iy+1,seed)*a;
    return lo*(1-b)+hi*b;
  }
  function smokeSprite(seed) {
    const size=104, canvas=bitmap(size,size), layer=canvas.getContext('2d');
    const image=layer.createImageData(size,size), data=image.data;
    for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
      const px=(x+.5)/size, py=(y+.5)/size;
      const u=px*2-1,v=py*2-1;
      const distance=Math.hypot(u,v);
      const vapor=noise(px*4+7,py*4,seed)*.58+noise(px*10+3,py*10,seed+2)*.29+noise(px*24,py*24,seed+3)*.13;
      const edge=fade((1-distance+(vapor-.5)*.48)/.68)*fade((1-distance)/.26);
      const density=edge*fade((vapor-.15)/.65);
      const shade=44+noise(px*5,py*5,seed+4)*29+(1-py)*12;
      const i=(y*size+x)*4;
      data[i]=shade; data[i+1]=shade-1; data[i+2]=shade-4;
      data[i+3]=Math.round(196*density);
    }
    layer.putImageData(image,0,0);
    return canvas;
  }
  let smoke;

  const plumeLife=10.8;
  const particleCount=22;
  function drawSmoke(ctx, time, fire) {
    if(!smoke) smoke=Array.from({length:13},(_,i)=>smokeSprite(17+i*57));
    const {x,y,plume,seed,density=1}=fire;
    for(let order=particleCount-1;order>=0;order--) {
      const step=(time+seed*.23)*particleCount/plumeLife;
      const life=Math.floor(step)-order;
      const age=(step-life)/particleCount;
      const spread=hash(life,21,seed)-.5;
      const sway=Math.sin(life*.47+seed)*7*age + spread*age*9;
      const downwind=81*age**1.44;
      const rise=-34*age**.66;
      const width=(3.8+39*age**.76)*(1+spread*.28)*plume;
      const height=width*(.76+age*.24);
      ctx.save();
      ctx.translate(x+(downwind+sway)*plume,y+(rise+sway*.6)*plume);
      ctx.rotate(spread*.75+age*.32);
      ctx.globalAlpha=density*fade(age/.11)*fade((1-age)/.62)*(.65+.27*Math.cos(life*.89)**2);
      const texture=((life+seed)%smoke.length+smoke.length)%smoke.length;
      ctx.drawImage(smoke[texture],-width/2,-height/2,width,height);
      ctx.restore();
    }
  }
  function drawFlame(ctx, time, fire) {
    ctx.save();
    ctx.translate(fire.x,fire.y);
    ctx.scale(fire.heat,fire.heat);
    const energy=.64+.18*Math.sin(time*11+fire.seed)+.10*Math.sin(time*18.3);
    const glow=ctx.createRadialGradient(0,0,0,0,0,2.15);
    glow.addColorStop(0,'#bb7147a0');
    glow.addColorStop(.42,'#ad51273a');
    glow.addColorStop(1,'#ad512700');
    ctx.fillStyle=glow;
    ctx.globalAlpha=energy;
    ctx.fillRect(-2.2,-2.2,4.4,4.4);
    for(let i=0;i<4;i++) {
      const stretch=.35+(.5+.5*Math.sin(time*(8.4+i*2.1)+fire.seed+i*2))*.85;
      const flicker=Math.sin(time*(10+i*2.4)+i);
      const base=(i-1.5)*.46;
      const gradient=ctx.createLinearGradient(base,.35,base,-stretch);
      gradient.addColorStop(0,'#7c3a23b3');
      gradient.addColorStop(.26,i%2?'#e0a16ebd':'#ecc89ad4');
      gradient.addColorStop(.66,'#ca7949cc');
      gradient.addColorStop(1,'#b46c4800');
      ctx.fillStyle=gradient;
      ctx.beginPath();
      ctx.moveTo(base-.28,.24);
      ctx.bezierCurveTo(base-.31,-stretch*.3,base+.17*flicker,-stretch*.52,base+.22+flicker*.13,-stretch);
      ctx.bezierCurveTo(base+.4,-stretch*.55,base+.3,-stretch*.22,base+.24,.28);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Position the animation surfaces using the same Leaflet layer mechanics
  // as the terrain. A map gesture never changes their geographic bounds.
  const CanvasOverlay = L.ImageOverlay.extend({
    _initImage() {
      this._image = this._url;
      if (this._zoomAnimated) this._image.classList.add('leaflet-zoom-animated');
    }
  });

  function plumeSpec(source) {
    const {x, y, plume} = source;
    const rect = [x - 21, y - 67 * plume, x + 125 * plume, y + 20];
    return { source, rect, bounds: boundsOf(rect), paint: null };
  }

  function createPlume(map, {source, rect, bounds}) {
    const [left, top, right, bottom] = rect;
    const res = matchMedia('(pointer: coarse)').matches ? 1.65 : 3;
    const canvas = bitmap(Math.ceil((right-left)*res), Math.ceil((bottom-top)*res));
    canvas.className = 'chernolessk-plume';
    canvas.dataset.smokeOnly = String(!source.heat);
    canvas.setAttribute('aria-hidden', 'true');
    new CanvasOverlay(canvas, bounds, {pane:'chernolesskAtmosphere'}).addTo(map);
    const ctx = canvas.getContext('2d');
    const sx = canvas.width / (right-left), sy = canvas.height / (bottom-top);
    return function (time) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(sx, 0, 0, sy, -left*sx, -top*sy);
      if (source.heat) drawFlame(ctx, time, source);
      drawSmoke(ctx, time, source);
    };
  }

  function attach(map) {
    const node = map.getContainer();
    if (node.id !== 'map' && node.id !== 'emap') return;
    const ground = map.createPane('chernolesskGround');
    const air = map.createPane('chernolesskAtmosphere');
    ground.style.zIndex = '412';
    air.style.zIndex = '416';
    ground.style.pointerEvents = air.style.pointerEvents = 'none';

    const variants = ['-overview.webp?v=1', '-base.webp?v=1', '.webp?v=3-hd'];
    const tiles = damage.map((rect, i) => ({
      bounds: boundsOf(rect),
      prefix: 'damage-' + String(i + 1).padStart(2, '0'),
      versions: variants.map(() => ({ loading: false, photo: null, retryAt: 0 })),
      selected: -1,
      layer: null
    }));
    const plumes = sources.map(plumeSpec);
    const interval = matchMedia('(pointer: coarse)').matches ? 68 : 44;
    let visible = true, moving = false, zooming = false, disposed = false;
    let timer = 0, scheduled = 0, active = [];

    function stop() {
      clearTimeout(timer);
      timer = 0;
    }

    function canRender() {
      return !disposed && visible && !document.hidden && node.clientWidth > 0 && node.clientHeight > 0;
    }

    function frame() {
      timer = 0;
      if (moving || zooming || !canRender() || !active.length) return;
      const still = motion.matches || map.getZoom() < 0;
      const time = still ? 3.2 : performance.now() / 1000 + 3.2;
      active.forEach(({ paint }) => paint(time));
      if (!still) timer = setTimeout(frame, interval);
    }

    function requestVersion(tile, level) {
      const version = tile.versions[level];
      if (version.loading || version.photo || Date.now() < version.retryAt) return;
      const photo = new Image();
      photo.decoding = 'async';
      photo.fetchPriority = 'low';
      version.loading = true;
      photo.onload = () => {
        version.loading = false;
        version.photo = photo;
        scheduleRefresh();
      };
      photo.onerror = () => {
        version.loading = false;
        version.retryAt = Date.now() + 5000;
      };
      photo.src = new URL(tile.prefix + variants[level], terrain).href;
    }

    function updateTile(tile, level) {
      if (level < 0) return;
      requestVersion(tile, level);
      // Cache a cheap fallback. When leaving detailed imagery the same
      // destruction can stay visible at the resolution of the base raster.
      if (level > 0) requestVersion(tile, 0);

      let selected = level;
      while (selected >= 0 && !tile.versions[selected].photo) selected--;
      if (selected < 0 || selected === tile.selected) return;
      const previous = tile.layer;
      const image = tile.versions[selected].photo;
      image.dataset.terrainLevel = String(selected);
      tile.layer = L.imageOverlay(image, tile.bounds, {
        pane: 'chernolesskGround', className: 'chernolessk-damage', alt: ''
      }).addTo(map);
      tile.selected = selected;
      if (previous) map.removeLayer(previous);
    }

    function refresh() {
      scheduled = 0;
      if (moving || zooming || !canRender()) { stop(); return; }
      const view = map.getBounds();
      const quality = window.LLMapDetail.terrainLevelAt;
      tiles.forEach(tile => {
        if (view.intersects(tile.bounds)) updateTile(tile, quality(map, tile.bounds));
      });
      if (quality(map) >= 0) {
        active = plumes.filter(plume => view.intersects(plume.bounds));
      } else {
        active = plumes.filter(plume => view.intersects(plume.bounds) && quality(map, plume.bounds) >= 0);
      }
      active.forEach(plume => { if (!plume.paint) plume.paint = createPlume(map, plume); });
      if (!timer) frame();
    }

    function scheduleRefresh() {
      if (disposed || scheduled) return;
      scheduled = requestAnimationFrame(refresh);
    }

    function onMoveStart() { moving = true; stop(); }
    function onMoveEnd() { moving = false; scheduleRefresh(); }
    function onZoomStart() { zooming = true; stop(); }
    function onZoomEnd() { zooming = false; scheduleRefresh(); }

    const observer = new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      if (!visible) stop();
      scheduleRefresh();
    });
    observer.observe(node);
    map.on('resize ll:terrain-change', scheduleRefresh);
    map.on('movestart', onMoveStart);
    map.on('moveend', onMoveEnd);
    map.on('zoomstart', onZoomStart);
    map.on('zoomend', onZoomEnd);
    motion.addEventListener('change', scheduleRefresh);
    document.addEventListener('visibilitychange', scheduleRefresh);
    map.once('unload', () => {
      disposed = true;
      stop();
      if (scheduled) cancelAnimationFrame(scheduled);
      observer.disconnect();
      map.off('resize ll:terrain-change', scheduleRefresh);
      map.off('movestart', onMoveStart);
      map.off('moveend', onMoveEnd);
      map.off('zoomstart', onZoomStart);
      map.off('zoomend', onZoomEnd);
      motion.removeEventListener('change', scheduleRefresh);
      document.removeEventListener('visibilitychange', scheduleRefresh);
    });
    scheduleRefresh();
  }

  L.Map.addInitHook(function () { this.whenReady(() => attach(this)); });
}());
