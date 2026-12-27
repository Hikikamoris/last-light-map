/* High-detail raster tiles share the existing map's coordinate system and seasonal styling. */
(function () {
  "use strict";
  var script = document.currentScript;
  var base = new URL("./assets/maps/detail/", script && script.src || document.baseURI);
  // Keep the asset cache valid when only this loader changes.
  var version = "?v=atlas-v14-1";
  var originals = new WeakMap();
  var overviewUrl=new URL("./assets/maps/active-overview-1920.webp?v=atlas-v14-1",script&&script.src||document.baseURI).href;
  var originalUrl=new URL("./assets/maps/active-restored.webp"+version,script&&script.src||document.baseURI).href;
  // A phone only needs the full-resolution tiles near its viewport.
  var phone = !!window.matchMedia && window.matchMedia("(pointer: coarse) and (max-width: 1000px)").matches;
  var mobileUrl = new URL("./assets/maps/active-mobile.webp"+version,script&&script.src||document.baseURI).href;
  var ORIGINAL_ZOOM=.75;
  var OVERVIEW_FALLBACK_DELAY=15000;

  function notifyTerrainChanged(map) {
    map.fire("ll:terrain-change");
  }

  // Paint a lightweight overview before asking for the full raster.
  function attachBase(map,bounds) {
    if(originals.has(map))return originals.get(map).overview;
    var overview=window.L.imageOverlay(overviewUrl,bounds,{opacity:0,className:"map-base-overview",alt:"Обзор карты"});
    var baseState={overview:overview, overviewReady:false, fullReady:false};
    var full=null,fallback=false,retryAt=0,stopped=false;
    var overviewTimer=null,retryTimer=null,autoRetryUsed=false,failures=0;
    function clearOverviewTimer(){
      if(overviewTimer!==null){clearTimeout(overviewTimer);overviewTimer=null;}
    }
    function clearBaseRetry(){
      if(retryTimer!==null){clearTimeout(retryTimer);retryTimer=null;}
    }
    function refresh(){
      var el=map.getContainer();
      if(stopped||full||(!baseState.overviewReady&&!fallback)||(!fallback&&map.getZoom()<ORIGINAL_ZOOM)||Date.now()<retryAt||!el.clientWidth||!el.clientHeight)return;
      clearBaseRetry();
      // A retry can bypass a cached error without changing normal cache reuse.
      var selectedUrl=phone?mobileUrl:originalUrl;
      var url=failures?selectedUrl+"&retry="+Date.now()+"-"+failures:selectedUrl;
      var layer=window.L.imageOverlay(url,bounds,{opacity:0,className:"map-base-full",alt:"Карта"});
      full=layer;
      layer.once("load",function(){
        if(stopped||full!==layer)return;
        layer.setOpacity(1);
        baseState.fullReady=true;
        map.removeLayer(overview);
        notifyTerrainChanged(map);
      });
      layer.once("error",function(){
        if(stopped||full!==layer)return;
        map.removeLayer(layer);
        full=null;
        failures++;
        retryAt=Date.now()+15000;
        // Retry once without input. Persistent failures wait for a later map
        // interaction or a reconnect, rather than downloading in a loop.
        if(!autoRetryUsed){
          autoRetryUsed=true;
          retryTimer=setTimeout(function(){retryTimer=null;retryAt=0;refresh();},15000);
        }
      });
      layer.addTo(map);
    }
    function online(){clearBaseRetry();autoRetryUsed=false;retryAt=0;refresh();}
    overview.once("load",function(){
      clearOverviewTimer();
      if(stopped||baseState.fullReady)return;
      overview.setOpacity(1);
      baseState.overviewReady=true;
      fallback=false;
      refresh();
      notifyTerrainChanged(map);
    });
    overview.once("error",function(){
      clearOverviewTimer();
      if(stopped||baseState.fullReady)return;
      map.removeLayer(overview);
      fallback=true;
      refresh();
    });
    map.on("zoomend resize",refresh);
    window.addEventListener("online",online);
    map.once("unload",function(){
      stopped=true;clearOverviewTimer();clearBaseRetry();
      map.off("zoomend resize",refresh);
      window.removeEventListener("online",online);
      originals.delete(map);
    });
    originals.set(map,baseState);
    // Keep the overview eligible to paint if it arrives before the full raster.
    overviewTimer=setTimeout(function(){
      overviewTimer=null;
      fallback=true;
      refresh();
    },OVERVIEW_FALLBACK_DELAY);
    overview.addTo(map);
    return overview;
  }

  function zoomThreshold() { return window.devicePixelRatio >= 1.5 ? 2.5 : 3; }

  var attached = new WeakMap();
  var COLUMNS = 8, ROWS = 5, MIN_ZOOM = phone ? 1.75 : 2, CACHE_SIZE = phone ? 5 : 12, MAX_REQUESTS = 4;
  var TILE_CORE_WIDTH = 1280, TILE_CORE_HEIGHT = 1144;
  var IMAGE_REQUEST_TIMEOUT = 45000;
  var PANE = "mapDetailTiles";

  function attach(map) {
    if (!map || !window.L) return null;
    if (attached.has(map)) return attached.get(map);
    var width = Number(window.W) || 1280, height = Number(window.H) || 715;
    var tileWidth = width / COLUMNS, tileHeight = height / ROWS;
    var gutterX = tileWidth / TILE_CORE_WIDTH, gutterY = tileHeight / TILE_CORE_HEIGHT;
    var records = new Map(), wanted = new Set(), queue = [], inflight = 0, clock = 0;
    var disposed = false, started = false, retryTimer = null, sizeObserver = null;
    var container = map.getContainer();
    var pane = map.getPane(PANE) || map.createPane(PANE);
    pane.style.zIndex = "410";
    pane.style.pointerEvents = "none";
    var status = document.createElement("div");
    status.textContent = "Загрузка деталей…";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.className = "map-detail-status";
    status.style.cssText = "position:absolute;bottom:12px;left:50%;transform:translateX(-50%);z-index:1000;pointer-events:none;padding:7px 12px;border:1px solid #756536;border-radius:20px;background:#10130eeb;color:#ece8dc;font:14px system-ui,sans-serif;white-space:nowrap";
    status.hidden = true;
    container.appendChild(status);

    function isVisible() { return !document.hidden && container.clientWidth > 0 && container.clientHeight > 0; }

    function tileRange(bounds) {
      var left = bounds.getWest(), right = bounds.getEast();
      var top = height - bounds.getNorth(), bottom = height - bounds.getSouth();
      if (right <= 0 || left >= width || bottom <= 0 || top >= height) return null;
      return {
        firstColumn: Math.max(0, Math.floor(left / tileWidth)),
        lastColumn: Math.min(COLUMNS - 1, Math.ceil(right / tileWidth) - 1),
        firstRow: Math.max(0, Math.floor(top / tileHeight)),
        lastRow: Math.min(ROWS - 1, Math.ceil(bottom / tileHeight) - 1),
        cx: (left + right) / 2, cy: (top + bottom) / 2
      };
    }

    // A decoration only needs the detail tiles beneath its own bounds.
    // A pending request elsewhere in the viewport does not affect it.
    function coversBounds(bounds) {
      if (disposed || !started || !isVisible() || map.getZoom() < MIN_ZOOM) return false;
      var range = tileRange(bounds);
      if (!range) return false;
      for (var row = range.firstRow; row <= range.lastRow; row++) {
        for (var column = range.firstColumn; column <= range.lastColumn; column++) {
          var record = records.get("r" + row + "c" + column);
          if (!record || record.state !== "ready" || !record.overlay) return false;
        }
      }
      return true;
    }

    function updateStatus() {
      var pending = false;
      wanted.forEach(function (id) { var record = records.get(id); if (record && (record.state === "queued" || record.state === "loading")) pending = true; });
      status.hidden = !isVisible() || !pending || map.getZoom() < MIN_ZOOM;
      notifyTerrainChanged(map);
    }

    function hide(record) {
      if (!record.overlay) return;
      map.removeLayer(record.overlay);
      record.overlay = null;
    }

    function show(record) {
      if (disposed || record.overlay || record.state !== "ready" || !wanted.has(record.id) || map.getZoom() < MIN_ZOOM || !isVisible()) return;
      var overlay = window.L.imageOverlay(record.photo, record.bounds, {
        pane: PANE, interactive: false, bubblingMouseEvents: false,
        opacity: 1, className: "map-detail-tile"
      });
      overlay.on("error", function () {
        if (record.overlay !== overlay) return;
        hide(record);
        markFailed(record);
        updateStatus();
        scheduleRetry();
      });
      record.overlay = overlay;
      overlay.addTo(map);
    }

    function trimCache() {
      var idle = [];
      records.forEach(function (record) {
        if (wanted.has(record.id)) return;
        if (record.state === "ready") idle.push(record);
        else if (record.state !== "loading" && record.state !== "failed") records.delete(record.id);
      });
      idle.sort(function (a, b) { return b.used - a.used; });
      var keep = map.getZoom() >= zoomThreshold() ? (phone ? 3 : 6) : CACHE_SIZE;
      idle.slice(keep).forEach(function (record) { hide(record); records.delete(record.id); });
    }

    function markFailed(record) {
      record.photo = null;
      record.state = "failed";
      record.failures++;
      record.retryAfter = Date.now() + 60000;
    }

    function scheduleRetry() {
      clearTimeout(retryTimer);
      if (disposed || !isVisible()) return;
      var earliest = Infinity;
      wanted.forEach(function (id) {
        var record = records.get(id);
        if (record && record.state === "failed") earliest = Math.min(earliest, record.retryAfter);
      });
      if (Number.isFinite(earliest)) retryTimer = setTimeout(refresh, Math.max(0, earliest - Date.now()));
    }

    function load(record) {
      var photo = new Image();
      record.state = "loading";
      record.photo = photo;
      inflight++;
      photo.decoding = "async";
      var settled = false;
      var timeout = setTimeout(cancel, IMAGE_REQUEST_TIMEOUT);
      record.cancelLoad = cancel;
      function cancel(reprioritize) { finish(false, true, reprioritize); }
      function finish(ok, abort, reprioritize) {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        record.cancelLoad = null;
        photo.onload = photo.onerror = null;
        if (abort) photo.removeAttribute("src");
        inflight--;
        if (disposed) return;
        if (reprioritize) {
          record.photo = null;
          record.state = record.failures ? "failed" : "queued";
          record.retryAfter = 0;
          return; // refresh will trim and pump once after freeing all needed slots.
        }
        // A late response never re-adds an offscreen tile or overwrites a newer record.
        if (records.get(record.id) === record && record.photo === photo) {
          record.used = ++clock;
          if (ok) { record.state = "ready"; show(record); }
          else markFailed(record);
        }
        trimCache();
        pump();
        scheduleRetry();
      }
      photo.onload = function () { finish(photo.naturalWidth > 0 && photo.naturalHeight > 0); };
      photo.onerror = function () { finish(false); };
      // A retry must not reuse a cached network error or broken image.
      photo.src = record.failures ? record.url + "&retry=" + Date.now() + "-" + record.failures : record.url;
    }

    function pump() {
      if (disposed || !isVisible()) { updateStatus(); return; }
      while (inflight < MAX_REQUESTS && queue.length) {
        var record = queue.shift();
        if (records.get(record.id) === record && wanted.has(record.id) && record.state === "queued") load(record);
      }
      updateStatus();
    }

    function refresh() {
      if (disposed || !started) return;
      if (document.hidden) {
        clearTimeout(retryTimer);
        status.hidden = true;
        return;
      }
      var next = [];
      if (isVisible() && map.getZoom() >= MIN_ZOOM) {
        var range = tileRange(map.getBounds());
        if (range) {
          for (var row = range.firstRow; row <= range.lastRow; row++) {
            for (var column = range.firstColumn; column <= range.lastColumn; column++) {
              var id = "r" + row + "c" + column;
              var record = records.get(id);
              if (!record) {
                record = {
                  id: id, state: "queued", used: 0, photo: null, overlay: null, failures: 0,
                  url: new URL(id + ".webp" + version, base).href,
                  // Shared edge pixels cover projection rounding between adjacent tiles at fractional zoom.
                  bounds: [
                    [Math.max(0, height - (row + 1) * tileHeight - gutterY), Math.max(0, column * tileWidth - gutterX)],
                    [Math.min(height, height - row * tileHeight + gutterY), Math.min(width, (column + 1) * tileWidth + gutterX)]
                  ]
                };
                records.set(id, record);
              }
              if (record.state === "failed" && Date.now() >= record.retryAfter) record.state = "queued";
              record.distance = Math.pow((column + .5) * tileWidth - range.cx, 2) + Math.pow((row + .5) * tileHeight - range.cy, 2);
              record.used = ++clock;
              next.push(record);
            }
          }
        }
      }
      wanted = new Set(next.map(function (record) { return record.id; }));
      // Keep recently viewed neighbours mounted during back-and-forth swipes.
      // trimCache bounds their lifetime. Zooming out still removes every tile.
      var buffered = phone && next.length ? map.getBounds().pad(.8) : null;
      records.forEach(function (record) {
        if (!wanted.has(record.id) && (!phone || !next.length || !record.overlay ||
            !record.overlay.getBounds().intersects(buffered))) hide(record);
      });
      next.sort(function (a, b) { return a.distance - b.distance; });
      next.forEach(show);
      queue = next.filter(function (record) { return record.state === "queued"; });
      // Keep useful downloads (including requests that still fit in spare slots).
      // At moveend, release only enough offscreen requests to start visible work.
      var missingSlots = Math.min(queue.length, MAX_REQUESTS) - (MAX_REQUESTS - inflight);
      if (missingSlots > 0) {
        records.forEach(function (record) {
          if (missingSlots > 0 && !wanted.has(record.id) && record.cancelLoad) {
            record.cancelLoad(true);
            missingSlots--;
          }
        });
      }
      trimCache();
      pump();
      scheduleRetry();
    }

    function reconnect() {
      wanted.forEach(function (id) {
        var record = records.get(id);
        if (record && record.state === "failed") record.retryAfter = 0;
      });
      refresh();
    }

    // Leaflet emits zoomend and moveend in the same gesture. Reconcile mobile
    // tile requests once before paint, using the final viewport.
    var queuedViewport = false;
    function viewportChanged() {
      if (!phone) return refresh();
      if (queuedViewport) return;
      queuedViewport = true;
      queueMicrotask(function () { queuedViewport = false; refresh(); });
    }
    function moving() { container.classList.add("map-moving"); }
    function settled() { container.classList.remove("map-moving"); }
    function start() {
      if (disposed || started) return;
      started = true;
      if (phone) {
        map.on("movestart", moving);
        map.on("moveend", settled);
      }
      map.on("moveend zoomend resize", viewportChanged);
      window.addEventListener("online", reconnect);
      document.addEventListener("visibilitychange", refresh);
      if (typeof ResizeObserver === "function") {
        sizeObserver = new ResizeObserver(refresh);
        sizeObserver.observe(container);
      }
      refresh();
    }

    function destroy() {
      if (disposed) return;
      disposed = true;
      clearTimeout(retryTimer);
      if (sizeObserver) sizeObserver.disconnect();
      if (phone) {
        map.off("movestart", moving);
        map.off("moveend", settled);
        settled();
      }
      map.off("load", start);
      map.off("moveend zoomend resize", viewportChanged);
      map.off("unload", destroy);
      window.removeEventListener("online", reconnect);
      document.removeEventListener("visibilitychange", refresh);
      records.forEach(function (record) {
        if (record.cancelLoad) record.cancelLoad();
        hide(record);
      });
      records.clear(); wanted.clear(); queue = [];
      status.remove();
      attached.delete(map);
    }

    var controller = { refresh: refresh, destroy: destroy, coversBounds: coversBounds };
    attached.set(map, controller);
    map.once("unload", destroy);
    map.whenReady(start);
    return controller;
  }

  function terrainLevelAt(map, bounds) {
    if (bounds && attached.get(map)?.coversBounds(bounds)) return 2;
    var state = originals.get(map);
    if (state?.fullReady) return 1;
    return state?.overviewReady ? 0 : -1;
  }

  function createTerrainArtwork(map, paneName, className, artwork, scheduleRefresh) {
    const pane = map.createPane(paneName);
    pane.style.zIndex = "412";
    pane.style.pointerEvents = "none";
    let disposed = false;
    const retryTimers = new Set();
    const pendingLoads = new Set();
    const tiles = artwork.map(({ bounds, urls }) => ({
      bounds,
      versions: urls.map(url => ({ url, loading: false, photo: null, retryAt: 0, failures: 0 })),
      selected: -1,
      layer: null
    }));

    function requestVersion(version) {
      if (disposed || version.loading || version.photo || Date.now() < version.retryAt) return;
      const photo = new Image();
      photo.decoding = "async";
      photo.fetchPriority = "low";
      version.loading = true;
      let settled = false;
      const cancel = () => finish(false, true);
      const timeout = setTimeout(cancel, IMAGE_REQUEST_TIMEOUT);
      pendingLoads.add(cancel);
      function finish(ok, abort) {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        pendingLoads.delete(cancel);
        photo.onload = photo.onerror = null;
        if (abort) photo.removeAttribute("src");
        version.loading = false;
        if (disposed) return;
        if (ok) {
          version.photo = photo;
          scheduleRefresh();
          return;
        }
        version.failures++;
        version.retryAt = Date.now() + 5000;
        // Give visible artwork one automatic recovery attempt. The caller
        // still checks viewport and tab visibility before starting a request.
        if (version.failures === 1) {
          const timer = setTimeout(() => {
            retryTimers.delete(timer);
            if (!disposed) scheduleRefresh();
          }, 5000);
          retryTimers.add(timer);
        }
      }
      photo.onload = () => finish(photo.naturalWidth > 0 && photo.naturalHeight > 0);
      photo.onerror = () => finish(false);
      const url = new URL(version.url, document.baseURI);
      if (version.failures) url.searchParams.set("retry", Date.now() + "-" + version.failures);
      photo.src = url.href;
    }

    function updateTile(tile) {
      const level = terrainLevelAt(map, tile.bounds);
      if (level < 0) return;
      requestVersion(tile.versions[level]);
      if (level > 0) requestVersion(tile.versions[0]);
      let selected = level;
      while (selected >= 0 && !tile.versions[selected].photo) selected--;
      if (selected < 0 || selected === tile.selected) return;
      const previous = tile.layer;
      const image = tile.versions[selected].photo;
      image.dataset.terrainLevel = String(selected);
      tile.layer = L.imageOverlay(image, tile.bounds, {
        pane: paneName, className, alt: ""
      }).addTo(map);
      tile.selected = selected;
      if (previous) map.removeLayer(previous);
    }

    map.once("unload", () => {
      disposed = true;
      retryTimers.forEach(timer => clearTimeout(timer));
      retryTimers.clear();
      pendingLoads.forEach(cancel => cancel());
    });

    return function refreshArtwork(view) {
      if (disposed) return;
      tiles.forEach(tile => {
        if (view.intersects(tile.bounds)) updateTile(tile);
      });
    };
  }

  // One extra octave, aligned to the v14 grid. The v14 raster and its HD tiles
  // stay mounted underneath this pane even if a request or a decode fails.
  const zoomRoot = new URL("./assets/maps/zoom/", script && script.src || document.baseURI);
  const zoomVersion = "?v=atlas-v14-1";
  const zoomAttached = new WeakMap();

  function zoomCells(bounds, canRead) {
    const w = 80, h = 71.5, gutter = 3 / 24; // Same world bounds at 1.5x resolution.
    const west = bounds.getWest(), east = bounds.getEast();
    const top = 715 - bounds.getNorth(), bottom = 715 - bounds.getSouth();
    const x0 = Math.max(-2, Math.floor(west / w)), x1 = Math.min(18, Math.ceil(east / w));
    const y0 = Math.max(-2, Math.floor(top / h)), y1 = Math.min(12, Math.ceil(bottom / h));
    const cells = [];
    for (let r = y0; r < y1; r++) {
      for (let c = x0; c < x1; c++) {
        const parent = "r" + Math.floor(r / 2) + "c" + Math.floor(c / 2);
        const restricted = c < 0 || c >= 16 || r < 0 || r >= 10;
        if (restricted && !canRead(parent)) continue;
        const right = c & 1, lower = r & 1;
        const q = lower * 2 + right;
        // A private gutter must never sample a neighbour's territory, even
        // when this account is currently entitled to both sectors.
        const leftX = c * w - ((restricted ? right : c > 0) ? gutter : 0);
        const rightX = (c + 1) * w + ((restricted ? !right : c < 15) ? gutter : 0);
        const topY = r * h - ((restricted ? lower : r > 0) ? gutter : 0);
        const bottomY = (r + 1) * h + ((restricted ? !lower : r < 9) ? gutter : 0);
        const dx = (c + .5) * w - (west + east) / 2;
        const dy = (r + .5) * h - (top + bottom) / 2;
        cells.push({
          id: parent + "." + q, parent, q, restricted, distance: dx * dx + dy * dy,
          bounds: [[715 - bottomY, leftX], [715 - topY, rightX]]
        });
      }
    }
    return cells.sort((a, b) => a.distance - b.distance);
  }

  function attachZoom(map, canRead, readPrivate) {
    if (!map || !window.L?.imageOverlay || typeof Image !== "function" ||
        typeof map.createPane !== "function" || typeof map.getZoom !== "function") return;
    if (zoomAttached.has(map)) return zoomAttached.get(map);
    const host = map.getContainer(), paneName = "mapZoomTiles";
    const pane = map.getPane?.(paneName) || map.createPane(paneName);
    pane.style.zIndex = "411";
    pane.style.pointerEvents = "none";
    const limit = phone ? 2 : 3;
    const records = new Map(), pending = new Set(), failures = new Map();
    let queue = [], moving = false, zooming = false, closed = false, timer = null;
    let observer, clock = 0;
    const allowed = tile => !tile.restricted || canRead(tile.parent);
    const eligible = () => !closed && !document.hidden && (host.clientWidth || host.offsetWidth) > 0 &&
      (host.clientHeight || host.offsetHeight) > 0 &&
      map.getZoom() >= zoomThreshold();
    const active = () => !moving && !zooming && eligible();
    const current = item => records.get(item.tile.id) === item && active() && allowed(item.tile);

    function unmount(item) {
      if (!item.layer) return;
      if (map.removeLayer) map.removeLayer(item.layer);
      else item.layer.remove?.();
      item.layer = null;
    }

    function release(item) {
      if (records.get(item.tile.id) !== item) return;
      records.delete(item.tile.id);
      pending.delete(item);
      staged.delete(item);
      clearTimeout(item.timeout);
      item.abort?.abort();
      unmount(item);
      item.photo.onload = item.photo.onerror = null;
      item.photo.removeAttribute?.("src");
      if (item.url) URL.revokeObjectURL(item.url);
    }

    // Present all newly decoded, visible quarters together. Never demote an
    // existing sharp image while panning or wait indefinitely for a slow tile.
    const staged = new Set();
    let revealTimer = null;
    function reveal() {
      clearTimeout(revealTimer);
      revealTimer = null;
      for (const item of staged) {
        if (current(item) && !pending.has(item)) mount(item);
      }
      staged.clear();
    }
    function mount(item) {
      if (item.layer || !current(item)) return;
      const className = "map-zoom-tile " + (item.tile.restricted ? "map-zoom-private" : "map-zoom-public");
      item.layer = window.L.imageOverlay(item.photo, item.tile.bounds, {
        pane: paneName, interactive: false, bubblingMouseEvents: false, className, alt: ""
      });
      item.layer.once?.("error", () => release(item));
      item.layer.addTo(map);
    }

    // Retry a transient error once while the view is still at rest. A gesture,
    // a permission change or an offline tab must not start a stale download.
    function forgetFailure(id) {
      clearTimeout(failures.get(id)?.timer);
      failures.delete(id);
    }

    function defer(tile) {
      const first = !failures.has(tile.id);
      forgetFailure(tile.id);
      const entry = {tile, until: Date.now() + (first ? 4000 : 15000)};
      failures.set(tile.id, entry);
      if (first) entry.timer = setTimeout(schedule, 4050);
    }

    function settle(item, ok) {
      if (!pending.delete(item)) return;
      clearTimeout(item.timeout);
      item.photo.onload = item.photo.onerror = null;
      if (ok && current(item)) {
        forgetFailure(item.tile.id);
        staged.add(item);
      } else {
        if (!ok && current(item)) defer(item.tile);
        release(item);
      }
      pump();
    }

    async function request(item) {
      const { tile, photo } = item;
      try {
        if (!current(item)) return settle(item, false);
        let src;
        if (tile.restricted) {
          item.abort = new AbortController();
          const bytes = await readPrivate(tile.parent, tile.q, item.abort.signal);
          if (!bytes || !current(item)) return settle(item, false);
          item.url = URL.createObjectURL(new Blob([bytes], {type:"image/webp"}));
          src = item.url;
        } else {
          const url = new URL(tile.id + ".webp" + zoomVersion, zoomRoot);
          if (failures.has(tile.id)) url.searchParams.set("retry", Date.now());
          src = url.href;
        }
        photo.decoding = "async";
        photo.fetchPriority = "low";
        if (photo.dataset) photo.dataset.zoomTile = tile.id;
        photo.onerror = () => settle(item, false);
        photo.onload = async () => {
          try {
            if (photo.decode) await photo.decode();
            settle(item, photo.naturalWidth > 0 && photo.naturalHeight > 0);
          } catch { settle(item, false); }
        };
        photo.src = src;
      } catch { settle(item, false); }
    }

    function pump() {
      if (!active()) return;
      while (pending.size < limit && queue.length) {
        const tile = queue.shift();
        if (records.has(tile.id) || !allowed(tile) || Date.now() < failures.get(tile.id)?.until) continue;
        const item = {tile, photo: new Image(), used: ++clock};
        records.set(tile.id, item);
        pending.add(item);
        item.timeout = setTimeout(() => settle(item, false), 20000);
        request(item);
      }
      if (!pending.size && !queue.length) reveal();
      else if (staged.size && !revealTimer) revealTimer = setTimeout(reveal, 1200);
    }

    function pause() {
      clearTimeout(revealTimer);
      revealTimer = null;
      staged.clear();
      clearTimeout(timer);
      timer = null;
      queue = [];
      for (const item of pending) release(item);
    }

    function refresh() {
      timer = null;
      if (!active()) return;
      const tiles = zoomCells(map.getBounds(), canRead);
      const wanted = new Set(tiles.map(tile => tile.id));
      for (const id of failures.keys()) if (!wanted.has(id)) forgetFailure(id);
      const idle = [];
      for (const item of records.values()) {
        if (!allowed(item.tile)) release(item);
        else if (!wanted.has(item.tile.id)) {
          if (pending.has(item)) release(item);
          else { staged.delete(item); unmount(item); idle.push(item); }
        }
      }
      // A decoded 1926 x 1722 quarter costs ~13 MB. Only cache offscreen
      // neighbours when visible quarters leave room. Never drop visible detail.
      const idleLimit = Math.max(0, Math.min(phone ? 1 : 2, (phone ? 4 : 8) - wanted.size));
      idle.sort((a,b) => b.used - a.used).slice(idleLimit).forEach(release);
      queue = [];
      for (const tile of tiles) {
        const item = records.get(tile.id);
        if (!item) queue.push(tile);
        else {
          item.used = ++clock;
          if (!pending.has(item) && !item.layer) staged.add(item);
        }
      }
      pump();
    }

    function schedule(event) {
      clearTimeout(timer);
      if (event?.type === "online") failures.forEach((v, id) => forgetFailure(id));
      if (!eligible()) {
        failures.forEach((v, id) => forgetFailure(id));
        pause();
        for (const item of records.values()) release(item);
      } else if (!moving && !zooming) {
        timer = setTimeout(refresh, 130);
      }
    }

    function accessChanged() {
      // Rights changes must take effect synchronously, including in an inactive
      // tab or during a gesture. Cached private images are subject to the same rule.
      for (const item of records.values()) if (!allowed(item.tile)) release(item);
      for (const [id, entry] of failures) if (!allowed(entry.tile)) forgetFailure(id);
      queue = queue.filter(allowed);
      schedule();
    }

    const onMove = () => { moving = true; pause(); };
    const onZoom = () => { zooming = true; pause(); };
    const moved = () => { moving = false; schedule(); };
    const zoomed = () => { zooming = false; schedule(); };
    const events = {movestart:onMove, zoomstart:onZoom, moveend:moved, zoomend:zoomed, resize:schedule};
    function destroy() {
      if (closed) return;
      closed = true;
      pause();
      for (const item of records.values()) release(item);
      for (const [name, handler] of Object.entries(events)) map.off?.(name, handler);
      observer?.disconnect();
      document.removeEventListener?.("visibilitychange", schedule);
      window.removeEventListener?.("online", schedule);
      failures.forEach((v, id) => forgetFailure(id));
      zoomAttached.delete(map);
    }
    const controller = {accessChanged, destroy};
    zoomAttached.set(map, controller);
    for (const [name, handler] of Object.entries(events)) map.on(name, handler);
    document.addEventListener("visibilitychange", schedule);
    window.addEventListener("online", schedule);
    if (typeof ResizeObserver === "function") {
      observer = new ResizeObserver(schedule);
      observer.observe(host);
    }
    map.once("unload", destroy);
    map.whenReady(schedule);
    return controller;
  }

  window.LLMapDetail = { attach, attachBase, terrainLevelAt, createTerrainArtwork, attachZoom };
}());
