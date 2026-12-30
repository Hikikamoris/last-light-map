/* Approved aerial photo details and atmospheric effects for Chernolessk. */
(function () {
  'use strict';
  if (!window.L) return;

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  // Register the approved 1016×759 crop to the main 1280×715 map.
  // These are edge coordinates, fitted against the full terrain raster.
  const originX = 326.726, originY = 239.038, unit = .3536, mapHeight = 715;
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
  // Geometry is shared by every plume. Evaluate each noise lattice point
  // only once, keeping the original seed, interpolation and pixel values.
  const size=104;
  function noiseField(scale, offset, seed) {
    const stride=scale+1, values=new Float64Array(stride*stride);
    for(let j=0;j<stride;j++) for(let i=0;i<stride;i++) values[j*stride+i]=hash(i+offset,j,seed);
    const weight=new Float64Array(size), index=new Uint8Array(size);
    for(let i=0;i<size;i++) {
      const t=(i+.5)/size*scale;
      index[i]=Math.floor(t);
      weight[i]=fade(t-index[i]);
    }
    return (x,y) => {
      const i=index[y]*stride+index[x], a=weight[x], b=weight[y];
      const lo=values[i]*(1-a)+values[i+1]*a;
      const hi=values[i+stride]*(1-a)+values[i+stride+1]*a;
      return lo*(1-b)+hi*b;
    };
  }
  let distances;
  function smokeSprite(seed) {
    const canvas=bitmap(size,size), layer=canvas.getContext('2d');
    if (!distances) {
      distances = new Float64Array(size*size);
      for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
        distances[y*size+x]=Math.hypot((x+.5)/size*2-1,(y+.5)/size*2-1);
      }
    }
    const coarse=noiseField(4,7,seed), mid=noiseField(10,3,seed+2);
    const fine=noiseField(24,0,seed+3), shadeField=noiseField(5,0,seed+4);
    const image=layer.createImageData(size,size), data=image.data;
    for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
      const py=(y+.5)/size, distance=distances[y*size+x];
      const vapor=coarse(x,y)*.58+mid(x,y)*.29+fine(x,y)*.13;
      const edge=fade((1-distance+(vapor-.5)*.48)/.68)*fade((1-distance)/.26);
      const density=edge*fade((vapor-.15)/.65);
      const shade=44+shadeField(x,y)*29+(1-py)*12;
      const i=(y*size+x)*4;
      data[i]=shade; data[i+1]=shade-1; data[i+2]=shade-4;
      data[i+3]=Math.round(196*density);
    }
    layer.putImageData(image,0,0);
    return canvas;
  }
  const smoke=[];
  const spriteCount=13;
  let queued=false;
  function nextSprite() { smoke.push(smokeSprite(17+smoke.length*57)); }
  function warmSmoke(canRender) {
    if (queued || smoke.length===spriteCount || document.hidden) return;
    queued=true;
    const run=()=>{
      queued=false;
      if (smoke.length===spriteCount || !canRender()) return;
      nextSprite();
      warmSmoke(canRender);
    };
    if (window.requestIdleCallback) window.requestIdleCallback(run);
    else setTimeout(run, 45);
  }

  const plumeLife=10.8;
  const particleCount=22;
  function drawSmoke(ctx, time, fire) {
    while(smoke.length<spriteCount) nextSprite();
    const {x,y,plume,seed,density=1}=fire;
    const step=(time+seed*.23)*particleCount/plumeLife;
    for(let order=particleCount-1;order>=0;order--) {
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
    const air = map.createPane('chernolesskAtmosphere');
    air.style.zIndex = '416';
    air.style.pointerEvents = 'none';

    // Static damage is part of every raster level. Only smoke and fire animate.
    const plumes = sources.map(plumeSpec);
    const touch = matchMedia('(pointer: coarse)').matches;
    const interval = touch ? 68 : 44;
    let visible = false, paused = false, disposed = false;
    let timer = 0, scheduled = 0, active = [];

    function stop() {
      clearTimeout(timer);
      timer = 0;
    }

    function canRender() {
      return !disposed && !paused && visible && !document.hidden && !node.classList.contains('dei3d-active');
    }

    function frame() {
      timer = 0;
      if (!canRender() || !active.length) return;
      const still = motion.matches || map.getZoom() < 0;
      const time = still ? 3.2 : performance.now() / 1000 + 3.2;
      active.forEach(({ paint }) => paint(time));
      if (!still) timer = setTimeout(frame, interval);
    }

    function refresh() {
      scheduled = 0;
      if (!canRender()) { stop(); return; }
      warmSmoke(canRender);
      const view = map.getBounds();
      const quality = window.LLMapDetail.terrainLevelAt;
      const ready = quality(map) >= 0;
      if (ready) {
        active = plumes.filter(plume => view.intersects(plume.bounds));
      } else {
        active = plumes.filter(plume => view.intersects(plume.bounds) && quality(map, plume.bounds) >= 0);
      }
      active.forEach(plume => { if (!plume.paint) plume.paint = createPlume(map, plume); });
      if (!timer) frame();
      // These small surfaces are bound to geographic coordinates. Their
      // resolution and content do not depend on zoom. Prime each once
      // near the city, so a long sequence of swipes can cross the entire
      // district without missing a plume or repainting offscreen smoke.
      if (touch && ready && map.getZoom() >= 1.5 && plumes.some(p => !p.paint)) {
        const near = view.pad(1);
        if (!plumes.some(p => near.intersects(p.bounds))) return;
        for (const plume of plumes) {
          if (plume.paint) continue;
          plume.paint = createPlume(map, plume);
          plume.paint(motion.matches ? 3.2 : performance.now() / 1000 + 3.2);
        }
      }
    }

    function scheduleRefresh() {
      if (disposed || paused || scheduled) return;
      scheduled = requestAnimationFrame(refresh);
    }

    function pause() {
      paused = true;
      stop();
      if (scheduled) cancelAnimationFrame(scheduled);
      scheduled = 0;
    }
    function resume() { paused = false; scheduleRefresh(); }
    function terrainChanged() {
      // Once the base image is visible, higher-resolution tiles can't
      // change which sources are eligible. Gesture end updates the view.
      if (window.LLMapDetail.terrainLevelAt(map) >= 0) map.off('ll:terrain-change', terrainChanged);
      scheduleRefresh();
    }

    const observer = new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      if (!visible) stop();
      scheduleRefresh();
    });
    observer.observe(node);
    map.on('resize', scheduleRefresh);
    map.on('ll:terrain-change', terrainChanged);
    map.on('ll:effects-pause', pause);
    map.on('ll:effects-resume', resume);
    motion.addEventListener('change', scheduleRefresh);
    document.addEventListener('visibilitychange', scheduleRefresh);
    map.once('unload', () => {
      disposed = true;
      stop();
      if (scheduled) cancelAnimationFrame(scheduled);
      observer.disconnect();
      map.off('resize', scheduleRefresh);
      map.off('ll:terrain-change', terrainChanged);
      map.off('ll:effects-pause', pause);
      map.off('ll:effects-resume', resume);
      motion.removeEventListener('change', scheduleRefresh);
      document.removeEventListener('visibilitychange', scheduleRefresh);
    });
    scheduleRefresh();
  }

  L.Map.addInitHook(function () { this.whenReady(() => attach(this)); });
}());
