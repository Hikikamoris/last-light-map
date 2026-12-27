/* RP wall, master-only player aliases, and audience-restricted map markers. */
(function () {
  function encodeMarkerDesign(shapes) {
    if (!Array.isArray(shapes)) return "v1:";
    var allowed = { c: 1, s: 1, l: 1, t: 1, d: 1, x: 1 };
    return "v1:" + shapes.slice(0, 5).map(function (shape) {
      var type = allowed[shape.t] ? shape.t : "c";
      var x = Math.max(0, Math.min(35, Math.round((Number(shape.x) || 0) * 35 / 100)));
      var y = Math.max(0, Math.min(35, Math.round((Number(shape.y) || 0) * 35 / 100)));
      var size = Math.max(3, Math.min(18, Math.round(Number(shape.s) || 10)));
      var rotation = Math.max(0, Math.min(3, Math.round(Number(shape.r) || 0)));
      return type + x.toString(36) + y.toString(36) + size.toString(36) + rotation.toString(36);
    }).join("");
  }

  function decodeMarkerDesign(symbol) {
    symbol = String(symbol || "");
    if (symbol.indexOf("v1:") !== 0) return null;
    var body = symbol.slice(3), allowed = { c: 1, s: 1, l: 1, t: 1, d: 1, x: 1 };
    if (!body || body.length > 25 || body.length % 5) return null;
    var shapes = [];
    for (var i = 0; i < body.length; i += 5) {
      var part = body.slice(i, i + 5), type = part.charAt(0);
      var x = parseInt(part.charAt(1), 36), y = parseInt(part.charAt(2), 36);
      var size = parseInt(part.charAt(3), 36), rotation = parseInt(part.charAt(4), 36);
      if (!allowed[type] || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(size) || !Number.isFinite(rotation) || x > 35 || y > 35 || size < 3 || size > 18 || rotation > 3) return null;
      shapes.push({ t: type, x: Math.round(x * 100 / 35), y: Math.round(y * 100 / 35), s: size, r: rotation });
    }
    return shapes;
  }

  function normalizeStudioShape(shape) {
    if (!shape || typeof shape !== "object") return null;
    var type = String(shape.t || ""), allowed = { c: 1, s: 1, l: 1, t: 1, d: 1, x: 1, L: 1, p: 1, e: 1 };
    if (!allowed[type]) return null;
    function coord(value) { return Math.max(0, Math.min(100, Math.round(Number(value) || 0))); }
    var out = { t: type, s: Math.max(1, Math.min(18, Math.round(Number(shape.s) || 4))), fill: !!shape.fill };
    if (type === "p" || type === "e") {
      if (!Array.isArray(shape.points) || shape.points.length < 2) return null;
      out.points = compactStudioStroke(shape.points).map(function (point) { return { x: coord(point.x), y: coord(point.y) }; });
      return out.points.length >= 2 ? out : null;
    }
    if (type === "L") {
      out.x1 = coord(shape.x1); out.y1 = coord(shape.y1); out.x2 = coord(shape.x2); out.y2 = coord(shape.y2);
      return out;
    }
    out.x = coord(shape.x); out.y = coord(shape.y);
    out.s = Math.max(3, Math.min(18, Math.round(Number(shape.s) || 10)));
    out.r = Math.max(0, Math.min(7, Math.round(Number(shape.r) || 0)));
    return out;
  }

  var STUDIO_STROKE_POINTS = 240;
  function compactStudioStroke(points) {
    if (points.length <= STUDIO_STROKE_POINTS) return points;
    // Keep both ends and sample the complete stroke within the existing marker size budget.
    return Array.from({ length: STUDIO_STROKE_POINTS }, function (_, index) {
      return points[Math.round(index * (points.length - 1) / (STUDIO_STROKE_POINTS - 1))];
    });
  }

  function studioMinShapeSize(shape) {
    return shape && (shape.t === "p" || shape.t === "L" || shape.t === "e") ? 1 : 3;
  }

  function parseStudioDesign(value) {
    try {
      var raw = typeof value === "string" ? JSON.parse(value) : value;
      if (!raw || raw.v !== 1 || !Array.isArray(raw.shapes) || raw.shapes.length > 20) return null;
      var shapes = raw.shapes.map(normalizeStudioShape);
      return shapes.every(Boolean) ? shapes : null;
    } catch (error) { return null; }
  }

  function serializeStudioDesign(shapes) {
    if (!Array.isArray(shapes) || shapes.length > 20) return "";
    var clean = shapes.map(normalizeStudioShape);
    if (!clean.every(Boolean)) return "";
    return JSON.stringify({ v: 1, shapes: clean });
  }

  function unpackStudioShapes(source) {
    var output = [], i = 0;
    function read2() { var value = parseInt(source.slice(i, i + 2), 36); i += 2; return value; }
    function read1() { var value = parseInt(source.charAt(i), 36); i += 1; return value; }
    while (i < source.length && output.length <= 20) {
      var type = source.charAt(i++), item;
      if (type === "p" || type === "e") {
        var width = read1(), count = parseInt(source.slice(i, i + 2), 36); i += 2;
        if (!Number.isFinite(width) || !Number.isFinite(count) || count < 2 || count > 80 || i + count * 4 > source.length) return null;
        item = { t: type, s: width, fill: false, points: [] };
        for (var p = 0; p < count; p++) item.points.push({ x: read2(), y: read2() });
      } else if (type === "L") {
        item = { t: "L", x1: read2(), y1: read2(), x2: read2(), y2: read2(), s: read1(), fill: false };
      } else if ({ c: 1, s: 1, l: 1, t: 1, d: 1, x: 1 }[type]) {
        var x = read2(), y = read2(), size = read1(), flags = read1();
        if (!Number.isFinite(flags) || flags > 15) return null;
        item = { t: type, x: x, y: y, s: size, r: flags % 8, fill: flags >= 8 };
      } else return null;
      if (!Number.isFinite(item.s) || item.s < 1 || item.s > 18) return null;
      output.push(item);
    }
    return i === source.length && output.length <= 20 ? output : null;
  }

  function privateMarkerDesign(value) {
    if (!value) return "";
    var shapes = parseStudioDesign(value);
    if (!shapes) throw new Error("Не удалось прочитать рисунок метки. Выберите шаблон ещё раз.");
    return shapes.length ? serializeStudioDesign(shapes) : "";
  }

  function unpackMarkerDescription(value) {
    var raw = String(value || "");
    if (raw.indexOf("LLD1:") !== 0 || raw.charAt(7) !== ":") return { description: raw, shapes: null };
    var length = parseInt(raw.slice(5, 7), 36);
    if (!Number.isFinite(length) || length < 0 || length > 1000 || 8 + length > raw.length) return { description: raw, shapes: null };
    var description = raw.slice(8, 8 + length), shapes = unpackStudioShapes(raw.slice(8 + length));
    return shapes ? { description: description, shapes: shapes } : { description: raw, shapes: null };
  }

  function privateMarkerContent(marker) {
    if (typeof marker.design === "string") {
      return { description: String(marker.description ?? ""), shapes: parseStudioDesign(marker.design) };
    }
    return unpackMarkerDescription(marker.description);
  }

  function studioSnapshot() {
    return JSON.stringify({ name: studioState.name, title: studioState.title, description: studioState.description, color: studioState.color, caption: studioState.caption, shapes: studioState.shapes });
  }

  function commitStudioHistory() {
    if (!studioHistoryBaseline) { studioHistoryBaseline = studioSnapshot(); return; }
    var current = studioSnapshot();
    if (current === studioHistoryBaseline) return;
    studioUndo.push(studioHistoryBaseline);
    if (studioUndo.length > 60) studioUndo.shift();
    studioRedo = [];
    studioHistoryBaseline = current;
  }

  function restoreStudioHistory(snapshot) {
    try {
      var restored = JSON.parse(snapshot), shapes = parseStudioDesign({ v: 1, shapes: restored.shapes });
      if (!shapes) return false;
      studioState.name = restored.name; studioState.title = restored.title; studioState.description = restored.description;
      studioState.color = validPrivateColor(restored.color); studioState.caption = restored.caption; studioState.shapes = shapes; studioState.selected = -1;
      studioHistoryBaseline = studioSnapshot(); studioTool = ""; renderMarkerStudio(); return true;
    } catch (error) { return false; }
  }

  function stepStudioHistory(direction) {
    commitStudioHistory();
    var source = direction === "undo" ? studioUndo : studioRedo;
    var destination = direction === "undo" ? studioRedo : studioUndo;
    if (!source.length) return;
    destination.push(studioSnapshot());
    restoreStudioHistory(source.pop());
  }

  function rotateStudioShape(shape, direction) {
    if (!shape || shape.t === "e") return;
    var radians = (direction < 0 ? -1 : 1) * Math.PI / 4;
    if (shape.t === "L") {
      var cx = (shape.x1 + shape.x2) / 2, cy = (shape.y1 + shape.y2) / 2;
      [["x1", "y1"], ["x2", "y2"]].forEach(function (keys) {
        var dx = shape[keys[0]] - cx, dy = shape[keys[1]] - cy;
        shape[keys[0]] = Math.max(0, Math.min(100, cx + dx * Math.cos(radians) - dy * Math.sin(radians)));
        shape[keys[1]] = Math.max(0, Math.min(100, cy + dx * Math.sin(radians) + dy * Math.cos(radians)));
      });
      return;
    }
    if (shape.t === "p") {
      var minX = 100, minY = 100, maxX = 0, maxY = 0;
      shape.points.forEach(function (point) { minX = Math.min(minX, point.x); minY = Math.min(minY, point.y); maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y); });
      var centerX = (minX + maxX) / 2, centerY = (minY + maxY) / 2;
      shape.points.forEach(function (point) {
        var dx = point.x - centerX, dy = point.y - centerY;
        point.x = Math.max(0, Math.min(100, centerX + dx * Math.cos(radians) - dy * Math.sin(radians)));
        point.y = Math.max(0, Math.min(100, centerY + dx * Math.sin(radians) + dy * Math.cos(radians)));
      });
      return;
    }
    shape.r = ((Number(shape.r) || 0) + (direction < 0 ? 7 : 1)) % 8;
  }

  function geometryPointsForStudioMove(shape) {
    if (shape.t === "p" || shape.t === "e") return shape.points;
    if (shape.t === "L") return [{ x: shape.x1, y: shape.y1 }, { x: shape.x2, y: shape.y2 }];
    return [shape];
  }

  function moveStudioShape(shape, dx, dy) {
    var points = geometryPointsForStudioMove(shape);
    var minX = 100, maxX = 0, minY = 100, maxY = 0;
    points.forEach(function (point) {
      minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y);
    });
    // Limit a single offset for the whole shape, not individual vertices or ends.
    dx = Math.max(-minX, Math.min(100 - maxX, dx));
    dy = Math.max(-minY, Math.min(100 - maxY, dy));
    points.forEach(function (point) { point.x += dx; point.y += dy; });
    if (shape.t === "L") {
      shape.x1 = points[0].x; shape.y1 = points[0].y;
      shape.x2 = points[1].x; shape.y2 = points[1].y;
    }
  }

  function markerDesignSvg(symbol, size) {
    var shapes = decodeMarkerDesign(symbol);
    if (!shapes) return "";
    size = Math.max(12, Math.min(48, Number(size) || 17));
    return studioShapesSvgMarkup(shapes, "currentColor", size, -1);
  }

  function markerDesignShapesSvg(shapes, color, size) {
    if (!Array.isArray(shapes) || !shapes.length) return "";
    return studioShapesSvgMarkup(shapes, color || "currentColor", Math.max(12, Math.min(48, Number(size) || 17)), -1);
  }

  function studioShapeMarkup(shape, color, index, selected) {
    if (shape.t === "e") return "";
    var x = Math.round(Number(shape.x) || 0), y = Math.round(Number(shape.y) || 0), s = Math.max(1, Math.min(22, Number(shape.s) || 4));
    var angle = (Number(shape.r) || 0) * 45, width = shape.t === "p" || shape.t === "L" ? s : Math.max(1, s / 3);
    var attrs = (index >= 0 ? 'data-studio-shape="' + index + '" ' : "") + 'fill="' + (shape.fill && shape.t !== "p" && shape.t !== "L" ? color : "none") + '" stroke="' + color + '" stroke-width="' + (selected && studioMinShapeSize(shape) > 1 ? Math.max(width, 4) : width) + '" stroke-linecap="round" stroke-linejoin="round"';
    var transform = angle ? ' transform="rotate(' + angle + ' ' + x + ' ' + y + ')"' : "";
    if (shape.t === "c") return '<circle ' + attrs + ' cx="' + x + '" cy="' + y + '" r="' + s + '"></circle>';
    if (shape.t === "s") return '<rect ' + attrs + ' x="' + (x - s) + '" y="' + (y - s) + '" width="' + (s * 2) + '" height="' + (s * 2) + '" rx="2"' + transform + '></rect>';
    if (shape.t === "l") { var dx = Math.round(s * Math.cos(angle * Math.PI / 180)), dy = Math.round(s * Math.sin(angle * Math.PI / 180)); return '<line ' + attrs + ' x1="' + (x - dx) + '" y1="' + (y - dy) + '" x2="' + (x + dx) + '" y2="' + (y + dy) + '"></line>'; }
    if (shape.t === "L") { var cx = (Number(shape.x1) + Number(shape.x2)) / 2, cy = (Number(shape.y1) + Number(shape.y2)) / 2; return '<line ' + attrs + ' x1="' + Math.round(shape.x1) + '" y1="' + Math.round(shape.y1) + '" x2="' + Math.round(shape.x2) + '" y2="' + Math.round(shape.y2) + '"' + (angle ? ' transform="rotate(' + angle + ' ' + cx + ' ' + cy + ')"' : "") + '></line>'; }
    if (shape.t === "p") {
      var minX = 100, minY = 100, maxX = 0, maxY = 0;
      shape.points.forEach(function (point) { minX = Math.min(minX, point.x); minY = Math.min(minY, point.y); maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y); });
      var pathTransform = angle ? ' transform="rotate(' + angle + ' ' + ((minX + maxX) / 2) + ' ' + ((minY + maxY) / 2) + ')"' : "";
      return '<path ' + attrs + ' d="' + shape.points.map(function (point, i) { return (i ? "L" : "M") + Math.round(point.x) + " " + Math.round(point.y); }).join(" ") + '"' + pathTransform + '></path>';
    }
    if (shape.t === "t") return '<polygon ' + attrs + ' points="' + x + ',' + (y - s) + ' ' + (x + s) + ',' + (y + s) + ' ' + (x - s) + ',' + (y + s) + '"' + transform + '></polygon>';
    if (shape.t === "d") return '<polygon ' + attrs + ' points="' + x + ',' + (y - s) + ' ' + (x + s) + ',' + y + ' ' + x + ',' + (y + s) + ' ' + (x - s) + ',' + y + '"' + transform + '></polygon>';
    return '<path ' + attrs + ' d="M' + (x - s) + ' ' + y + 'H' + (x + s) + 'M' + x + ' ' + (y - s) + 'V' + (y + s) + '"' + transform + '></path>';
  }

  var studioMaskSequence = 0;
  function studioShapesMarkup(shapes, color, selected) {
    var output = [], solids = [], erasers = [], sequence = ++studioMaskSequence;
    function flush() {
      if (!solids.length) return;
      var content = solids.map(function (item) { return studioShapeMarkup(item.shape, color, item.index, item.index === selected); }).reverse().join("");
      if (erasers.length) {
        var id = "ll-erase-" + sequence + "-" + solids[solids.length - 1].index;
        output.push('<defs><mask id="' + id + '" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100" style="mask-type:luminance"><rect x="0" y="0" width="100" height="100" fill="white"></rect>' + erasers.slice().reverse().join("") + '</mask></defs><g mask="url(#' + id + ')">' + content + '</g>');
      } else output.push(content);
      solids = [];
    }
    // A stroke erases all older ink beneath it, never ink drawn afterwards.
    for (var index = (shapes || []).length - 1; index >= 0; index--) {
      var shape = shapes[index];
      if (shape.t !== "e") {
        solids.push({ shape: shape, index: index });
        continue;
      }
      flush();
      var d = shape.points.map(function (point, i) { return (i ? "L" : "M") + Math.round(point.x) + " " + Math.round(point.y); }).join(" ");
      erasers.push('<path d="' + d + '" fill="none" stroke="black" stroke-width="' + Math.max(1, Math.min(18, Number(shape.s) || 4)) + '" stroke-linecap="round" stroke-linejoin="round"></path>');
    }
    flush();
    return output.reverse().join("");
  }

  function studioShapesSvgMarkup(shapes, color, size, selected) {
    size = Math.max(12, Math.min(460, Number(size) || 17));
    return '<svg viewBox="0 0 100 100" width="' + size + '" height="' + size + '" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + studioShapesMarkup(shapes, color, selected) + '</svg>';
  }
  function validPrivateColor(color) { return /^#[0-9a-f]{6}$/i.test(String(color || "")) ? String(color) : "#e2b94a"; }

  var masterUsers = [];
  var masterAliases = Object.create(null);
  var masterDirectoryReady = false;
  var masterDirectoryBusy = false;
  var masterDirectoryUpdatedAt = 0;
  var masterDirectoryOwner = "", masterDirectoryGeneration = 0;
  var pendingPrivateMarkers = new Set();
  var privateMarkers = [];
  var wallChannel = "all";
  var commentStreams = new Map(), commentStreamScope = "";
  function stopWallComments() {
    var old = Array.from(commentStreams.values());
    commentStreams.clear();
    old.forEach(function (entry) { if (entry.stop) entry.stop(); });
  }
  function syncWallCommentScope() {
    var scope = JSON.stringify([wallCommentUid(), isMasterNow()]);
    if (scope === commentStreamScope) return false;
    commentStreamScope = scope;
    stopWallComments();
    return true;
  }
  function syncCommentPreview(button) {
    var preview = button.closest(".post").querySelector(".wall-comment-preview");
    var comments = wallCommentTarget(button);
    if (preview) preview.hidden = !Number(preview.dataset.count) || !!(comments && comments.dataset.open === "true");
    button.setAttribute("aria-expanded", String(!!comments && comments.dataset.open === "true"));
  }
  function paintCommentStream(entry) {
    var button = entry.button, preview = entry.preview;
    if (!button.isConnected) return;
    if (entry.rows) {
      button.textContent = entry.rows.length ? "Комментарий · " + entry.rows.length : "Комментарий";
      preview.dataset.count = entry.rows.length;
      preview.innerHTML = entry.rows.slice(-2).map(function (row) {
        return '<div><b>' + esc(row.displayName || "Игрок") + '</b> ' + esc(String(row.text || "").slice(0, 240)) + '</div>';
      }).join("");
    } else {
      button.textContent = "Комментарий";
      preview.dataset.count = "0";
      preview.textContent = "";
    }
    syncCommentPreview(button);
    var target = wallCommentTarget(button);
    if (!target || target.dataset.open !== "true" || target.dataset.commentOwner !== entry.uid) return;
    if (entry.rows) paintWallCommentRows(target, entry.id, entry.collection, entry.key, entry.uid, entry.rows);
    else if (entry.error) (target.querySelector("[data-wall-comment-results]") || target).textContent = entry.error;
  }
  function subscribeWallComment(entry, api) {
    var generation = (entry.generation || 0) + 1;
    entry.generation = generation;
    if (entry.stop) entry.stop();
    entry.stop = null; entry.rows = null; entry.error = "";
    function current() {
      return commentStreams.get(entry.key) === entry && entry.generation === generation && wallCommentUid() === entry.uid;
    }
    function failed(error) {
      if (!current()) return;
      entry.rows = null; entry.error = error?.message || "Не удалось загрузить ответы."; paintCommentStream(entry);
    }
    try {
      entry.stop = api.watchComments(entry.id, entry.collection, function (rows) {
        if (!current()) return;
        entry.rows = rows; entry.error = ""; paintCommentStream(entry);
      }, failed);
    } catch (error) { failed(error); }
  }
  function watchVisibleComments(box) {
    var api = authApi(), uid = wallCommentUid(), visible = new Set(), open = openWallCommentKeys();
    syncWallCommentScope();
    box.querySelectorAll("[data-cloud-comments]").forEach(function (button) {
      var collection = wallCommentCollection(button.dataset.collection), id = button.dataset.cloudComments;
      var key = wallCommentKey(uid, collection, id), entry = commentStreams.get(key);
      visible.add(key);
      var preview = document.createElement("div");
      preview.className = "wall-comment-preview"; preview.hidden = true;
      button.closest(".rx").after(preview);
      if (api && api.watchComments) {
        if (entry) {
          entry.button = button; entry.preview = preview;
        } else {
          entry = { uid: uid, id: id, collection: collection, key: key, button: button, preview: preview, rows: null, error: "" };
          commentStreams.set(key, entry);
          subscribeWallComment(entry, api);
        }
      }
      if (open.has(key)) openWallComment(button, id, collection);
      else if (entry) paintCommentStream(entry);
    });
    commentStreams.forEach(function (entry, key) {
      if (!visible.has(key)) { commentStreams.delete(key); if (entry.stop) entry.stop(); }
    });
  }
  window.addEventListener("hashchange", function () { if (location.hash !== "#wall") stopWallComments(); });
  window.playerWallEntryVisible = function (entry) { return entry.cloud ? entry.kind !== "order" : entry.kind === "event" || entry.s === "Событие"; };
  var privateMapLayer = L.layerGroup().addTo(map);
  var privateEditorLayer = null;
  var privateEditorCaptureBound = false;
  var PRIVATE_DESIGNS_KEY = "lastlight-private-marker-templates-v1";
  var privateForm = { title: "Личная метка", description: "", symbol: "post", design: "", color: "#e2b94a", caption: "", visibleTo: [], preset: "standard" };
  var privatePresets = [
    { id: "standard", name: "Стандарт", title: "Личная метка", description: "", symbol: encodeMarkerDesign([{ t: "d", x: 50, y: 48, s: 14 }, { t: "c", x: 50, y: 48, s: 4 }]), color: "#e2b94a", caption: "" },
    { id: "radio", name: "Радио", title: "Радиосвязь", description: "Радиопереговоры или сигнал связи.", symbol: encodeMarkerDesign([{ t: "c", x: 50, y: 50, s: 4 }, { t: "l", x: 50, y: 50, s: 14, r: 1 }, { t: "l", x: 50, y: 50, s: 14, r: 3 }]), color: "#4f9fe0", caption: "РАДИО" },
    { id: "shelter", name: "Укрытие", title: "Укрытие", description: "Безопасное место или временное убежище.", symbol: encodeMarkerDesign([{ t: "t", x: 50, y: 49, s: 15 }, { t: "l", x: 50, y: 59, s: 9 }]), color: "#4caf50", caption: "УКРЫТИЕ" },
    { id: "danger", name: "Опасность", title: "Опасность", description: "Место с угрозой или ограниченным доступом.", symbol: encodeMarkerDesign([{ t: "d", x: 50, y: 50, s: 16 }, { t: "x", x: 50, y: 50, s: 8 }]), color: "#e0261a", caption: "ОПАСНО" },
    { id: "resources", name: "Ресурсы", title: "Ресурсы", description: "Место с припасами или материалами.", symbol: encodeMarkerDesign([{ t: "s", x: 50, y: 50, s: 13 }, { t: "c", x: 50, y: 50, s: 5 }]), color: "#e2b94a", caption: "РЕСУРСЫ" },
    { id: "medical", name: "Медицина", title: "Медицина", description: "Медицинская помощь или запасы.", symbol: encodeMarkerDesign([{ t: "c", x: 50, y: 50, s: 14 }, { t: "x", x: 50, y: 50, s: 8 }]), color: "#4caf50", caption: "МЕД" }
  ];
  privatePresets.forEach(function (preset) { preset.design = serializeStudioDesign(decodeMarkerDesign(preset.symbol) || []); });
  privateForm.symbol = privatePresets[0].symbol;
  privateForm.design = privatePresets[0].design;
  var studioState = { id: "standard", name: "Стандарт", title: "Личная метка", description: "", symbol: privatePresets[0].symbol, color: privatePresets[0].color, caption: "", shapes: decodeMarkerDesign(privatePresets[0].symbol) || [], selected: -1 };
  var studioTool = "";
  var studioFill = false;
  var studioBrushSize = 4;
  var studioEraserSize = 8;
  var studioDrag = null;
  var studioUndo = [];
  var studioRedo = [];
  var studioHistoryBaseline = "";
  studioHistoryBaseline = studioSnapshot();
  var baseWall = rWall;
  var baseRenderCloudWall = renderCloudWall;
  var baseDrawMap = drawMap;
  var baseDrawLeg = drawLeg;
  var baseInsp = insp;
  var baseSetT = setT;
  var baseInitEd = initEd;

  var style = document.createElement("style");
  style.textContent = ".master-player-row{display:grid;grid-template-columns:minmax(180px,1fr) minmax(180px,280px) auto;gap:10px;align-items:center;padding:10px 0;border-bottom:1px solid var(--bd)}.audience-list{max-height:220px;overflow:auto;border:1px solid var(--bd);border-radius:9px;padding:6px 10px;margin:8px 0}.audience-list label{display:flex;gap:8px;align-items:center;padding:6px 2px;color:var(--tx);cursor:pointer}.audience-list input{width:auto}.broadcast-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.broadcast-channel{border:1px solid #756536;color:var(--gd);padding:2px 8px;border-radius:999px;font-size:11px;text-transform:uppercase;letter-spacing:.05em}.pin-caption{border:1px solid #0007}.private-marker-delete{margin-top:8px}.private-form-note{font-size:12px;line-height:1.5;color:var(--mu);margin:8px 0}.private-marker-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 0;border-bottom:1px solid var(--bd)}@media(max-width:700px){.master-player-row{grid-template-columns:1fr;gap:5px}}";
  document.head.appendChild(style);
  function updateRangeVisual(input) {
    var min = input.min === "" ? 0 : Number(input.min), max = input.max === "" ? 100 : Number(input.max), value = Number(input.value);
    if (!isFinite(min)) min = 0;
    if (!isFinite(max) || max <= min) max = min + 100;
    if (!isFinite(value)) value = min;
    var progress = Math.max(0, Math.min(100, (value - min) / (max - min) * 100));
    input.style.setProperty("--range-progress", progress.toFixed(2) + "%");
  }
  function updateRangeTree(node) {
    if (!node || node.nodeType !== 1) return;
    if (node.localName === "input" && node.type === "range") updateRangeVisual(node);
    if (node.firstElementChild) node.querySelectorAll('input[type="range"]').forEach(updateRangeVisual);
  }
  document.addEventListener("input", function (event) { if (event.target.matches && event.target.matches('input[type="range"]')) updateRangeVisual(event.target); }, true);
  document.addEventListener("change", function (event) { if (event.target.matches && event.target.matches('input[type="range"]')) updateRangeVisual(event.target); }, true);
  updateRangeTree(document.documentElement);
  if (window.MutationObserver && document.body) new MutationObserver(function (records) {
    records.forEach(function (record) { record.addedNodes.forEach(updateRangeTree); });
  }).observe(document.body, { childList: true, subtree: true });
  var privateDesignStyle = document.createElement("style");
  privateDesignStyle.textContent = ".private-form-note{font-size:12px;line-height:1.5;color:var(--mu);margin:8px 0}.private-template-preview{display:flex;align-items:center;gap:10px;padding:8px;margin:8px 0;border:1px dashed var(--bd);border-radius:9px;background:#12140f}.private-template-preview .pin-wrap{flex:0 0 30px}.private-template-copy{min-width:0}.private-template-copy b,.private-template-copy small{display:block}.private-template-copy small{color:var(--mu);font-size:11px;margin-top:3px}.marker-studio{height:100%;overflow:auto;padding:20px;max-width:1250px;margin:0 auto}.marker-studio>p{color:var(--mu);max-width:760px;line-height:1.55}.marker-studio-grid{display:grid;grid-template-columns:minmax(280px,350px) minmax(360px,1fr);gap:14px;align-items:start}.marker-studio-controls,.marker-studio-work{min-width:0}.marker-studio-preset-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin:8px 0 14px}.marker-studio-preset{display:flex;align-items:center;gap:7px;min-width:0;text-align:left;padding:6px;min-height:48px}.marker-studio-preset.on{border-color:var(--gd);color:var(--gd)}.marker-studio-preset__icon{flex:0 0 30px;width:30px;height:30px;overflow:hidden}.marker-studio-preset__icon .pin-wrap{transform:scale(.88);transform-origin:left top}.marker-studio .fi{margin:8px 0}.marker-studio .fi input,.marker-studio .fi textarea{width:100%}.marker-studio-tools{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}.marker-studio-tools button.on{border-color:var(--gd);color:var(--gd);background:#242216}.marker-studio-canvas-wrap{width:min(100%,460px);aspect-ratio:1;margin:10px auto 14px;padding:12px;border:1px solid var(--bd);border-radius:14px;background:radial-gradient(circle at 50% 42%,#25261d,#11130f 70%);touch-action:none}.marker-studio-canvas{display:block;width:100%;height:100%;overflow:visible;touch-action:none}.marker-studio-canvas [data-studio-shape]{cursor:move}.marker-studio-selection{display:flex;align-items:center;gap:7px;flex-wrap:wrap}.marker-studio-selection input[type=range]{width:110px}.marker-studio-selection>label{display:flex;align-items:center;gap:6px}.marker-studio-selection input[type=checkbox]{width:auto}.marker-studio-selection button:disabled{opacity:.45}.marker-studio-preview{display:flex;align-items:center;gap:12px;padding:10px;border-radius:10px;background:#12140f;border:1px dashed var(--bd)}.marker-studio-preview .pin-wrap{transform:scale(1.25);transform-origin:left center;flex:0 0 40px}.marker-studio-preview b,.marker-studio-preview small{display:block}.marker-studio-preview small{color:var(--mu);margin-top:3px}.marker-studio-saved{display:grid;gap:5px;margin:8px 0}.marker-studio-saved-row{display:flex;align-items:center;gap:6px}.marker-studio-saved-row>[data-studio-load]{flex:1;text-align:left}.marker-studio-note{font-size:11px;line-height:1.45;color:var(--mu);margin:8px 0}@media(max-width:780px){.marker-studio{padding:12px}.marker-studio-grid{grid-template-columns:1fr}.marker-studio-canvas-wrap{width:min(100%,360px)}}";
  document.head.appendChild(privateDesignStyle);

  function authApi() { return window.LLAuth || null; }
  function isMasterNow() { return typeof isMaster === "function" && isMaster(); }
  function isActivePlayerNow() { return typeof isActivePlayer === "function" && isActivePlayer(); }
  function prettyPlayer(u) {
    var name = masterAliases[u.id] || u.displayName || "Игрок";
    var email = u.email ? " · " + u.email : "";
    return esc(name) + (email ? '<small style="display:block;color:var(--mu)">' + esc(email) + "</small>" : "");
  }

  function playerRowsHtml(picker, selected) {
    var players = masterUsers.filter(function (u) { return u.role === "player"; });
    if (!masterDirectoryReady && !masterDirectoryBusy) return '<div style="color:var(--mu)">Загружаю аккаунты…</div>';
    if (!players.length) return '<div style="color:var(--mu)">Аккаунтов игроков пока нет.</div>';
    if (picker === "private" && privateForm.visibleTo.length) selected = privateForm.visibleTo;
    selected = selected || [];
    return players.map(function (u) {
      return '<label><input type="checkbox" data-player-recipient="' + picker + '" value="' + esc(u.id) + '" ' + (selected.indexOf(u.id) >= 0 ? "checked" : "") + '><span>' + prettyPlayer(u) + (u.status === "active" ? '<small style="display:block;color:var(--mu)">Одобрен</small>' : '<small style="display:block;color:var(--mu)">Ожидает одобрения</small>') + "</span></label>";
    }).join("");
  }

  function populatePlayerPickers() {
    document.querySelectorAll("[data-player-picker]").forEach(function (box) {
      var picker = box.getAttribute("data-player-picker");
      var card = picker === "broadcast" ? box.closest("[data-broadcast-composer]") : null;
      box.innerHTML = playerRowsHtml(picker, card ? broadcastRecipients(card) : []);
    });
  }

  function renderMasterPlayers() {
    var box = document.getElementById("master-players");
    if (!box || !isMasterNow()) return;
    var players = masterUsers.filter(function (u) { return u.role === "player"; });
    box.innerHTML = players.length ? players.map(function (u) {
      return '<div class="master-player-row"><span><b>' + esc(u.displayName || "Игрок") + '</b><small style="display:block;color:var(--mu)">' + esc(u.email || u.id) + " · " + esc(u.status || "visitor") + '</small></span><input data-master-alias="' + esc(u.id) + '" maxlength="80" value="' + esc(masterAliases[u.id] || "") + '" placeholder="Например: игрок Серых Белок"><button class="pr" data-master-alias-save="' + esc(u.id) + '">Сохранить имя</button></div>';
    }).join("") : "Игроки пока не вошли через Google.";
  }

  function privateMarkerOwnerUid() {
    return isMasterNow() && window.LLAuthState && window.LLAuthState.user && window.LLAuthState.user.uid || "";
  }
  function syncPrivateMarkerAccount() {
    var owner = privateMarkerOwnerUid();
    if (owner === masterDirectoryOwner) return owner;
    masterDirectoryOwner = owner;
    masterDirectoryGeneration++;
    masterDirectoryReady = masterDirectoryBusy = false;
    masterDirectoryUpdatedAt = 0;
    masterUsers = [];
    masterAliases = Object.create(null);
    privateForm.visibleTo = [];
    if (typeof TOOL !== "undefined" && TOOL === "priv") drawPrivateEditorForm();
    return owner;
  }

  function loadMasterDirectory(force) {
    var api = authApi(), owner = syncPrivateMarkerAccount();
    if (!owner || !api || !api.listUsers || !api.listMasterNotes) return Promise.resolve();
    if (masterDirectoryBusy) return Promise.resolve();
    if (!force && masterDirectoryReady && Date.now() - masterDirectoryUpdatedAt < 30000) {
      populatePlayerPickers(); renderMasterPlayers();
      return Promise.resolve();
    }
    masterDirectoryBusy = true;
    var generation = masterDirectoryGeneration;
    function isCurrentDirectory() { return owner === privateMarkerOwnerUid() && generation === masterDirectoryGeneration; }
    return Promise.all([api.listUsers(), api.listMasterNotes()]).then(function (result) {
      if (!isCurrentDirectory()) return;
      masterUsers = result[0].filter(function (u) { return u.role === "player"; });
      var available = new Set(masterUsers.map(function (user) { return user.id; }));
      privateForm.visibleTo = privateForm.visibleTo.filter(function (uid) { return available.has(uid); });
      masterAliases = Object.create(null);
      result[1].forEach(function (note) { if (note.uid && note.alias) masterAliases[note.uid] = note.alias; });
      masterDirectoryReady = true;
      masterDirectoryUpdatedAt = Date.now();
      populatePlayerPickers(); renderMasterPlayers();
      if (typeof EM !== "undefined" && EM && TOOL === "priv") drawPrivateEditorForm();
    }).catch(function (error) {
      if (!isCurrentDirectory()) return;
      var playersBox = document.getElementById("master-players");
      if (playersBox) playersBox.textContent = error.message || "Не удалось загрузить список аккаунтов.";
      document.querySelectorAll("[data-player-picker]").forEach(function (box) { box.textContent = error.message || "Не удалось загрузить игроков."; });
    }).finally(function () { if (isCurrentDirectory()) masterDirectoryBusy = false; });
  }

  function wallChannelOptions(entries) {
    var values = ["Радиопереговоры", "События", "Слухи", "Объявления"];
    entries.forEach(function (entry) {
      if (entry.kind === "broadcast" && entry.channel && !values.includes(entry.channel)) values.push(entry.channel);
    });
    if (wallChannel !== "all" && !values.includes(wallChannel)) wallChannel = "all";
    return values;
  }
  function renderChannelFilter() {
    var statusFilter = document.getElementById("wf");
    if (!statusFilter) return;
    var current = document.getElementById("wall-channel-filter");
    if (!current) {
      var anchor = statusFilter.nextElementSibling && statusFilter.nextElementSibling.matches(".channel-picker") ? statusFilter.nextElementSibling : statusFilter;
      anchor.insertAdjacentHTML("afterend", '<label class="fi" style="margin-top:8px">Канал стены<select id="wall-channel-filter"></select></label>');
      current = document.getElementById("wall-channel-filter");
    }
    var entries = authApi() && authApi().wallEntries ? authApi().wallEntries() : [];
    var values = wallChannelOptions(entries);
    current.innerHTML = '<option value="all">Все каналы</option>' + values.map(function (channel) { return '<option value="' + esc(channel) + '">' + esc(channel) + '</option>'; }).join("");
    current.value = wallChannel;
    current.onchange = function () { wallChannel = current.value; renderWall(); };
    decorateChannelFilter(current);
  }
  function decorateChannelFilter(select) {
    select.hidden = true;
    var picker = select.nextElementSibling && select.nextElementSibling.matches(".channel-picker") ? select.nextElementSibling : null;
    if (!picker) {
      picker = document.createElement("details"); picker.className = "channel-picker";
      picker.innerHTML = '<summary aria-label="Выбрать канал стены"></summary><div></div>';
      select.after(picker);
    }
    picker.querySelector("summary").textContent = select.selectedOptions[0] ? select.selectedOptions[0].textContent : "Все каналы";
    var menu = picker.querySelector("div");
    menu.replaceChildren();
    Array.from(select.options).forEach(function (option) {
      var button = document.createElement("button");
      button.type = "button"; button.textContent = option.textContent;
      button.className = option.selected ? "on" : "";
      button.onclick = function () {
        select.value = option.value; picker.open = false;
        picker.querySelector("summary").textContent = option.textContent;
        Array.from(menu.children).forEach(function (item) { item.classList.toggle("on", item === button); });
        select.dispatchEvent(new Event("change", { bubbles: true }));
      };
      menu.appendChild(button);
    });
  }
  document.addEventListener("pointerdown", function (event) {
    document.querySelectorAll(".channel-picker[open]").forEach(function (picker) { if (!picker.contains(event.target)) picker.open = false; });
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") document.querySelectorAll(".channel-picker[open]").forEach(function (picker) { picker.open = false; });
  });

  function privateIcon(marker) {
    var color = validPrivateColor(marker.color), packed = privateMarkerContent(marker);
    var custom = markerDesignShapesSvg(packed.shapes, color, 17) || markerDesignSvg(marker.symbol, 17);
    if (custom) {
      var caption = String(marker.caption || "").trim().slice(0, 48);
      return L.divIcon({ className: "", html: '<div class="pin-wrap"><div class="pin" style="--pin-color:' + color + '">' + custom + '</div>' + (caption ? '<span class="pin-caption">' + esc(caption) + '</span>' : "") + '</div>', iconSize: [30, 30], iconAnchor: [15, 15], popupAnchor: [0, -14] });
    }
    var p = { t: TYPES[marker.symbol] ? marker.symbol : "post", c: color, caption: marker.caption || "" };
    return markerIconForPoint(p, 17);
  }

  function privatePopup(marker, canManage) {
    var packed = privateMarkerContent(marker);
    var custom = markerDesignShapesSvg(packed.shapes, validPrivateColor(marker.color), 18) || markerDesignSvg(marker.symbol, 18);
    var glyph = custom || ico(TYPES[marker.symbol] ? marker.symbol : "post", 15);
    var html = '<div class="pp"><div class="ph2"><span class="li" style="color:' + validPrivateColor(marker.color) + '">' + glyph + '</span><div><b>' + esc(marker.title || "Личная метка") + '</b><small>Видно выбранным игрокам</small></div></div>' + (packed.description ? '<p>' + esc(packed.description) + "</p>" : "");
    if (canManage) html += '<small style="color:var(--mu)">Получателей: ' + (marker.visibleTo || []).length + '</small><br><button class="private-marker-delete" data-private-delete="' + esc(marker.id) + '">Удалить метку</button>';
    return html + "</div>";
  }

  function drawPrivateMapMarkers() {
    privateMapLayer.clearLayers();
    var preview = window.LLMapPreview?.uid(), ownMarkers = preview ? window.LLMapPreview.markers() : privateMarkers;
    ownMarkers.forEach(function (marker) {
      if (!Number.isFinite(Number(marker.x)) || !Number.isFinite(Number(marker.y))) return;
      var mainMarker = L.marker([H - Number(marker.y), Number(marker.x)], { icon: privateIcon(marker) }).addTo(privateMapLayer);
      mainMarker.bindPopup(privatePopup(marker, !preview && isMasterNow()));
      mainMarker.on("click", function (e) { L.DomEvent.stopPropagation(e); });
    });
  }

  function drawPrivateMarkers() {
    drawPrivateMapMarkers();
    if (typeof EM === "undefined" || !EM || !privateEditorLayer) return;
    privateEditorLayer.clearLayers();
    privateMarkers.forEach(function (marker) {
      if (!Number.isFinite(Number(marker.x)) || !Number.isFinite(Number(marker.y))) return;
      var editorMarker = L.marker(toLL([Number(marker.x), Number(marker.y)]), { icon: privateIcon(marker) }).addTo(privateEditorLayer);
      editorMarker.bindPopup(privatePopup(marker, isMasterNow()));
      editorMarker.on("click", function (e) { L.DomEvent.stopPropagation(e); });
    });
  }

  var masterPrivateLayerVisible = null;
  window.addEventListener("ll:map-preview-perspective", function () {
    var preview = window.LLMapPreview?.uid();
    if (preview && masterPrivateLayerVisible === null) {
      masterPrivateLayerVisible = map.hasLayer(privateMapLayer);
      if (!masterPrivateLayerVisible) privateMapLayer.addTo(map);
    } else if (!preview && masterPrivateLayerVisible !== null) {
      if (masterPrivateLayerVisible && !map.hasLayer(privateMapLayer)) privateMapLayer.addTo(map);
      else if (!masterPrivateLayerVisible && map.hasLayer(privateMapLayer)) map.removeLayer(privateMapLayer);
      masterPrivateLayerVisible = null;
    }
  });
  window.addEventListener("ll:map-preview-change", drawPrivateMapMarkers);

  function renderPrivateLegend() {
    if (!document.getElementById("leg")) return;
    var leg = document.getElementById("leg");
    var old = leg.querySelector("[data-private-legend]");
    if (old) old.remove();
    if (!isMasterNow() && !(window.LLAuthState && window.LLAuthState.user)) return;
    leg.insertAdjacentHTML("beforeend", '<div data-private-legend><div class="eb" style="margin:12px 0 6px">Личные метки</div><label class="lg"><input type="checkbox" data-private-layer ' + (map.hasLayer(privateMapLayer) ? "checked" : "") + ' style="width:auto"><span class="li">' + ico("eye", 15) + '</span>Метки для меня</label></div>');
  }

  function privateTemplates() { return privatePresets.concat(loadCustomMarkerTemplates()); }

  var studioTemplateBase = null, studioTemplateBusy = false, studioTemplateNotice = "";
  var studioRenderedTemplates = new Map();
  function templateStudioVersion(item) { return item ? JSON.stringify(item) : null; }
  function studioTemplateToken() {
    return window.crypto && typeof window.crypto.randomUUID === "function"
      ? window.crypto.randomUUID() : Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
  }
  function withStudioTemplateLock(operation) {
    if (navigator.locks && typeof navigator.locks.request === "function") {
      return navigator.locks.request(PRIVATE_DESIGNS_KEY, operation);
    }
    // Fall back to an immediate read/compare/write for older browsers.
    return Promise.resolve().then(operation);
  }
  function notifyStudioTemplate(message) {
    studioTemplateNotice = message;
    var status = document.querySelector("[data-studio-template-status]");
    if (status) status.textContent = message;
  }
  function loadCustomMarkerTemplates(strict) {
    try {
      var saved = JSON.parse(localStorage.getItem(PRIVATE_DESIGNS_KEY) || "[]");
      if (!Array.isArray(saved)) throw new Error("Неверный формат хранилища шаблонов.");
      return saved.slice(0, 30).filter(function (item) {
        return item && /^custom-[a-z0-9-]{1,40}$/i.test(String(item.id || "")) && (parseStudioDesign(item.design) || decodeMarkerDesign(item.symbol)) && /^#[0-9a-f]{6}$/i.test(String(item.color || ""));
      }).map(function (item) {
        var shapes = parseStudioDesign(item.design) || decodeMarkerDesign(item.symbol) || [];
        return { id: String(item.id), name: String(item.name || "Свой шаблон").slice(0, 48), title: String(item.title || "Личная метка").slice(0, 100), description: String(item.description || "").slice(0, 1000), symbol: String(item.symbol || "post"), design: serializeStudioDesign(shapes), color: validPrivateColor(item.color), caption: String(item.caption || "").slice(0, 48), revision: typeof item.revision === "string" ? item.revision : "" };
      });
    } catch (error) { if (strict) throw error; return []; }
  }

  function applyPrivateTemplate(template) {
    if (!template) return;
    privateForm.preset = template.id;
    privateForm.title = template.title || template.name || "Личная метка";
    privateForm.description = template.description || "";
    privateForm.symbol = template.symbol || "post";
    privateForm.design = template.design || serializeStudioDesign(decodeMarkerDesign(template.symbol) || []);
    privateForm.color = validPrivateColor(template.color);
    privateForm.caption = template.caption || "";
  }

  function privateTemplatePreview(template) {
    var icon = privateIcon(template).options.html;
    return '<div class="private-template-preview"><span>' + icon + '</span><span class="private-template-copy"><b>' + esc(template.name) + '</b><small>' + esc(template.description || (template.caption ? "Подпись на карте: " + template.caption : "Без короткой подписи")) + '</small></span></div>';
  }

  function studioMarkup() {
    var saved = loadCustomMarkerTemplates();
    studioRenderedTemplates = new Map(saved.map(function (item) { return [item.id, templateStudioVersion(item)]; }));
    var templates = privatePresets.concat(saved);
    var presetCards = templates.map(function (item) {
      return '<button type="button" class="marker-studio-preset ' + (studioState.id === item.id ? "on" : "") + '" data-studio-preset="' + esc(item.id) + '"><span class="marker-studio-preset__icon">' + privateIcon(item).options.html + '</span><span>' + esc(item.name) + '</span></button>';
    }).join("");
    var savedHtml = saved.length ? saved.map(function (item) { return '<div class="marker-studio-saved-row"><button type="button" data-studio-load="' + esc(item.id) + '">' + esc(item.name) + '</button><button type="button" data-studio-remove="' + esc(item.id) + '" aria-label="Удалить шаблон">×</button></div>'; }).join("") : '<div class="marker-studio-note">Сохранённые шаблоны появятся здесь.</div>';
    var selected = studioState.selected >= 0 ? studioState.shapes[studioState.selected] : null;
    var design = serializeStudioDesign(studioState.shapes);
    var legacy = encodeMarkerDesign(studioState.shapes);
    return '<div class="marker-studio"><div class="eb">МАСТЕРСКАЯ · Divide et Impera Последний рассвет</div><h1>Редактор значков</h1><p>Соберите значок из фигур или рисуйте мышью и пальцем. Кисть рисует, ластик стирает части рисунка, а выбранные фигуры можно поворачивать. Шаблоны сохраняются в этом браузере.</p><div class="marker-studio-grid"><div class="card marker-studio-controls"><h3>Готовые шаблоны</h3><div class="marker-studio-preset-grid">' + presetCards + '</div><label class="fi">Название шаблона<input data-studio-field="name" maxlength="48" value="' + esc(studioState.name) + '"></label><label class="fi">Заголовок метки<input data-studio-field="title" maxlength="100" value="' + esc(studioState.title) + '"></label><label class="fi">Цвет<input type="color" data-studio-field="color" value="' + esc(validPrivateColor(studioState.color)) + '"></label><label class="fi">Короткая надпись на карте<input data-studio-field="caption" maxlength="48" value="' + esc(studioState.caption) + '" placeholder="Например: РАДИО"></label><label class="fi">Описание<textarea data-studio-field="description" rows="3" maxlength="1000">' + esc(studioState.description) + '</textarea></label><div style="display:flex;gap:7px;flex-wrap:wrap"><button class="pr" type="button" data-studio-save>Сохранить шаблон</button><button type="button" data-studio-use>Сохранить и выбрать</button>' + (studioTemplateBase ? '<button type="button" data-studio-save-copy>Сохранить как копию</button>' : '') + '</div><p class="marker-studio-note" data-studio-template-status role="status">' + esc(studioTemplateNotice) + '</p><div class="marker-studio-note">После выбора шаблона редактор карты откроется на личной метке, где можно указать получателей. Сам значок синхронизируется вместе с меткой.</div><h3 style="margin-top:18px">Мои шаблоны</h3><div class="marker-studio-saved">' + savedHtml + '</div></div><div class="card marker-studio-work"><h3>Рабочая область</h3><div class="marker-studio-tools"><button type="button" data-studio-tool="c" class="' + (studioTool === "c" ? "on" : "") + '">Круг</button><button type="button" data-studio-tool="s" class="' + (studioTool === "s" ? "on" : "") + '">Квадрат</button><button type="button" data-studio-tool="l" class="' + (studioTool === "l" ? "on" : "") + '">Палочка</button><button type="button" data-studio-tool="t" class="' + (studioTool === "t" ? "on" : "") + '">Треугольник</button><button type="button" data-studio-tool="d" class="' + (studioTool === "d" ? "on" : "") + '">Ромб</button><button type="button" data-studio-tool="x" class="' + (studioTool === "x" ? "on" : "") + '">Крест</button><button type="button" data-studio-tool="L" class="' + (studioTool === "L" ? "on" : "") + '">Прямая линия</button><button type="button" data-studio-tool="p" class="' + (studioTool === "p" ? "on" : "") + '">Кисть</button><button type="button" data-studio-tool="e" class="' + (studioTool === "e" ? "on" : "") + '">Ластик</button></div><div class="marker-studio-canvas-wrap"><svg id="marker-design-canvas" class="marker-studio-canvas" viewBox="0 0 100 100" role="img" aria-label="Поле сборки значка"></svg></div><div class="marker-studio-selection"><button type="button" data-studio-history="undo" ' + (!studioUndo.length ? "disabled" : "") + ' title="Отменить последнее изменение">↶ Назад</button><button type="button" data-studio-history="redo" ' + (!studioRedo.length ? "disabled" : "") + ' title="Повторить отменённое изменение">↷ Вперёд</button><span data-studio-selection style="flex:1">Выберите фигуру или инструмент.</span><button type="button" data-studio-rotate="-1" title="Повернуть против часовой стрелки">↶ Повернуть влево</button><button type="button" data-studio-rotate="1" title="Повернуть по часовой стрелке">↷ Повернуть вправо</button></div><div class="marker-studio-selection"><label>Кисть <input type="range" id="studio-brush-size" min="1" max="18" value="' + studioBrushSize + '" aria-label="Толщина кисти"></label><span data-studio-brush-value>' + studioBrushSize + '</span><label>Ластик <input type="range" id="studio-eraser-size" min="1" max="18" value="' + studioEraserSize + '" aria-label="Размер ластика"></label><span data-studio-eraser-value>' + studioEraserSize + '</span><label><input type="checkbox" data-studio-fill ' + (studioFill ? "checked" : "") + ' style="width:auto"> Заливка новых фигур</label></div><div class="marker-studio-selection"><label><span data-studio-shape-size-label>Размер фигуры</span> <input type="range" id="studio-shape-size" min="' + studioMinShapeSize(selected) + '" max="18" value="' + (selected ? selected.s : 10) + '" ' + (!selected ? "disabled" : "") + '></label><button type="button" data-studio-fill-selected ' + (!selected || selected.t === "p" || selected.t === "L" ? "disabled" : "") + '>' + (selected && selected.fill ? "Убрать заливку" : "Залить фигуру") + '</button><button type="button" data-studio-delete ' + (!selected ? "disabled" : "") + '>Удалить фигуру</button></div><div class="marker-studio-preview" style="margin-top:14px">' + privateIcon({ design: design, symbol: legacy, color: studioState.color, caption: studioState.caption }).options.html + '<span><b data-studio-preview-title>' + esc(studioState.title || "Личная метка") + '</b><small data-studio-preview-caption>' + esc(studioState.caption || "Без подписи на карте") + '</small></span></div></div></div></div>';
  }

  function renderStudioCanvas() {
    var svg = document.getElementById("marker-design-canvas");
    if (!svg) return;
    var mobilePan = window.matchMedia && window.matchMedia('(max-width:700px)').matches && !studioTool && studioState.selected < 0;
    var touchMode = mobilePan ? 'pan-y' : 'none', canvasWrap = svg.closest('.marker-studio-canvas-wrap');
    svg.style.touchAction = touchMode; if (canvasWrap) canvasWrap.style.touchAction = touchMode;
    var color = validPrivateColor(studioState.color);
    var html = '<circle cx="50" cy="50" r="46" fill="#14150f" stroke="' + color + '" stroke-width="3"></circle>';
    html += studioShapesMarkup(studioState.shapes, color, studioState.selected);
    svg.innerHTML = html;
    var selection = document.querySelector("[data-studio-selection]"), slider = document.getElementById("studio-shape-size");
    var selected = studioState.selected >= 0 ? studioState.shapes[studioState.selected] : null;
    if (selection) selection.textContent = selected ? "Фигура " + (studioState.selected + 1) + " выбрана · перетащите её" : studioTool === "e" ? "Проведите ластиком по рисунку, чтобы стереть его части" : studioTool === "p" ? "Рисуйте по полю, удерживая кнопку мыши или касаясь экрана" : studioTool === "L" ? "Потяните по полю, чтобы провести прямую линию" : studioTool ? "Щёлкните или потяните по полю, чтобы добавить фигуру" : "Выберите фигуру или инструмент.";
    if (slider) {
      slider.disabled = !selected; slider.min = String(studioMinShapeSize(selected));
      if (selected) slider.value = selected.s;
    }
    var sizeLabel = document.querySelector("[data-studio-shape-size-label]");
    if (sizeLabel) sizeLabel.textContent = studioMinShapeSize(selected) === 1 ? "Толщина линии" : "Размер фигуры";
    var brush = document.getElementById("studio-brush-size"); if (brush) brush.value = studioBrushSize;
    var eraser = document.getElementById("studio-eraser-size"); if (eraser) eraser.value = studioEraserSize;
    var eraserValue = document.querySelector("[data-studio-eraser-value]"); if (eraserValue) eraserValue.textContent = studioEraserSize;
    var fill = document.querySelector("[data-studio-fill]"); if (fill) fill.checked = studioFill;
    var del = document.querySelector("[data-studio-delete]"); if (del) del.disabled = !selected;
    var fillSelected = document.querySelector("[data-studio-fill-selected]");
    if (fillSelected) { fillSelected.disabled = !selected || selected.t === "p" || selected.t === "L" || selected.t === "e"; fillSelected.textContent = selected && selected.fill ? "Убрать заливку" : "Залить фигуру"; }
    document.querySelectorAll("[data-studio-rotate]").forEach(function (button) { button.disabled = !selected || selected.t === "e"; });
    var undo = document.querySelector('[data-studio-history="undo"]'), redo = document.querySelector('[data-studio-history="redo"]');
    if (undo) undo.disabled = !studioUndo.length;
    if (redo) redo.disabled = !studioRedo.length;
    var preview = document.querySelector(".marker-studio-preview");
    if (preview) preview.innerHTML = privateIcon({ design: serializeStudioDesign(studioState.shapes), symbol: encodeMarkerDesign(studioState.shapes), color: color, caption: studioState.caption }).options.html + '<span><b data-studio-preview-title>' + esc(studioState.title || "Личная метка") + '</b><small data-studio-preview-caption>' + esc(studioState.caption || "Без подписи на карте") + '</small></span>';
  }

  function renderMarkerStudio() {
    var root = document.getElementById("marker-studio-app");
    if (!root || !isMasterNow()) return;
    var mainScroller = document.querySelector('main'), savedScrollTop = mainScroller ? mainScroller.scrollTop : 0;
    root.innerHTML = studioMarkup();
    updateRangeTree(root);
    renderStudioCanvas();
    if (mainScroller) mainScroller.scrollTop = savedScrollTop;
  }

  function loadStudioTemplate(template) {
    var shapes = parseStudioDesign(template.design) || decodeMarkerDesign(template.symbol);
    if (!shapes) return;
    studioState = { id: template.id, name: template.name || "Свой шаблон", title: template.title || template.name || "Личная метка", description: template.description || "", symbol: template.symbol || "post", color: validPrivateColor(template.color), caption: template.caption || "", shapes: shapes, selected: -1 };
    studioTemplateBase = /^custom-/.test(template.id) ? templateStudioVersion(template) : null;
    studioTemplateNotice = "";
    studioTool = "";
    studioUndo = []; studioRedo = []; studioHistoryBaseline = studioSnapshot();
    renderMarkerStudio();
  }

  async function saveStudioTemplate(asCopy) {
    if (!studioState.shapes.length) { toast("Сначала добавьте на эмблему хотя бы одну фигуру.", "error"); return null; }
    var name = String(studioState.name || "").trim().slice(0, 48);
    if (!name) { toast("Введите название шаблона.", "error"); return null; }
    var design = serializeStudioDesign(studioState.shapes);
    if (!design) { toast("Не удалось сохранить рисунок. Удалите несколько фигур или точек и попробуйте снова.", "error"); return null; }
    var symbol = encodeMarkerDesign(studioState.shapes);
    if (symbol.length > 32 || !decodeMarkerDesign(symbol)) symbol = "post";
    var active = studioState, openingBase = studioTemplateBase, submitted = studioSnapshot();
    var replace = !asCopy && /^custom-/.test(active.id), id = replace ? active.id : "custom-" + studioTemplateToken();
    var item = { id: id, name: name, title: String(active.title || name).trim().slice(0, 100) || name, description: String(active.description || "").trim().slice(0, 1000), symbol: symbol, design: design, color: validPrivateColor(active.color), caption: String(active.caption || "").trim().slice(0, 48), revision: studioTemplateToken() };
    try {
      await withStudioTemplateLock(function () {
        var saved = loadCustomMarkerTemplates(true);
        var current = saved.find(function (template) { return template.id === id; });
        if (replace && (!current || templateStudioVersion(current) !== openingBase)) {
          throw new Error(current
            ? "Шаблон изменён в другой вкладке. Текущий черновик не изменён. Сохраните его как копию или откройте свежую версию."
            : "Шаблон удалён в другой вкладке. Текущий черновик не изменён. Можно сохранить его как копию.");
        }
        if (!replace && current) throw new Error("Не удалось создать отдельный шаблон. Попробуйте ещё раз.");
        if (!replace && saved.length >= 30) throw new Error("Уже сохранено 30 шаблонов. Удалите ненужный шаблон, чтобы сохранить новый.");
        saved = saved.filter(function (old) { return old.id !== id; }); saved.unshift(item);
        localStorage.setItem(PRIVATE_DESIGNS_KEY, JSON.stringify(saved));
      });
    } catch (error) {
      notifyStudioTemplate(error.message || "Не удалось сохранить шаблон. Черновик не изменён.");
      toast(studioTemplateNotice, "error", 8000); return null;
    }
    if (studioState === active) {
      studioState.id = id;
      studioTemplateBase = templateStudioVersion(item);
      if (submitted === studioSnapshot()) studioHistoryBaseline = submitted;
    }
    notifyStudioTemplate("");
    return item;
  }
  function removeStudioTemplate(id, expected) {
    return withStudioTemplateLock(function () {
      var saved = loadCustomMarkerTemplates(true);
      var current = saved.find(function (item) { return item.id === id; });
      if (!current || !expected || templateStudioVersion(current) !== expected) {
        throw new Error("Шаблон изменён или удалён в другой вкладке. Проверьте обновлённый список перед удалением.");
      }
      localStorage.setItem(PRIVATE_DESIGNS_KEY, JSON.stringify(saved.filter(function (item) { return item.id !== id; })));
    });
  }
  function studioPoint(event, svg) {
    var point = svg.createSVGPoint(); point.x = event.clientX; point.y = event.clientY;
    var local = point.matrixTransform(svg.getScreenCTM().inverse());
    return { x: Math.max(5, Math.min(95, local.x)), y: Math.max(5, Math.min(95, local.y)) };
  }

  function drawPrivateEditorForm() {
    var panel = document.getElementById("einsp");
    if (!panel || TOOL !== "priv") return;
    var oldForm = panel.querySelector("[data-private-editor-section]");
    if (oldForm) oldForm.remove();
    var owner = privateMarkerOwnerUid();
    if (!owner) return;
    var templates = privateTemplates();
    if (!templates.some(function (item) { return item.id === privateForm.preset; })) applyPrivateTemplate(privatePresets[0]);
    var selected = templates.filter(function (item) { return item.id === privateForm.preset; })[0] || privatePresets[0];
    var options = templates.map(function (item) { return '<option value="' + esc(item.id) + '" ' + (item.id === privateForm.preset ? "selected" : "") + '>' + esc(item.name) + '</option>'; }).join("");
    var marks = privateMarkers.length ? privateMarkers.map(function (m) {
      return '<div class="private-marker-row"><span>' + esc(m.title || "Личная метка") + '<small style="display:block;color:var(--mu)">' + (m.visibleTo || []).length + ' получ.</small></span><button data-private-delete="' + esc(m.id) + '">Удалить</button></div>';
    }).join("") : '<div style="color:var(--mu)">Пока нет личных меток.</div>';
    panel.insertAdjacentHTML("beforeend", '<div data-private-editor-section data-private-editor-owner="' + esc(owner) + '"><h3>Личная метка игрокам</h3><div class="private-form-note">Выберите оформление и игроков, которым оно будет видно. Затем щёлкните по карте, чтобы поставить метку.</div><label class="fi">Шаблон оформления<select data-private-template>' + options + '</select></label>' + privateTemplatePreview(selected) + '<a href="#marker-studio" style="font-size:12px;color:var(--gd)">Создать или изменить шаблон → Редактор значков</a><div style="margin-top:14px"><b>Кому показывать</b><div class="audience-list" data-player-picker="private">' + playerRowsHtml("private", privateForm.visibleTo) + '</div></div><h3>Ваши личные метки</h3><div>' + marks + '</div></div>');
  }

  window.renderMarkerStudio = renderMarkerStudio;

  var pendingBroadcasts = new Map();
  function broadcastOwnerUid() {
    return window.LLAuthState && window.LLAuthState.user && window.LLAuthState.user.uid || "";
  }
  function syncBroadcastPublishButton() {
    var button = document.querySelector("[data-broadcast-composer] [data-broadcast-publish]");
    if (!button) return;
    var busy = pendingBroadcasts.has(broadcastOwnerUid());
    button.disabled = busy;
    button.textContent = busy ? "Публикую…" : "Опубликовать запись";
    button.setAttribute("aria-busy", String(busy));
  }
  var broadcastChannels = ["Радиопереговоры", "События", "Слухи", "Объявления", "custom"];
  function uniqueRecipients(ids) {
    return Array.from(new Set(ids)).sort();
  }
  function broadcastRecipients(card) {
    try { return JSON.parse(card.dataset.broadcastRecipients || "[]"); }
    catch (ignore) { return []; }
  }
  function checkedBroadcastRecipients(card) {
    return uniqueRecipients(Array.from(card.querySelectorAll('[data-player-recipient="broadcast"]:checked'), function (input) { return input.value; }));
  }
  function readBroadcastForm(card) {
    return {
      text: card.querySelector("#broadcast-text").value,
      channel: card.querySelector("#broadcast-channel").value,
      customChannel: card.querySelector("#broadcast-custom-channel").value,
      sender: card.querySelector("#broadcast-sender").value,
      audience: card.querySelector("#broadcast-audience").value,
      recipients: broadcastRecipients(card)
    };
  }
  function decodeBroadcastDraft(raw) {
    var data = raw ? JSON.parse(raw) : null;
    if (!data || typeof data.text !== "string" || !Number.isFinite(data.savedAt) ||
        Date.now() - data.savedAt >= 12 * 60 * 60 * 1000) return null;
    var complete = data.version === 2 && broadcastChannels.includes(data.channel) &&
      typeof data.customChannel === "string" && typeof data.sender === "string" &&
      ["", "all", "selected"].includes(data.audience) && Array.isArray(data.recipients) &&
      data.recipients.every(function (id) { return typeof id === "string" && !!id.trim() && id.length <= 128; });
    if (!complete) return { legacy: true, text: data.text };
    return {
      text: data.text, channel: data.channel, customChannel: data.customChannel, sender: data.sender,
      audience: data.audience, recipients: uniqueRecipients(data.recipients)
    };
  }
  function sameBroadcastDraft(first, second) {
    return first && second && first.text === second.text && first.channel === second.channel &&
      first.customChannel === second.customChannel && first.sender === second.sender &&
      first.audience === second.audience && JSON.stringify(first.recipients) === JSON.stringify(second.recipients);
  }
  function setBroadcastDraftStatus(message) {
    var status = document.getElementById("broadcast-draft-status");
    if (status) status.textContent = message;
  }
  function syncBroadcastComposerFields(card) {
    card.querySelector("#broadcast-target-wrap").style.display = card.querySelector("#broadcast-audience").value === "selected" ? "block" : "none";
    card.querySelector("#broadcast-custom-channel-wrap").style.display = card.querySelector("#broadcast-channel").value === "custom" ? "block" : "none";
  }
  function restoreBroadcastDraft(card) {
    var field = card.querySelector("#broadcast-text"), draft = null;
    field.dataset.wallDraftKey = wallDraftKey("broadcast", "main");
    try {
      var raw = localStorage.getItem(field.dataset.wallDraftKey);
      draft = decodeBroadcastDraft(raw);
      if (raw && !draft) localStorage.removeItem(field.dataset.wallDraftKey);
    } catch (ignore) {}
    card.dataset.broadcastRecipients = "[]";
    if (draft) {
      field.value = draft.text;
      if (draft.legacy) {
        card.querySelector("#broadcast-audience").value = "";
        setBroadcastDraftStatus("Текст восстановлен. Перед публикацией заново выберите, кто увидит запись.");
      } else {
        card.querySelector("#broadcast-channel").value = draft.channel;
        card.querySelector("#broadcast-custom-channel").value = draft.customChannel;
        card.querySelector("#broadcast-sender").value = draft.sender;
        card.querySelector("#broadcast-audience").value = draft.audience;
        card.dataset.broadcastRecipients = JSON.stringify(draft.recipients);
        setBroadcastDraftStatus(draft.audience ? "Черновик восстановлен автоматически." : "Выберите, кто увидит запись.");
      }
    }
    syncBroadcastComposerFields(card);
  }
  function saveBroadcastDraft(card) {
    if (card.dataset.broadcastOwner !== broadcastOwnerUid()) return;
    var field = card.querySelector("#broadcast-text"), key = field.dataset.wallDraftKey;
    try {
      localStorage.setItem(key, JSON.stringify(Object.assign(
        { version: 2, savedAt: Date.now() }, readBroadcastForm(card)
      )));
      setBroadcastDraftStatus("Черновик сохранён автоматически.");
    } catch (ignore) {
      setBroadcastDraftStatus("Не удалось сохранить черновик в этом браузере.");
    }
  }
  function clearPublishedBroadcastDraft(submission) {
    var card = broadcastOwnerUid() === submission.owner ? document.querySelector("[data-broadcast-composer]") : null;
    var field = card && card.querySelector("#broadcast-text");
    var currentDraft = field && field.dataset.wallDraftKey === submission.draftKey;
    // Keep all edits made after the click, not just changes to the text.
    if (currentDraft && !sameBroadcastDraft(readBroadcastForm(card), submission.draft)) return;
    if (submission.draftKey) {
      try {
        var saved = decodeBroadcastDraft(localStorage.getItem(submission.draftKey));
        if (sameBroadcastDraft(saved, submission.draft)) localStorage.removeItem(submission.draftKey);
      } catch (ignore) {}
    }
    if (currentDraft) {
      field.value = "";
      setBroadcastDraftStatus("Черновик очищен.");
    }
  }

  function renderMasterWallComposer() {
    if (!isMasterNow()) return;
    var form = document.getElementById("wall").querySelector("#wt");
    if (!form) return;
    var card = form.closest(".card");
    if (!card) return;
    card.setAttribute("data-broadcast-composer", "true");
    card.dataset.broadcastOwner = broadcastOwnerUid();
    card.innerHTML = '<h3>Новая запись на Стену</h3><p style="color:var(--mu);margin:4px 0 10px">Выберите канал, автора и аудиторию. Игроки смогут отвечать в комментариях под записью.</p><div class="grid"><label class="fi">Канал<select id="broadcast-channel"><option>Радиопереговоры</option><option>События</option><option>Слухи</option><option>Объявления</option><option value="custom">Другое</option></select></label><label class="fi">От чьего лица<input id="broadcast-sender" maxlength="80" value="Диспетчер" placeholder="Например: Радио 7, очевидец"></label></div><label class="fi" id="broadcast-custom-channel-wrap" style="display:none">Название канала<input id="broadcast-custom-channel" maxlength="40" placeholder="Например: Связь отряда"></label><label class="fi">Кто увидит<select id="broadcast-audience"><option value="">Выберите аудиторию</option><option value="all" selected>Все игроки</option><option value="selected">Только выбранные аккаунты</option></select></label><div id="broadcast-target-wrap" style="display:none"><b>Выберите игроков</b><div class="audience-list" data-player-picker="broadcast">Загружаю аккаунты…</div></div><textarea id="broadcast-text" rows="4" maxlength="12000" style="width:100%;margin:8px 0" placeholder="Текст радиопереговоров, события или объявления…"></textarea><div id="broadcast-draft-status" style="margin:-4px 0 8px;color:var(--mu);font-size:11px">Текст черновика сохраняется автоматически в этом браузере.</div><button type="button" class="pr" data-broadcast-publish>Опубликовать запись</button><label class="fi" style="margin-top:14px">Показать<select id="wf"><option value="all">Все записи</option><option value="Ожидает вердикта">Ожидают вердикта</option><option value="Принято">Принятые</option><option value="Отклонено">Отклонённые</option><option value="Событие">События и радиопереговоры</option></select></label>';
    restoreBroadcastDraft(card);
    syncBroadcastPublishButton();
    var filter = document.getElementById("wf");
    if (filter) { filter.value = wf; filter.onchange = function () { wf = this.value; renderWall(); }; }
    ["broadcast-channel", "broadcast-audience", "wf"].forEach(function (id) {
      var select = document.getElementById(id); if (select) decorateChannelFilter(select);
    });
    renderChannelFilter();
    loadMasterDirectory(false);
  }

  var wallEditDrafts = new Map();
  function wallEditOwner() {
    return isMasterNow() && window.LLAuthState && window.LLAuthState.user ? window.LLAuthState.user.uid : "";
  }
  function wallEditKey(owner, kind, id) { return JSON.stringify([owner, kind, id]); }
  function wallEditForm(draft, missing) {
    var id = esc(draft.id), kind = esc(draft.kind), tag = ' data-wall-kind="' + kind + '"';
    var message = missing ? "Запись сейчас недоступна. Текст можно скопировать из черновика." : draft.message || "";
    return '<div data-wall-edit-form style="width:100%;margin-top:6px"><textarea aria-label="Текст публикации" data-wall-text="' + id + '"' + tag +
      ' rows="4" maxlength="12000" style="width:100%"' + (draft.busy ? ' readonly' : '') + '>\n' + esc(draft.text) + '</textarea>' +
      (message ? '<p role="status" style="white-space:pre-wrap">' + esc(message) + '</p>' : '') +
      (!missing && draft.latest ? '<details open><summary>Текущий текст на Стене</summary><p style="white-space:pre-wrap">' + esc(draft.latest.text) +
        '</p></details><button type="button" data-wall-rebase="' + id + '"' + tag + '>Продолжить с учётом этой версии</button>' : '') +
      '<div style="display:flex;gap:6px;margin-top:6px">' +
      (!missing ? '<button type="button" class="pr" data-wall-save="' + id + '"' + tag + (draft.busy || draft.latest ? ' disabled' : '') +
        '>' + (draft.busy ? 'Сохраняю…' : 'Сохранить') + '</button>' : '') +
      '<button type="button" data-wall-cancel="' + id + '"' + tag + (draft.busy ? ' disabled' : '') + '>Отмена</button></div></div>';
  }
  function focusWallEdit(box, kind, id, selection) {
    var field = Array.from(box.querySelectorAll("[data-wall-text]")).find(function (el) {
      return el.getAttribute("data-wall-text") === id && el.getAttribute("data-wall-kind") === kind;
    });
    if (!field) return;
    field.focus({ preventScroll: true });
    if (selection) field.setSelectionRange(selection.start, selection.end, selection.direction);
  }

  var buildingWall = false;
  function renderWall() {
    if (buildingWall || location.hash !== "#wall") return;
    var box = document.getElementById("cloud-wall");
    if (!box) return;
    if (!window.LLAuthState || !window.LLAuthState.configured) { stopWallComments(); box.textContent = "Общие записи стены появятся после подключения Firebase."; return; }
    var entries = authApi() && authApi().wallEntries ? authApi().wallEntries() : [];
    var owner = wallEditOwner();
    var activeEdit = box.contains(document.activeElement) && document.activeElement.matches("[data-wall-text]") ? document.activeElement : null;
    var activeSelection = activeEdit && { start: activeEdit.selectionStart, end: activeEdit.selectionEnd, direction: activeEdit.selectionDirection };
    var activeComment = box.contains(document.activeElement) && document.activeElement.matches("[data-wall-comment-input]") ? document.activeElement : null;
    var activeCommentButton = activeComment && activeComment.closest(".post").querySelector("[data-cloud-comments]");
    var commentSelection = activeCommentButton && {
      id: activeCommentButton.dataset.cloudComments, collection: wallCommentCollection(activeCommentButton.dataset.collection),
      uid: wallCommentTarget(activeCommentButton).dataset.commentOwner,
      start: activeComment.selectionStart, end: activeComment.selectionEnd, direction: activeComment.selectionDirection
    };
    var channelFilter = document.getElementById("wall-channel-filter"), values = wallChannelOptions(entries);
    if (channelFilter) {
      channelFilter.innerHTML = '<option value="all">Все каналы</option>' + values.map(function (channel) { return '<option value="' + esc(channel) + '">' + esc(channel) + '</option>'; }).join("");
      channelFilter.value = wallChannel;
      decorateChannelFilter(channelFilter);
    }
    entries = entries.filter(window.playerWallEntryVisible);
    var unlistedEdits = "";
    if (owner) wallEditDrafts.forEach(function (draft) {
      if (draft.owner === owner && !entries.some(function (p) { return p.kind === draft.kind && p.id === draft.id; })) {
        unlistedEdits += '<div class="card"><h3>Несохранённый текст публикации</h3>' + wallEditForm(draft, true) + '</div>';
      }
    });
    if (wallChannel !== "all") entries = entries.filter(function (p) { return p.kind === "broadcast" && (p.channel || "События") === wallChannel; });
    box.innerHTML = entries.map(function (p) {
      var status = p.status || "Опубликовано";
      var broadcast = p.kind === "broadcast";
      var name = broadcast ? (p.senderName || "Мастер проекта") : (p.authorName || p.squadName || "Игрок");
      var created = p.createdAt && p.createdAt.toDate ? p.createdAt.toDate().toLocaleString("ru-RU") : "только что";
      var statusClass = status === "Принято" || status === "Событие" ? "ok" : status === "Отклонено" ? "no" : "";
      var audience = broadcast ? (isMasterNow() && p.audience === "selected" ? '<span class="st">Для выбранных</span>' : "") : "";
      var html = '<div class="card post"><div class="broadcast-head"><b>' + esc(name) + '</b>' + (broadcast ? '<span class="broadcast-channel">' + esc(p.channel || "События") + "</span>" : "") + '<span style="color:var(--mu)">' + esc(created) + '</span><span class="sp"></span>' + audience + '<span class="st ' + statusClass + '">' + esc(status) + "</span></div>" + (p.imageUrl ? '<img class="pim" src="' + esc(p.imageUrl) + '" alt="">' : "") + (window.LLArticles ? window.LLArticles.render(p.text || "") : '<div class="pt">' + esc(p.text || "") + "</div>");
      var wallUid = window.LLAuthState && window.LLAuthState.user && window.LLAuthState.user.uid;
      var canManagePost = isMasterNow() || (p.kind === "order" && wallUid && p.authorUid === wallUid);
      var canEdit = canManagePost && (p.kind !== "order" || isMasterNow() || authApi().isOrderPending(p));
      if (canManagePost) {
        var draft = owner && wallEditDrafts.get(wallEditKey(owner, p.kind, p.id));
        html += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">' +
          (canEdit ? '<button data-wall-edit="' + esc(p.id) + '" data-wall-kind="' + esc(p.kind) + '">Изменить</button>' : "") +
          '<button data-wall-delete="' + esc(p.id) + '" data-wall-kind="' + esc(p.kind) + '">Удалить</button>' +
          (draft ? wallEditForm(draft, false) : "") + '</div>';
      }
      if (broadcast || p.kind === "post") {
        html += '<div class="rx">' + '<button data-cloud-comments="' + esc(p.id) + '" data-collection="' + (broadcast ? "broadcasts" : "posts") + '" style="color:var(--mu)">Комментарий</button></div><div id="comments-' + esc(p.id) + '"></div>';
      }
      if (isMasterNow() && p.kind === "order" && authApi().isOrderPending(p)) html += '<div style="margin-top:10px"><button class="pr" data-article-verdict="' + esc(p.id) + '">Написать вердикт</button></div>';
      if (p.verdict) html += '<div class="vd">' + (window.LLArticles ? window.LLArticles.render(p.verdict) : esc(p.verdict)) + '</div>';
      return html + "</div>";
    }).join("") + unlistedEdits + (entries.length ? "" : '<div class="card" style="color:var(--mu)">Публикаций в выбранном канале пока нет.</div>');
    if (activeEdit) focusWallEdit(box, activeEdit.getAttribute("data-wall-kind"), activeEdit.getAttribute("data-wall-text"), activeSelection);
    watchVisibleComments(box);
    if (commentSelection) {
      var thread = currentWallCommentTarget(commentSelection.uid, commentSelection.collection, commentSelection.id);
      var field = thread && thread.querySelector("[data-wall-comment-input]");
      if (field) { field.focus({ preventScroll: true }); field.setSelectionRange(commentSelection.start, commentSelection.end, commentSelection.direction); }
    }
    if (window.LLWallDraft) entries.forEach(function (p) { var verdict = document.getElementById("wall-verdict-" + p.id); if (verdict) window.LLWallDraft.bind(verdict, "wall-verdict", p.id); });
  }

  rWall = function () {
    wf = "all"; buildingWall = true;
    try { baseWall(); } finally { buildingWall = false; }
    renderMasterWallComposer();
    var filter = document.getElementById("wf");
    if (filter) { filter.hidden = true; var picker = filter.nextElementSibling; if (picker && picker.matches(".channel-picker")) picker.hidden = true; }
    renderChannelFilter(); renderWall();
  };
  renderCloudWall = renderWall;
  drawMap = function () { baseDrawMap(); drawPrivateMarkers(); };
  drawLeg = function () { baseDrawLeg(); renderPrivateLegend(); };
  insp = function () {
    baseInsp();
    updateRangeTree(document.getElementById("einsp"));
    if (typeof EM === "undefined" || !EM) return;
    var point = SELO && SELO.k === "pts" ? SO() : null;
    if (point) {
      var panel = document.getElementById("einsp");
      if (panel) panel.insertAdjacentHTML("beforeend", '<label class="fi">Цвет значка<input data-ip="c" type="color" value="' + esc(/^#[0-9a-f]{6}$/i.test(String(point.c || "")) ? point.c : "#e2b94a") + '"></label><label class="fi">Короткая подпись на карте<input data-ip="caption" maxlength="48" value="' + esc(point.caption || "") + '" placeholder="Необязательно"></label>');
    } else if (TOOL === "pt") {
      var panel2 = document.getElementById("einsp");
      if (panel2) panel2.insertAdjacentHTML("beforeend", '<label class="fi">Цвет значка<input id="pt-color" type="color" value="' + esc(PT_COLOR) + '"></label><label class="fi">Короткая подпись на карте<input id="pt-caption" maxlength="48" value="' + esc(PT_CAPTION) + '" placeholder="Необязательно"></label><div class="private-form-note">Можно выбрать любой значок из набора Divide et Impera Последний рассвет и добавить короткую подпись.</div>');
    }
    if (TOOL === "priv") drawPrivateEditorForm();
  };
  setT = function (tool) { baseSetT(tool); if (tool === "priv") loadMasterDirectory(false); };
  function privateMarkerMapPoint(point) {
    if (!point || !Number.isFinite(point.lng) || !Number.isFinite(point.lat)) throw new Error("Не удалось определить место на карте.");
    var y = H - point.lat;
    if (point.lng < 0 || point.lng > W || y < 0 || y > H) {
      throw new Error("На новых землях добавляйте метки через «Разведку».");
    }
    return { x: Math.round(point.lng), y: Math.round(y) };
  }
  async function placePrivateMarker(point) {
    var owner = syncPrivateMarkerAccount(), api = authApi();
    if (!owner || !api || !api.createPrivateMarker) return;
    var generation = masterDirectoryGeneration;
    var key = null;
    try {
      if (!masterDirectoryReady) throw new Error("Дождитесь загрузки списка игроков.");
      var available = new Set(masterUsers.map(function (player) { return player.id; }));
      var recipients = Array.from(new Set(privateForm.visibleTo)).filter(function (uid) { return available.has(uid); });
      if (!recipients.length || recipients.length !== privateForm.visibleTo.length) {
        throw new Error("Сначала выберите хотя бы одного игрока справа.");
      }
      if (recipients.length > 100) throw new Error("Для одной метки можно выбрать не больше 100 игроков.");
      var coords = privateMarkerMapPoint(point);
      var requestKey = JSON.stringify([owner, coords.x, coords.y]);
      if (pendingPrivateMarkers.has(requestKey)) return;
      pendingPrivateMarkers.add(requestKey);
      key = requestKey;
      await api.createPrivateMarker({
        x: coords.x, y: coords.y, title: privateForm.title, description: privateForm.description, design: privateMarkerDesign(privateForm.design),
        symbol: privateForm.symbol || "post", color: privateForm.color, caption: privateForm.caption, visibleTo: recipients
      });
      if (owner === privateMarkerOwnerUid() && generation === masterDirectoryGeneration) {
        toast("Личная метка сохранена и видна только выбранным игрокам.", "ok");
      }
    } catch (error) {
      if (owner === privateMarkerOwnerUid() && generation === masterDirectoryGeneration) {
        toast(error.message || "Не удалось сохранить личную метку.", "error", 9000);
      }
    } finally {
      if (key !== null) pendingPrivateMarkers.delete(key);
    }
  }
  initEd = function () {
    baseInitEd();
    if (!privateEditorLayer) privateEditorLayer = L.layerGroup().addTo(EM);
    if (!privateEditorCaptureBound) {
      privateEditorCaptureBound = true;
      EM.getContainer().addEventListener("click", function (event) {
        if (TOOL !== "priv") return;
        if (event.target.closest && event.target.closest(".leaflet-control,.leaflet-marker-icon,#emod,#ehint,#est,button,a,input,textarea,select")) return;
        event.preventDefault(); event.stopImmediatePropagation();
        if (event.detail > 1) return;
        try {
          var point = typeof EM.mouseEventToLatLng === "function" ? EM.mouseEventToLatLng(event) : EM.containerPointToLatLng(EM.mouseEventToContainerPoint(event));
          placePrivateMarker(point);
        } catch (error) { toast(error.message || "Не удалось определить место на карте.", "error"); }
      }, true);
    }
    drawPrivateMarkers();
  };

  function trackBroadcastDraft(event) {
    var target = event.target;
    var card = target.closest && target.closest("[data-broadcast-composer]");
    if (!card || card.dataset.broadcastOwner !== broadcastOwnerUid()) return;
    var recipient = target.matches('[data-player-recipient="broadcast"]');
    var selector = target.id === "broadcast-audience" || target.id === "broadcast-channel";
    if (recipient || selector) {
      if (event.type !== "change") return;
    } else if (event.type !== "input" || !["broadcast-sender", "broadcast-custom-channel", "broadcast-text"].includes(target.id)) return;
    if (recipient) card.dataset.broadcastRecipients = JSON.stringify(checkedBroadcastRecipients(card));
    if (selector) syncBroadcastComposerFields(card);
    saveBroadcastDraft(card);
  }
  document.getElementById("wall").addEventListener("input", trackBroadcastDraft);
  document.getElementById("wall").addEventListener("change", trackBroadcastDraft);
  document.getElementById("wall").addEventListener("click", async function (event) {
    var button = event.target.closest && event.target.closest("[data-broadcast-publish]");
    if (!button || !isMasterNow()) return;
    event.preventDefault();
    var owner = broadcastOwnerUid(), card = button.closest("[data-broadcast-composer]");
    if (!owner || !card || card.dataset.broadcastOwner !== owner || pendingBroadcasts.has(owner)) return;
    var field = card.querySelector("#broadcast-text"), draft = readBroadcastForm(card);
    var channel = draft.channel === "custom" ? draft.customChannel.trim() : draft.channel;
    if (!["all", "selected"].includes(draft.audience)) {
      toast("Выберите, кто увидит запись.", "error");
      return;
    }
    if (!channel) { toast("Укажите название канала.", "error"); return; }
    if (draft.audience === "selected") {
      var checked = checkedBroadcastRecipients(card);
      if (!draft.recipients.length || draft.recipients.length > 100 ||
          JSON.stringify(checked) !== JSON.stringify(draft.recipients)) {
        toast("Проверьте получателей: дождитесь загрузки списка и выберите от 1 до 100 игроков.", "error");
        return;
      }
    }
    // Snapshot metadata even if the browser autofilled a field without an input event.
    saveBroadcastDraft(card);
    var submission = { owner: owner, draft: draft, draftKey: field.dataset.wallDraftKey };
    var payload = {
      channel: channel, senderName: draft.sender, audience: draft.audience,
      visibleTo: draft.audience === "selected" ? draft.recipients : [],
      text: draft.text
    };
    pendingBroadcasts.set(owner, submission);
    syncBroadcastPublishButton();
    try {
      await authApi().createBroadcast(payload);
      clearPublishedBroadcastDraft(submission);
      if (broadcastOwnerUid() === owner) {
        if (location.hash === "#wall") renderWall();
        toast("Запись опубликована.", "ok");
      }
    } catch (error) {
      if (broadcastOwnerUid() === owner) toast(error.message || "Не удалось опубликовать запись.", "error", 9000);
    } finally {
      pendingBroadcasts.delete(owner);
      syncBroadcastPublishButton();
    }
  });

  document.getElementById("wall").addEventListener("input", function (event) {
    var field = event.target;
    if (!field.matches("[data-wall-text]")) return;
    var draft = wallEditDrafts.get(wallEditKey(wallEditOwner(), field.getAttribute("data-wall-kind"), field.getAttribute("data-wall-text")));
    if (draft && !draft.busy) draft.text = field.value;
  });
  document.getElementById("wall").addEventListener("click", function (event) {
    var target = event.target;
    var editButton = target.closest && target.closest("[data-wall-edit]");
    var saveButton = target.closest && target.closest("[data-wall-save]");
    var cancelButton = target.closest && target.closest("[data-wall-cancel]");
    var rebaseButton = target.closest && target.closest("[data-wall-rebase]");
    var deleteButton = target.closest && target.closest("[data-wall-delete]");
    if (editButton) {
      var editId = editButton.getAttribute("data-wall-edit"), editKind = editButton.getAttribute("data-wall-kind");
      var entry = authApi().wallEntries().find(function (item) { return item.id === editId && item.kind === editKind; });
      if (entry && entry.kind === "order" && window.LLArticles) { window.LLArticles.edit(entry); return; }
      var owner = wallEditOwner();
      if (!entry || !owner || (editKind !== "post" && editKind !== "broadcast")) return;
      var key = wallEditKey(owner, editKind, editId);
      if (!wallEditDrafts.has(key)) {
        var base = authApi().wallEditSnapshot(entry);
        wallEditDrafts.set(key, { owner: owner, kind: editKind, id: editId, base: base, text: base.text });
        renderWall();
      }
      focusWallEdit(document.getElementById("cloud-wall"), editKind, editId);
      return;
    }
    if (cancelButton) {
      var cancelKey = wallEditKey(wallEditOwner(), cancelButton.getAttribute("data-wall-kind"), cancelButton.getAttribute("data-wall-cancel"));
      var cancelDraft = wallEditDrafts.get(cancelKey);
      if (cancelDraft && !cancelDraft.busy) { wallEditDrafts.delete(cancelKey); renderWall(); }
      return;
    }
    if (rebaseButton) {
      var rebaseKind = rebaseButton.getAttribute("data-wall-kind"), rebaseId = rebaseButton.getAttribute("data-wall-rebase");
      var rebaseDraft = wallEditDrafts.get(wallEditKey(wallEditOwner(), rebaseKind, rebaseId));
      if (rebaseDraft && !rebaseDraft.busy && rebaseDraft.latest) {
        rebaseDraft.base = rebaseDraft.latest;
        rebaseDraft.latest = null;
        rebaseDraft.message = "Черновик не изменён. Внесите нужные правки и нажмите «Сохранить».";
        renderWall();
        focusWallEdit(document.getElementById("cloud-wall"), rebaseKind, rebaseId);
      }
      return;
    }
    if (saveButton) {
      var saveId = saveButton.getAttribute("data-wall-save"), saveKind = saveButton.getAttribute("data-wall-kind"), saveOwner = wallEditOwner();
      var saveKey = wallEditKey(saveOwner, saveKind, saveId), saveDraft = wallEditDrafts.get(saveKey);
      var saveForm = saveButton.closest("[data-wall-edit-form]"), saveField = saveForm && saveForm.querySelector("textarea");
      if (!saveDraft || !saveField || !saveOwner || saveDraft.busy || saveDraft.latest) return;
      saveDraft.text = saveField.value;
      saveDraft.busy = true;
      saveDraft.message = "";
      renderWall();
      authApi().updateWallEntry(saveId, saveKind, saveDraft.text, saveDraft.base).then(function () {
        if (wallEditDrafts.get(saveKey) !== saveDraft) return;
        wallEditDrafts.delete(saveKey);
        if (wallEditOwner() === saveOwner) { renderWall(); toast("Пост обновлён.", "ok"); }
      }).catch(function (error) {
        if (wallEditDrafts.get(saveKey) !== saveDraft) return;
        saveDraft.busy = false;
        saveDraft.message = error.message || "Не удалось изменить пост. Черновик сохранён.";
        if (error.code === "wall-edit-conflict" && error.latest) saveDraft.latest = error.latest;
        if (wallEditOwner() === saveOwner) renderWall();
      });
      return;
    }
    if (deleteButton) {
      var deleteId = deleteButton.getAttribute("data-wall-delete"), deleteKind = deleteButton.getAttribute("data-wall-kind");
      if (!window.confirm("Удалить эту запись со Стены? Это действие нельзя отменить.")) return;
      authApi().deleteWallEntry(deleteId, deleteKind).then(function () { toast("Пост удалён.", "ok"); }).catch(function (error) { toast(error.message || "Не удалось удалить пост.", "error"); });
    }
  });

  var wallCommentPending = new Map(), wallCommentFallback = new Map(), wallCommentOpen = new Set(), wallCommentViewUid = null;
  function wallCommentUid() {
    var user = window.LLAuthState && window.LLAuthState.user;
    return user && user.uid ? String(user.uid) : "";
  }
  function wallCommentCollection(value) { return value === "broadcasts" ? "broadcasts" : "posts"; }
  function wallCommentKey(uid, collection, id) {
    return "lastlight_wall_comment_v2:" + [uid, collection, id].map(encodeURIComponent).join(":");
  }
  function openWallCommentKeys() {
    var uid = wallCommentUid();
    if (wallCommentViewUid !== uid) { wallCommentViewUid = uid; wallCommentOpen.clear(); wallCommentFallback.clear(); }
    return wallCommentOpen;
  }
  function wallCommentTarget(button) {
    var card = button && button.closest(".post");
    return card && card.querySelector('div[id^="comments-"]');
  }
  function wallCommentDraft(key) {
    if (wallCommentFallback.has(key)) return wallCommentFallback.get(key);
    try {
      var record = JSON.parse(localStorage.getItem(key) || "null");
      return record && typeof record.text === "string" && typeof record.token === "string" &&
        Date.now() - record.savedAt < 12 * 60 * 60 * 1000 ? record : null;
    } catch (error) { return null; }
  }
  function writeWallCommentDraft(key, record) {
    try {
      if (record) localStorage.setItem(key, JSON.stringify(record));
      else localStorage.removeItem(key);
      wallCommentFallback.delete(key);
    } catch (error) { wallCommentFallback.set(key, record); }
  }
  function clearSentWallCommentDraft(key, token, original) {
    var record = wallCommentDraft(key);
    if (record && record.token === token && record.text === original) writeWallCommentDraft(key, null);
  }
  function syncWallCommentSend(target, key, uid) {
    var button = target && target.querySelector("[data-cloud-comment-send]");
    if (button) button.disabled = !uid || wallCommentPending.has(key);
  }
  function currentWallCommentTarget(uid, collection, id) {
    if (wallCommentUid() !== uid) return null;
    return Array.from(document.getElementById("wall").querySelectorAll("[data-cloud-comments]")).reduce(function (found, button) {
      return found || (button.dataset.cloudComments === id && wallCommentCollection(button.dataset.collection) === collection ? wallCommentTarget(button) : null);
    }, null);
  }
  function openWallComment(button, id, collection, retry) {
    var target = wallCommentTarget(button);
    if (!target) return;
    target.dataset.open = "true"; target.dataset.commentOwner = wallCommentUid(); syncCommentPreview(button);
    target.innerHTML = '<div style="color:var(--mu);padding:8px">Загружаю ответы…</div>';
    var entry = commentStreams.get(wallCommentKey(wallCommentUid(), collection, id));
    var api = authApi();
    if (entry) {
      // Only a deliberate reopen retries; a background redraw must not spin.
      if (retry && entry.error && api?.watchComments) subscribeWallComment(entry, api);
      else paintCommentStream(entry);
    } else if (!api?.watchComments) refreshWallComments(id, target, collection);
  }
  function paintWallCommentRows(target, id, collection, key, uid, rows) {
    var results = target.querySelector("[data-wall-comment-results]");
    if (!results) {
      target.innerHTML = '<div data-wall-comment-results></div>' +
        (uid ? '<input id="comment-input-' + esc(id) + '" data-wall-comment-input placeholder="Ответить…" style="width:calc(100% - 110px);margin-top:8px"><button data-cloud-comment-send="' + esc(id) + '" data-collection="' + collection + '">Отправить</button>' : "");
      results = target.querySelector("[data-wall-comment-results]");
      var input = target.querySelector("[data-wall-comment-input]");
      if (input) {
        var record = wallCommentDraft(key);
        if (record) { input.value = record.text; input.dataset.commentDraftToken = record.token; }
        input.addEventListener("input", function () {
          if (wallCommentUid() !== uid) return;
          var token = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
          input.dataset.commentDraftToken = token;
          writeWallCommentDraft(key, input.value.trim() ? { text: input.value, token: token, savedAt: Date.now() } : null);
        });
      }
    }
    results.innerHTML = rows.map(function (comment) {
      return '<div class="row"><span><b>' + esc(comment.displayName || "Игрок") + '</b> ' + esc(comment.text || "") + "</span></div>";
    }).join("");
    syncWallCommentSend(target, key, uid);
  }
  function refreshWallComments(id, target, collection) {
    var uid = wallCommentUid(), api = authApi();
    if (!target || !api || !api.listComments) return;
    var revision = String(Number(target.dataset.revision || 0) + 1), key = wallCommentKey(uid, collection, id);
    target.dataset.revision = revision;
    function isCurrent() {
      return wallCommentUid() === uid && target.isConnected && target.dataset.open === "true" && target.dataset.revision === revision;
    }
    api.listComments(id, collection).then(function (rows) {
      if (!isCurrent()) return;
      paintWallCommentRows(target, id, collection, key, uid, rows);
    }).catch(function (error) {
      if (!isCurrent()) return;
      var results = target.querySelector("[data-wall-comment-results]") || target;
      results.textContent = error.message || "Не удалось загрузить ответы.";
    });
  }
  document.getElementById("wall").addEventListener("click", async function (event) {
    var commentButton = event.target.closest && event.target.closest('[data-cloud-comments]');
    var sendButton = event.target.closest && event.target.closest('[data-cloud-comment-send]');
    if (!commentButton && !sendButton) return;
    event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();
    var uid = wallCommentUid(), open = openWallCommentKeys();
    if (commentButton) {
      var id = commentButton.dataset.cloudComments, target = wallCommentTarget(commentButton);
      if (!target) return;
      var collection = wallCommentCollection(commentButton.dataset.collection), openKey = wallCommentKey(uid, collection, id);
      if (target.dataset.open === "true") {
        open.delete(openKey); target.dataset.open = "false"; target.dataset.revision = String(Number(target.dataset.revision || 0) + 1);
        target.innerHTML = ""; syncCommentPreview(commentButton); return;
      }
      open.add(openKey); openWallComment(commentButton, id, collection, true);
      return;
    }
    var sendId = sendButton.dataset.cloudCommentSend, sendCollection = wallCommentCollection(sendButton.dataset.collection),
      sendTarget = wallCommentTarget(sendButton), input = sendTarget && sendTarget.querySelector("[data-wall-comment-input]"),
      sendKey = wallCommentKey(uid, sendCollection, sendId), api = authApi();
    if (!uid || !sendTarget || sendTarget.dataset.commentOwner !== uid || !input || !input.value.trim() || !api || !api.addComment || wallCommentPending.has(sendKey)) return;
    var original = input.value, token = input.dataset.commentDraftToken || "";
    wallCommentPending.set(sendKey, true); syncWallCommentSend(sendTarget, sendKey, uid);
    try {
      await api.addComment(sendId, original.trim(), sendCollection);
      clearSentWallCommentDraft(sendKey, token, original);
      var current = currentWallCommentTarget(uid, sendCollection, sendId);
      if (current && current.dataset.open === "true") {
        var currentInput = current.querySelector("[data-wall-comment-input]");
        if (currentInput && currentInput.value === original && (currentInput.dataset.commentDraftToken || "") === token) {
          currentInput.value = ""; delete currentInput.dataset.commentDraftToken;
        }
        if (!api.watchComments) refreshWallComments(sendId, current, sendCollection);
      }
    } catch (error) {
      if (wallCommentUid() === uid) toast(error.message || "Не удалось отправить ответ.", "error");
    } finally {
      wallCommentPending.delete(sendKey);
      syncWallCommentSend(currentWallCommentTarget(uid, sendCollection, sendId), sendKey, uid);
    }
  }, true);

  document.getElementById("adm").addEventListener("click", function (event) {
    var saveButton = event.target.closest && event.target.closest("[data-master-alias-save]");
    if (!saveButton) return;
    var uid = saveButton.getAttribute("data-master-alias-save"), input = document.querySelector('[data-master-alias="' + CSS.escape(uid) + '"]');
    if (!input) return;
    authApi().saveMasterNote(uid, input.value).then(function () {
      masterAliases[uid] = input.value.trim();
      masterDirectoryUpdatedAt = Date.now();
      toast("Мастерское имя сохранено. Игрок его не увидит.", "ok");
      renderMasterPlayers(); populatePlayerPickers(); if (TOOL === "priv") drawPrivateEditorForm();
    }).catch(function (error) { toast(error.message || "Не удалось сохранить имя.", "error"); });
  });

  document.getElementById("adm").addEventListener("click", function (event) {
    var button = event.target.closest && event.target.closest("[data-at]");
    if (button && button.getAttribute("data-at") === "Игроки") setTimeout(function () { loadMasterDirectory(false); }, 0);
  });

  document.getElementById("marker-studio-app").addEventListener("click", async function (event) {
    var button = event.target.closest && event.target.closest("button");
    if (!button) return;
    var presetId = button.getAttribute("data-studio-preset");
    if (presetId) {
      var preset = privatePresets.concat(loadCustomMarkerTemplates()).filter(function (item) { return item.id === presetId; })[0];
      if (preset) loadStudioTemplate(preset);
      return;
    }
    var tool = button.getAttribute("data-studio-tool");
    if (tool) { studioTool = studioTool === tool ? "" : tool; renderMarkerStudio(); return; }
    if (button.hasAttribute("data-studio-save") || button.hasAttribute("data-studio-save-copy") || button.hasAttribute("data-studio-use")) {
      if (studioTemplateBusy) return;
      studioTemplateBusy = true;
      var use = button.hasAttribute("data-studio-use"), original = studioState, saved;
      try { saved = await saveStudioTemplate(button.hasAttribute("data-studio-save-copy")); }
      finally { studioTemplateBusy = false; }
      if (!saved) return;
      if (use && studioState === original && location.hash === "#marker-studio") {
        applyPrivateTemplate(saved);
        toast("Шаблон сохранён. Выберите игроков, затем поставьте метку на карте.", "ok", 7000);
        location.hash = "#editor";
        setTimeout(function () { if (typeof setT === "function") setT("priv"); }, 180);
      } else {
        renderMarkerStudio(); toast("Шаблон сохранён в этом браузере.", "ok");
      }
      return;
    }
    var loadId = button.getAttribute("data-studio-load");
    if (loadId) {
      var savedTemplate = loadCustomMarkerTemplates().filter(function (item) { return item.id === loadId; })[0];
      if (savedTemplate) loadStudioTemplate(savedTemplate);
      return;
    }
    var removeId = button.getAttribute("data-studio-remove");
    if (removeId) {
      if (studioTemplateBusy) return;
      var expected = studioRenderedTemplates.get(removeId);
      studioTemplateBusy = true;
      try {
        await removeStudioTemplate(removeId, expected);
      } catch (error) {
        notifyStudioTemplate(error.message || "Не удалось удалить шаблон из хранилища браузера.");
        toast(studioTemplateNotice, "error");
        renderMarkerStudio();
        return;
      } finally { studioTemplateBusy = false; }
      if (studioState.id === removeId) loadStudioTemplate(privatePresets[0]);
      else { notifyStudioTemplate(""); renderMarkerStudio(); }
      return;
    }
    var historyAction = button.getAttribute("data-studio-history");
    if (historyAction) { stepStudioHistory(historyAction); return; }
    var rotate = button.getAttribute("data-studio-rotate");
    if (rotate !== null && studioState.selected >= 0 && studioState.shapes[studioState.selected]) {
      rotateStudioShape(studioState.shapes[studioState.selected], Number(rotate));
      commitStudioHistory(); renderStudioCanvas(); return;
    }
    if (button.hasAttribute("data-studio-fill-selected") && studioState.selected >= 0 && studioState.shapes[studioState.selected]) {
      var selectedShape = studioState.shapes[studioState.selected];
      if (selectedShape.t !== "p" && selectedShape.t !== "L" && selectedShape.t !== "e") { selectedShape.fill = !selectedShape.fill; commitStudioHistory(); renderStudioCanvas(); }
      return;
    }
    if (button.hasAttribute("data-studio-delete") && studioState.selected >= 0) {
      studioState.shapes.splice(studioState.selected, 1); studioState.selected = -1; commitStudioHistory(); renderStudioCanvas();
    }
  });

  var markerStudioRoot = document.getElementById("marker-studio-app");
  markerStudioRoot.addEventListener("input", function (event) {
    var target = event.target;
    if (target.hasAttribute("data-studio-field")) {
      var field = target.getAttribute("data-studio-field");
      studioState[field] = field === "color" ? validPrivateColor(target.value) : target.value;
      if (field === "color") target.value = studioState.color;
      renderStudioCanvas();
    }
    if (target.id === "studio-shape-size" && studioState.selected >= 0 && studioState.shapes[studioState.selected]) {
      var shape = studioState.shapes[studioState.selected];
      shape.s = Math.max(studioMinShapeSize(shape), Math.min(18, Number(target.value) || shape.s));
      renderStudioCanvas();
    }
    if (target.id === "studio-brush-size") { studioBrushSize = Math.max(1, Math.min(18, Number(target.value) || 4)); var brushValue = document.querySelector("[data-studio-brush-value]"); if (brushValue) brushValue.textContent = studioBrushSize; }
    if (target.id === "studio-eraser-size") { studioEraserSize = Math.max(1, Math.min(18, Number(target.value) || 8)); var eraserValue = document.querySelector("[data-studio-eraser-value]"); if (eraserValue) eraserValue.textContent = studioEraserSize; }
  });
  markerStudioRoot.addEventListener("change", function (event) {
    var target = event.target;
    if (target.hasAttribute("data-studio-field") || target.id === "studio-shape-size") commitStudioHistory();
    if (target.hasAttribute("data-studio-fill")) studioFill = !!target.checked;
  });
  markerStudioRoot.addEventListener("pointerdown", function (event) {
    var svg = event.target.closest && event.target.closest("#marker-design-canvas");
    if (!svg) return;
    event.preventDefault();
    var point = studioPoint(event, svg), shapeElement = event.target.closest && event.target.closest("[data-studio-shape]");
    if (studioTool) {
      if (studioState.shapes.length >= 20) { toast("В одном значке можно разместить до двадцати фигур.", "error"); return; }
      var shape;
      if (studioTool === "p") shape = { t: "p", points: [point], s: studioBrushSize, fill: false };
      else if (studioTool === "e") shape = { t: "e", points: [point], s: studioEraserSize, fill: false };
      else if (studioTool === "L") shape = { t: "L", x1: point.x, y1: point.y, x2: point.x, y2: point.y, s: studioBrushSize, fill: false };
      else shape = { t: studioTool, x: point.x, y: point.y, s: 10, r: 0, fill: studioFill };
      studioState.shapes.push(shape);
      var newIndex = studioState.shapes.length - 1;
      studioState.selected = studioTool === "e" ? -1 : newIndex;
      studioDrag = { pointerId: event.pointerId, kind: studioTool === "p" ? "brush" : studioTool === "e" ? "erase" : studioTool === "L" ? "line" : "shape", index: newIndex, lastPoint: point };
      if (svg.setPointerCapture) svg.setPointerCapture(event.pointerId);
    } else if (shapeElement) {
      studioState.selected = Number(shapeElement.getAttribute("data-studio-shape"));
      studioDrag = { pointerId: event.pointerId, kind: "move", index: studioState.selected, origin: point,
        shape: JSON.stringify(studioState.shapes[studioState.selected]) };
      if (svg.setPointerCapture) svg.setPointerCapture(event.pointerId);
    } else {
      studioState.selected = -1;
      studioDrag = null;
    }
    renderStudioCanvas();
  });
  markerStudioRoot.addEventListener("pointermove", function (event) {
    if (!studioDrag || event.pointerId !== studioDrag.pointerId) return;
    var svg = document.getElementById("marker-design-canvas"); if (!svg) return;
    var point = studioPoint(event, svg), shape = studioState.shapes[studioDrag.index];
    if (!shape) return;
    if (studioDrag.kind === "move") {
      shape = JSON.parse(studioDrag.shape);
      moveStudioShape(shape, point.x - studioDrag.origin.x, point.y - studioDrag.origin.y);
      studioState.shapes[studioDrag.index] = shape;
    } else if (studioDrag.kind === "line") {
      shape.x2 = point.x; shape.y2 = point.y;
    } else if (studioDrag.kind === "brush" || studioDrag.kind === "erase") {
      var dx = point.x - studioDrag.lastPoint.x, dy = point.y - studioDrag.lastPoint.y;
      if (Math.sqrt(dx * dx + dy * dy) >= 1.2) { shape.points.push(point); studioDrag.lastPoint = point; }
    }
    renderStudioCanvas();
  });
  function finishStudioPointer(event) {
    if (!studioDrag || (event && event.pointerId !== studioDrag.pointerId)) return;
    var shape = studioState.shapes[studioDrag.index];
    if ((studioDrag.kind === "brush" || studioDrag.kind === "erase") && shape) {
      if (shape.points.length === 1) shape.points.push({ x: shape.points[0].x, y: shape.points[0].y });
      shape.points = compactStudioStroke(shape.points);
    }
    if (studioDrag.kind === "erase") studioState.selected = -1;
    studioDrag = null;
    commitStudioHistory();
    renderStudioCanvas();
  }
  markerStudioRoot.addEventListener("pointerup", finishStudioPointer);
  markerStudioRoot.addEventListener("pointercancel", finishStudioPointer);
  document.addEventListener("keydown", function (event) {
    if (location.hash !== "#marker-studio" || !(event.ctrlKey || event.metaKey)) return;
    var tag = (event.target.tagName || "").toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || event.target.isContentEditable) return;
    var key = String(event.key || "").toLowerCase();
    if (key === "z") { event.preventDefault(); stepStudioHistory(event.shiftKey ? "redo" : "undo"); }
    else if (key === "y") { event.preventDefault(); stepStudioHistory("redo"); }
  });
  document.addEventListener("input", function (event) {
    var target = event.target;
    if (target.id === "pt-color") PT_COLOR = target.value;
    if (target.id === "pt-caption") PT_CAPTION = target.value;
  });
  document.addEventListener("change", function (event) {
    var target = event.target;
    if (target.id === "pt-color") PT_COLOR = target.value;
    if (target.id === "pt-caption") PT_CAPTION = target.value;
    if (target.matches("[data-private-template]")) {
      var selectedTemplate = privateTemplates().filter(function (item) { return item.id === target.value; })[0];
      if (selectedTemplate) { applyPrivateTemplate(selectedTemplate); drawPrivateEditorForm(); }
    }
    if (target.matches("[data-player-recipient=private]")) {
      var owner = syncPrivateMarkerAccount(), form = target.closest("[data-private-editor-section]");
      if (!owner || !masterDirectoryReady || !form || form.dataset.privateEditorOwner !== owner || !form.isConnected) return;
      var available = new Set(masterUsers.map(function (player) { return player.id; }));
      privateForm.visibleTo = Array.from(form.querySelectorAll('[data-player-recipient="private"]:checked'), function (input) { return input.value; })
        .filter(function (uid) { return available.has(uid); });
    }
  });

  document.addEventListener("click", function (event) {
    var button = event.target.closest && event.target.closest("[data-private-delete]");
    if (!button || !isMasterNow() || window.LLMapPreview?.uid()) return;
    event.preventDefault(); event.stopPropagation();
    var id = button.getAttribute("data-private-delete");
    if (!confirm("Удалить эту личную метку у всех выбранных игроков?")) return;
    authApi().deletePrivateMarker(id).then(function () { toast("Личная метка удалена.", "ok"); }).catch(function (error) { toast(error.message || "Не удалось удалить метку.", "error"); });
  });

  document.getElementById("leg").addEventListener("change", function (event) {
    if (!event.target.matches("[data-private-layer]")) return;
    if (event.target.checked) privateMapLayer.addTo(map); else map.removeLayer(privateMapLayer);
  });
  window.addEventListener("ll:private-markers", function (event) { privateMarkers = event.detail || []; drawPrivateMarkers(); if (TOOL === "priv") drawPrivateEditorForm(); });
  window.addEventListener("ll:auth-state", function () {
    var commentScopeChanged = syncWallCommentScope();
    syncPrivateMarkerAccount();
    var editOwner = wallEditOwner();
    wallEditDrafts.forEach(function (draft, key) { if (draft.owner !== editOwner) wallEditDrafts.delete(key); });
    if (isMasterNow()) loadMasterDirectory(false);
    renderPrivateLegend();
    if (location.hash === "#marker-studio" && isMasterNow()) renderMarkerStudio();
    var composer = document.querySelector('[data-broadcast-composer="true"]');
    if (location.hash === "#wall" && isMasterNow() && !composer) renderMasterWallComposer();
    else if (location.hash === "#wall" && composer &&
      (!isMasterNow() || composer.dataset.broadcastOwner !== broadcastOwnerUid())) { rWall(); return; }
    if (commentScopeChanged && location.hash === "#wall") renderWall();
  });
  window.addEventListener("hashchange", function () {
    if (location.hash === "#wall" && isMasterNow()) setTimeout(renderMasterWallComposer, 0);
    if (location.hash === "#editor" && isMasterNow()) setTimeout(drawPrivateMarkers, 60);
  });

  drawMap();
  drawLeg();
  if (location.hash === "#marker-studio") setTimeout(renderMarkerStudio, 0);
}());
