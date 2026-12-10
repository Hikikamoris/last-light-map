/* Settlement imagery registered to the main map. */
(function () {
  'use strict';
  if (!window.L || !window.LLMapDetail) return;

  const terrain = new URL('./assets/maps/kamenka/', document.currentScript.src);
  const bounds = L.latLngBounds(
    [715 - 400.308, 1008.667], [715 - 326.685, 1092.371]
  );
  const urls = ['overview', 'base', 'detail'].map(name => new URL(name + '.webp?v=2', terrain).href);

  function attach(map) {
    const node = map.getContainer();
    if (node.id !== 'map' && node.id !== 'emap') return;
    let scheduled = 0, moving = false, zooming = false, disposed = false;
    const refreshArtwork = window.LLMapDetail.createTerrainArtwork(
      map, 'kamenkaGround', 'kamenka-terrain', [{ bounds, urls }], scheduleRefresh
    );

    function refresh() {
      scheduled = 0;
      if (moving || zooming || document.hidden || !node.clientWidth || !node.clientHeight) return;
      refreshArtwork(map.getBounds());
    }

    function scheduleRefresh() {
      if (!disposed && !scheduled) scheduled = requestAnimationFrame(refresh);
    }

    const handlers = {
      resize: scheduleRefresh,
      'll:terrain-change': scheduleRefresh,
      movestart: () => { moving = true; },
      moveend: () => { moving = false; scheduleRefresh(); },
      zoomstart: () => { zooming = true; },
      zoomend: () => { zooming = false; scheduleRefresh(); }
    };
    map.on(handlers);
    document.addEventListener('visibilitychange', scheduleRefresh);
    map.once('unload', () => {
      disposed = true;
      cancelAnimationFrame(scheduled);
      map.off(handlers);
      document.removeEventListener('visibilitychange', scheduleRefresh);
    });
    scheduleRefresh();
  }

  L.Map.addInitHook(function () { this.whenReady(() => attach(this)); });
}());
