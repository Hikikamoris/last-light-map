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

  // Leaflet normally resizes each raster for every intermediate pinch frame.
  // Keep the laid-out dimensions fixed for that gesture, then project once at
  // the exact final scale. This never changes the source resolution or filter.
  let MotionOverlay;
  function terrainOverlay(image, bounds, options) {
    const L = window.L;
    if (!phone || !L.ImageOverlay?.extend || !L.DomUtil?.setTransform) {
      return L.imageOverlay(image, bounds, options);
    }
    if (!MotionOverlay) {
      MotionOverlay = L.ImageOverlay.extend({
        getEvents() {
          const events = L.ImageOverlay.prototype.getEvents.call(this);
          events.zoomend = this._finishPinch;
          return events;
        },
        _project(bounds) {
          // Project both corners. Rounded dimensions from a previous zoom
          // would otherwise magnify a one-pixel error into a visible seam.
          const el = this._image;
          const size = bounds.getSize();
          const sx = size.x / parseFloat(el.style.width);
          const sy = size.y / parseFloat(el.style.height);
          const {x,y} = bounds.min;
          el.style[L.DomUtil.TRANSFORM] = "translate3d(" + x + "px," + y + "px,0) scale(" + sx + "," + sy + ")";
        },
        _reset(event) {
          if (event?.pinch && this._zoomAnimated && this._image?.style.width && parseFloat(this._image.style.height) > 0 && parseFloat(this._image.style.width) > 0) {
            this._project(new L.Bounds(this._map.latLngToLayerPoint(this._bounds.getNorthWest()),
              this._map.latLngToLayerPoint(this._bounds.getSouthEast())));
            this._pinching = true;
            return;
          }
          this._pinching = false;
          L.ImageOverlay.prototype._reset.call(this);
        },
        _animateZoom(event) {
          if (!this._pinching) return L.ImageOverlay.prototype._animateZoom.call(this, event);
          const map = this._map;
          this._project(map._latLngBoundsToNewLayerBounds(this._bounds, event.zoom, event.center));
        },
        _finishPinch() {
          if (this._pinching && this._map) this._reset();
        }
      });
    }
    return new MotionOverlay(image, bounds, options);
  }

  function notifyTerrainChanged(map) {
    map.fire("ll:terrain-change");
  }

  // Paint a lightweight overview before asking for the full raster.
  function attachBase(map,bounds) {
    if(originals.has(map))return originals.get(map).overview;
    var overview=terrainOverlay(overviewUrl,bounds,{opacity:0,className:"map-base-overview",alt:"Обзор карты"});
    var baseState={overview:overview, overviewReady:false, fullReady:false};
    var full=null,fallback=false,retryAt=0,stopped=false;
    var overviewTimer=null,fullTimer=null,retryTimer=null,autoRetryUsed=false,failures=0;
    function clearOverviewTimer(){
      if(overviewTimer!==null){clearTimeout(overviewTimer);overviewTimer=null;}
    }
    function clearBaseRetry(){
      if(retryTimer!==null){clearTimeout(retryTimer);retryTimer=null;}
    }
    function clearFullTimer(){
      if(fullTimer!==null){clearTimeout(fullTimer);fullTimer=null;}
    }
    function discardFull(layer){
      clearFullTimer();
      full=null;
      // Removing a Leaflet overlay alone leaves its image request running.
      // Invalidate the layer first, so stale load/error/decode callbacks are inert.
      map.removeLayer(layer);
      layer.getElement?.()?.removeAttribute("src");
      failures++;
    }
    function failedFull(layer){
      if(stopped||full!==layer||baseState.fullReady)return;
      discardFull(layer);
      retryAt=Date.now()+15000;
      // Retry once without input. Persistent failures wait for a later map
      // interaction or a reconnect, rather than downloading in a loop.
      if(!autoRetryUsed){
        autoRetryUsed=true;
        retryTimer=setTimeout(function(){retryTimer=null;retryAt=0;refresh();},15000);
      }
    }
    function refresh(){
      var el=map.getContainer();
      if(stopped||full||(!baseState.overviewReady&&!fallback)||(!fallback&&map.getZoom()<ORIGINAL_ZOOM)||Date.now()<retryAt||!el.clientWidth||!el.clientHeight)return;
      clearBaseRetry();
      // A retry can bypass a cached error without changing normal cache reuse.
      var selectedUrl=phone?mobileUrl:originalUrl;
      var url=failures?selectedUrl+"&retry="+Date.now()+"-"+failures:selectedUrl;
      var layer=terrainOverlay(url,bounds,{opacity:0,className:"map-base-full",alt:"Карта"});
      full=layer;
      layer.once("load",async function(){
        // Leave the overview underneath until the full photo is paintable.
        const photo = layer.getElement?.();
        if (photo?.decode) {
          try { await photo.decode(); } catch { /* use the native image load fallback */ }
        }
        if(stopped||full!==layer)return;
        clearFullTimer();
        layer.setOpacity(1);
        baseState.fullReady=true;
        map.removeLayer(overview);
        notifyTerrainChanged(map);
      });
      layer.once("error",function(){failedFull(layer);});
      // Bound the whole attempt, including a stalled decode after load.
      fullTimer=setTimeout(function(){failedFull(layer);},IMAGE_REQUEST_TIMEOUT);
      layer.addTo(map);
    }
    function online(){
      clearBaseRetry();
      autoRetryUsed=false;
      retryAt=0;
      // A reconnect may not deliver an error for an old in-flight request.
      if(full&&!baseState.fullReady)discardFull(full);
      refresh();
    }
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
      stopped=true;clearOverviewTimer();clearBaseRetry();clearFullTimer();
      if(full&&!baseState.fullReady){
        full.getElement?.()?.removeAttribute("src");
        full=null;
      }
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

    var terrainDirty = false;
    function updateStatus() {
      var pending = false;
      wanted.forEach(function (id) { var record = records.get(id); if (record && (record.state === "queued" || record.state === "loading")) pending = true; });
      var hidden = !pending || !isVisible() || map.getZoom() < MIN_ZOOM;
      if (status.hidden !== hidden) status.hidden = hidden;
      if (terrainDirty) {
        terrainDirty = false;
        notifyTerrainChanged(map);
      }
    }

    function hide(record) {
      if (!record.overlay) return;
      map.removeLayer(record.overlay);
      record.overlay = null;
      terrainDirty = true;
    }

    function show(record) {
      if (disposed || record.overlay || record.state !== "ready" || !wanted.has(record.id) || map.getZoom() < MIN_ZOOM || !isVisible()) return;
      var overlay = terrainOverlay(record.photo, record.bounds, {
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
      terrainDirty = true;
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
      photo.onload = async function () {
        try {
          if (photo.decode) await photo.decode();
          finish(photo.naturalWidth > 0 && photo.naturalHeight > 0);
        } catch { finish(false); }
      };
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

    // During a continuous swipe load the next strip as it comes into view,
    // instead of waiting for inertia to finish. Reconcile only at crossings.
    var lastRange = "", sampledAt = 0;
    function rangeId(range) {
      return range ? [range.firstColumn, range.lastColumn, range.firstRow, range.lastRow].join(",") : "";
    }
    function sampleMove() {
      if (disposed || document.hidden || map.getZoom() < MIN_ZOOM) return;
      var now = Date.now();
      if (now - sampledAt < 90) return;
      sampledAt = now;
      if (rangeId(tileRange(map.getBounds())) !== lastRange) refresh();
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
      lastRange = rangeId(range);
      wanted = new Set(next.map(function (record) { return record.id; }));
      // Keep recently viewed neighbours mounted during back-and-forth swipes.
      // trimCache bounds their lifetime. Zooming out still removes every tile.
      // Retain already mounted mid-level fallback tiles on phones. Their
      // LRU budget below is unchanged and bounds their lifetime.
      records.forEach(function (record) {
        if (!wanted.has(record.id) && (!phone || !next.length)) hide(record);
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
        map.on("move", sampleMove);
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
        map.off("move", sampleMove);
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
      tile.layer = terrainOverlay(image, tile.bounds, {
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
    // A tile belongs to the map, not to the gesture that started its download.
    // Keep useful requests and decoded neighbours across move/zoom boundaries.
    let wanted = new Set(), nearby = new Set(), enabled = false, rangeKey = "";
    let queue = [], moving = false, zooming = false, closed = false, timer = null;
    let observer, clock = 0, lastSample = 0, revealTimer = null;
    const staged = new Set();
    // Limit composited surfaces independently from the recent return path.
    // Recently decoded public images may stay detached for a few seconds.
    // A mobile browser can reclaim their decoded pixels under memory pressure.
    const ram = window.navigator?.deviceMemory || 4;
    const budget = phone ? (ram <= 2 ? 4 : 6) : 8;
    const historyLimit = phone ? (ram <= 2 ? 4 : ram <= 4 ? 8 : 10) : budget;
    let trimTimer = null, previousCenter = null, heading = null, headingTime = 0;
    function trimAfterSwipe() {
      clearTimeout(trimTimer);
      if (!phone || closed || moving || zooming || records.size <= 4) return;
      trimTimer = setTimeout(() => {
        if (closed || moving || zooming) return;
        const idle = [...records.values()].filter(item => !wanted.has(item.tile.id));
        idle.sort((a,b) => b.used - a.used).slice(Math.max(0,4-wanted.size)).forEach(release);
        rangeKey = "";
      }, 9000);
    }
    function neighbours(bounds, ids) {
      if (!phone || !ids.size || ids.size >= budget || !window.L.latLngBounds) return [];
      const connection = window.navigator?.connection;
      if (connection?.saveData || /^(slow-)?2g$/.test(connection?.effectiveType)) return [];
      const west=bounds.getWest(), east=bounds.getEast(), north=bounds.getNorth(), south=bounds.getSouth();
      const x=(east+west)/2, y=(north+south)/2, w=east-west, h=north-south;
      const now=Date.now();
      if (previousCenter && moving && !zooming) {
        const dx=(x-previousCenter.x)/w, dy=(y-previousCenter.y)/h;
        if (Math.max(Math.abs(dx), Math.abs(dy)) > .015) {
          heading = Math.abs(dx) >= Math.abs(dy) ? [Math.sign(dx),0] : [0,Math.sign(dy)];
          headingTime=now;
        }
      }
      previousCenter={x,y};
      const next = zooming || now-headingTime>450 ? null : heading;
      // Look ahead in the direction of travel. Never speculate about private land.
      const ax = Math.min(46,w*1.32), ay = Math.min(45,h*1.16);
      const marginX = Math.min(30,w*.86), marginY = Math.min(18,h*.34);
      const [vx,vy] = next || [0,0];
      const far = window.L.latLngBounds(
        [south-(vy<0 ? ay : vy>0 ? 0 : marginY),west-(vx<0 ? ax : vx>0 ? 0 : marginX)],
        [north+(vy>0 ? ay : vy<0 ? 0 : marginY),east+(vx>0 ? ax : vx<0 ? 0 : marginX)]
      );
      return zoomCells(far, () => false).filter(tile => !ids.has(tile.id))
        .slice(0,Math.min(2,budget-ids.size));
    }
    // Each public close-up is opaque. A fully covered phone viewport can
    // skip compositing both larger fallback layers. They stay mounted and
    // ready. Restore them synchronously before a gesture exposes any gap.
    let covered = false;
    function setCovered(next) {
      if (covered === next) return;
      covered = next;
      host.toggleAttribute?.("data-covered-terrain", next);
    }
    function checkCoverage() {
      if (!phone || !enabled || zooming || !host.toggleAttribute || closed) return;
      const view = map.getBounds();
      // Hysteresis keeps the compositor stable near a boundary.
      const bounds = view.pad(covered ? .025 : .16);
      const west=bounds.getWest(), east=bounds.getEast();
      const top=715-bounds.getNorth(), bottom=715-bounds.getSouth();
      if (west < 0 || east > 1280 || top < 0 || bottom > 715) return setCovered(false);
      for (let r=Math.floor(top/71.5); r<Math.ceil(bottom/71.5); r++) {
        for (let c=Math.floor(west/80); c<Math.ceil(east/80); c++) {
          const item = records.get('r'+(r>>1)+'c'+(c>>1)+'.'+(2*(r&1)+(c&1)));
          if (!item?.layer || !item.photo.complete || !item.photo.naturalWidth) return setCovered(false);
        }
      }
      setCovered(true);
    }
    const allowed = tile => !tile.restricted || canRead(tile.parent);
    const current = item => !closed && records.get(item.tile.id) === item && allowed(item.tile);
    const visible = () => !document.hidden && (host.clientWidth || host.offsetWidth) > 0 &&
      (host.clientHeight || host.offsetHeight) > 0;
    function unmount(item) {
      if (!item.layer) return;
      if (map.removeLayer) map.removeLayer(item.layer);
      else item.layer.remove?.();
      item.cachedLayer = item.layer;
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
      item.cachedLayer = null;
      item.photo.onload = item.photo.onerror = null;
      item.photo.removeAttribute?.("src");
      if (item.url) {
        URL.revokeObjectURL(item.url);
        item.url = null;
      }
    }

    function mount(item) {
      if (!enabled || item.layer || !current(item) || pending.has(item)) return;
      if (item.cachedLayer) {
        item.layer = item.cachedLayer;
        item.cachedLayer = null;
        item.layer.addTo(map);
        return;
      }
      const className = "map-zoom-tile " + (item.tile.restricted ? "map-zoom-private" : "map-zoom-public");
      item.layer = terrainOverlay(item.photo, item.tile.bounds, {
        pane: paneName, interactive: false, bubblingMouseEvents: false, className, alt: ""
      });
      item.layer.once?.("error", () => { setCovered(false); release(item); defer(item.tile); });
      item.layer.addTo(map);
    }

    function reveal() {
      clearTimeout(revealTimer);
      revealTimer = null;
      for (const item of staged) if (wanted.has(item.tile.id) || nearby.has(item.tile.id)) mount(item);
      staged.clear();
      checkCoverage();
    }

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
        if (wanted.has(item.tile.id) || nearby.has(item.tile.id)) staged.add(item);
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
        photo.fetchPriority = wanted.has(tile.id) ? "auto" : "low";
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
      if (closed || !enabled || document.hidden) return;
      while (pending.size < limit && queue.length) {
        const tile = queue.shift();
        if (records.has(tile.id) || !allowed(tile) || Date.now() < failures.get(tile.id)?.until) continue;
        const item = {tile, photo: new Image(), used: ++clock};
        records.set(tile.id, item);
        pending.add(item);
        item.timeout = setTimeout(() => settle(item, false), 20000);
        request(item);
      }
      if (!staged.size) return;
      // Preserve a coordinated first paint at rest. A neighbour being fetched
      // speculatively must never block visible detail.
      const waiting = queue.some(t => wanted.has(t.id)) ||
        Array.from(pending).some(item => wanted.has(item.tile.id));
      if (moving || zooming || !waiting) reveal();
      else if (!revealTimer) revealTimer = setTimeout(reveal, 620);
    }

    function suspend(reuse) {
      setCovered(false);
      enabled = false;
      clearTimeout(trimTimer);
      previousCenter = heading = null;
      rangeKey = "";
      queue = [];
      wanted.clear();
      nearby.clear();
      clearTimeout(revealTimer);
      revealTimer = null;
      staged.clear();
      failures.forEach((v, id) => forgetFailure(id));
      let keep = reuse ? Math.min(budget, phone ? 4 : budget) : 0;
      const newest = Array.from(records.values()).sort((a, b) => b.used - a.used);
      for (const item of newest) {
        if (keep && !pending.has(item) && allowed(item.tile)) { unmount(item); keep--; }
        else release(item);
      }
    }

    function refresh(inMotion = false) {
      clearTimeout(timer);
      timer = null;
      if (closed) return;
      lastSample = Date.now();
      if ((!inMotion || !enabled) && !visible()) return suspend(false);
      if (map.getZoom() < zoomThreshold()) {
        // A live pinch can reverse before the fingers lift. Do not tear down
        // the high layer until the final scale and lower layer are settled.
        if (!moving && !zooming) suspend(map.getZoom() >= zoomThreshold() - .5);
        return;
      }
      enabled = true;
      const bounds = map.getBounds();
      const tiles = zoomCells(bounds, canRead).filter(tile => tile.restricted || !window.LLAtlas3D?.only);
      const ids = new Set(tiles.map(tile => tile.id));
      const ahead = window.LLAtlas3D?.only ? [] : neighbours(bounds, ids);
      const signature = tiles.map(t => t.id).sort().join(",") + "|" + ahead.map(t => t.id).sort().join(",");
      if (inMotion && signature === rangeKey) {
        if (staged.size) reveal();
        return;
      }
      rangeKey = signature;
      wanted = ids;
      nearby = new Set(ahead.map(t => t.id));
      for (const id of failures.keys()) if (!wanted.has(id) && !nearby.has(id)) forgetFailure(id);
      const idle = [];
      for (const item of records.values()) {
        const id = item.tile.id;
        if (!allowed(item.tile)) { release(item); continue; }
        if (wanted.has(id)) {
          item.used = ++clock;
          if (!staged.has(item)) mount(item);
        } else {
          if (nearby.has(id)) {
            if (!staged.has(item)) mount(item);
            continue;
          }
          staged.delete(item);
          idle.push(item);
        }
      }
      // Keep only nearby terrain in the compositor. Older public images
      // can be mounted on reversal without starting a second decode job.
      const active = wanted.size + nearby.size;
      const keepMounted = Math.max(0, budget - active);
      const keepRecent = Math.max(0, historyLimit - active);
      idle.sort((a,b) => b.used - a.used).forEach((item, i) => {
        if (i < keepMounted) return;
        if (i < keepRecent && !item.tile.restricted && !pending.has(item)) unmount(item);
        else release(item);
      });
      queue = tiles.filter(tile => !records.has(tile.id) && !(Date.now() < failures.get(tile.id)?.until));
      let needed = Math.min(limit, queue.length) - (limit - pending.size);
      for (const item of pending) {
        if (needed <= 0) break;
        if (!wanted.has(item.tile.id)) { release(item); needed--; }
      }
      for (const tile of ahead) if (!records.has(tile.id)) queue.push(tile);
      pump();
      checkCoverage();
      trimAfterSwipe();
    }

    function schedule(event) {
      if (closed) return;
      if (event?.type === "online") failures.forEach((v, id) => forgetFailure(id));
      if (document.hidden) { clearTimeout(timer); timer = null; suspend(false); return; }
      clearTimeout(timer);
      timer = setTimeout(refresh, 0);
    }
    function accessChanged() {
      for (const item of records.values()) if (!allowed(item.tile)) release(item);
      for (const [id, entry] of failures) if (!allowed(entry.tile)) forgetFailure(id);
      queue = queue.filter(allowed);
      schedule();
    }

    // Sample the motion at most once per 72 ms. The map pane itself moves
    // every frame without a DOM scan, network restart or tile detachment.
    function sample() {
      if (covered) checkCoverage();
      if (closed || (!moving && !zooming) || timer !== null || document.hidden) return;
      timer = setTimeout(() => refresh(true), Math.max(0, 72 - (Date.now() - lastSample)));
    }
    const onMove = () => { moving = true; };
    const onZoom = () => { setCovered(false); zooming = true; heading = null; };
    const moved = () => { moving = false; schedule(); };
    function resized() { setCovered(false); schedule(); }
    const zoomed = () => { zooming = false; schedule(); };
    const events = {movestart:onMove, zoomstart:onZoom, move:sample, moveend:moved, zoomend:zoomed, resize:resized};
    function destroy() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      suspend(false);
      for (const [name, handler] of Object.entries(events)) map.off?.(name, handler);
      observer?.disconnect();
      document.removeEventListener?.("visibilitychange", schedule);
      window.removeEventListener?.("online", schedule);
      zoomAttached.delete(map);
    }
    const controller = {accessChanged, destroy};
    zoomAttached.set(map, controller);
    for (const [name, handler] of Object.entries(events)) map.on(name, handler);
    document.addEventListener("visibilitychange", schedule);
    window.addEventListener("online", schedule);
    if (typeof ResizeObserver === "function") {
      observer = new ResizeObserver(resized);
      observer.observe(host);
    }
    map.once("unload", destroy);
    map.whenReady(schedule);
    return controller;
  }

  window.LLMapDetail = { terrainOverlay, attach, attachBase, terrainLevelAt, createTerrainArtwork, attachZoom };
}());
