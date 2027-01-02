import {createReconStore, isReconRecord, reconSectorIds, sectorCount} from "./recon-store.js?v=atlas-v14-recon-access1";
import {readGrantedReconParents} from "./recon-access.js?v=20261205-direct1";
let initializeApp, getAuth, GoogleAuthProvider, onAuthStateChanged;
let signInWithPopup, signInWithRedirect, getRedirectResult, signOut;
let browserLocalPersistence, browserSessionPersistence, setPersistence;
let getFirestore, doc, getDoc, getDocFromServer, setDoc, updateDoc, deleteDoc, collection, getDocs;
let query, orderBy, limit, where, onSnapshot, serverTimestamp, runTransaction;

const state = { ready: false, configured: false, user: null, profile: null, application: null, applicationReady: false, error: "", notice: "" };
let auth = null;
let db = null;
let authPersistence = null;
const reconStore = createReconStore(() => ({
  db, state, doc, collection, query, where, onSnapshot, runTransaction, serverTimestamp
}));
window.LLRecon = reconStore.api;
let stopProfile = null;
let stopApplication = null;
let wallScope = null;
let wallGeneration = 0;
let stopPosts = null;
let stopOrders = null;
let stopBroadcasts = null;
let stopPrivateMarkers = null;
let stopGameClock = null;
let stopWorld = null;
let sharedSquads = [];
let wallEntries = [];
let postEntries = [];
let orderEntries = [];
let broadcastEntries = [];
let privateMapMarkers = [];
const DEFAULT_GAME_CLOCK = { turn: 1, year: 1, month: 3, day: 1, advanceValue: 7, advanceUnit: "days" };

function daysInMonth(year, month) {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function normalizeGameClock(value) {
  const source = value || DEFAULT_GAME_CLOCK;
  const year = Math.max(1, Math.floor(Number(source.year) || 1));
  const month = Math.min(12, Math.max(1, Math.floor(Number(source.month) || 3)));
  const day = Math.min(daysInMonth(year, month), Math.max(1, Math.floor(Number(source.day) || 1)));
  const advanceUnit = source.advanceUnit === "months" ? "months" : "days";
  const max = advanceUnit === "months" ? 12 : 366;
  const advanceValue = Math.min(max, Math.max(1, Math.floor(Number(source.advanceValue) || 7)));
  return {
    turn: Math.max(1, Math.floor(Number(source.turn) || 1)),
    year, month, day, advanceValue, advanceUnit,
    ...(Number.isSafeInteger(source.revision) && source.revision > 0 ? { revision: source.revision } : {})
  };
}

function nextClockRevision(current) {
  return (current.revision || 0) + 1;
}

function advanceCalendar(clock) {
  const next = { ...clock, turn: clock.turn + 1 };
  if (clock.advanceUnit === "months") {
    const totalMonths = (clock.year - 1) * 12 + clock.month - 1 + clock.advanceValue;
    next.year = Math.floor(totalMonths / 12) + 1;
    next.month = totalMonths % 12 + 1;
    next.day = Math.min(clock.day, daysInMonth(next.year, next.month));
    return next;
  }
  for (let i = 0; i < clock.advanceValue; i++) {
    next.day++;
    if (next.day > daysInMonth(next.year, next.month)) {
      next.day = 1;
      next.month++;
      if (next.month > 12) { next.month = 1; next.year++; }
    }
  }
  return next;
}

function watchGameClock() {
  if (stopGameClock) stopGameClock();
  stopGameClock = onSnapshot(doc(db, "public", "gameClock"), (snap) => {
    const gameClock = snap.exists() ? normalizeGameClock(snap.data()) : null;
    window.dispatchEvent(new CustomEvent("ll:game-clock", { detail: gameClock }));
  }, (error) => { state.error = error.message; publish(); });
}

function watchWorld() {
  if (stopWorld) stopWorld();
  stopWorld = onSnapshot(doc(db, "public", "world"), { includeMetadataChanges: true }, (snap) => {
    // A cache miss does not establish that the shared world is absent.
    if (!snap.exists() && snap.metadata.fromCache) return;
    const world = snap.exists() ? snap.data() : null;
    sharedSquads = Array.isArray(world?.squads) ? world.squads : [];
    window.dispatchEvent(new CustomEvent("ll:world-data", {
      detail: world ? { exists: true, ...world } : null
    }));
  }, (error) => {
    window.dispatchEvent(new CustomEvent("ll:world-data", { detail: { error: error.message || "Не удалось загрузить общую карту." } }));
  });
}

async function turnStateHash(squads,mapJson,clock) {
  const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
  const bytes=new TextEncoder().encode(JSON.stringify(stable({squads,mapJson,clock})));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');
}
// Keep each world in its own document to stay below Firestore's document limit.
function turnSaveMeta(id, clock, kind) {
  return { id, clock: normalizeGameClock(clock), kind, createdMs: Date.now() };
}
function writeTurnSave(tx, index, world, clock, kind, id) {
  const before = { squads: world.squads, mapJson: world.mapJson, version: world.version || 1 };
  if (new Blob([JSON.stringify({before,clock})]).size > 850000) throw new Error("Состояние слишком большое для сохранения. Переход отменён.");
  const entry = turnSaveMeta(id, clock, kind);
  const all = [...(Array.isArray(index.entries) ? index.entries : []), entry];
  const entries = all.slice(-10);
  tx.set(doc(db, "public", id), {before, clock: entry.clock, createdBy: state.user.uid, createdAt: serverTimestamp()});
  tx.set(doc(db, "public", "turnSaves"), {entries});
  all.slice(0, -10).forEach(item => tx.delete(doc(db, "public", item.id)));
}
function restoredTurnWorld(before, current) {
  if (!Array.isArray(before?.squads) || typeof before.mapJson !== "string" || !Array.isArray(current?.squads)) {
    throw new Error("Сохранение или текущее состояние повреждено.");
  }
  JSON.parse(before.mapJson);
  function byId(records) {
    const index = new Map();
    for (const squad of records) {
      const id = squad?.id;
      if ((typeof id !== "string" && typeof id !== "number") || !String(id).trim() || index.has(String(id))) {
        throw new Error("Нельзя восстановить ход: в отрядах отсутствует или повторяется идентификатор.");
      }
      index.set(String(id), squad);
    }
    return index;
  }
  const saved = byId(before.squads), live = byId(current.squads);
  const missing = [...live.entries()].filter(([id, squad]) => squad.ownerUid && !saved.has(id));
  if (missing.length) {
    const names = missing.slice(0, 4).map(([id, squad]) => '«' + (String(squad.n || id).slice(0, 100)) + '»').join(", ");
    throw new Error("Восстановление отменено: в этом сохранении нет закреплённых за игроками отрядов: " +
      names + (missing.length > 4 ? " и ещё " + (missing.length - 4) : "") +
      ". Выберите более новое сохранение, где эти отряды уже существовали.");
  }

  const revision = value => Number.isSafeInteger(Number(value)) && Number(value) >= 0 ? Number(value) : 0;
  const squads = [...saved.entries()].map(([id, archived]) => {
    const liveSquad = live.get(id);
    const restored = { ...archived, statsRevision: Math.max(revision(archived.statsRevision), revision(liveSquad?.statsRevision)) + 1 };
    if (liveSquad) restored.id = liveSquad.id;
    // Player profiles and applications are not part of the archive, so their
    // squad assignment in the shared world must also remain current.
    delete restored.ownerUid;
    if (liveSquad?.ownerUid) {
      restored.ownerUid = liveSquad.ownerUid;
      restored.npc = 0;
      restored.reg = liveSquad.reg || "approved";
    } else if (!liveSquad) {
      restored.npc = 1;
    } else if (liveSquad.npc === undefined) {
      delete restored.npc;
    } else {
      restored.npc = liveSquad.npc;
    }
    return restored;
  });
  const result = { squads, mapJson: before.mapJson, version: before.version || 1 };
  if (new Blob([JSON.stringify(result)]).size > 850000) {
    throw new Error("Состояние после восстановления слишком большое. Восстановление отменено.");
  }
  return result;
}

// Firestore rules cannot project a list of squad maps onto ownerUid.
function squadOwners(squads) {
  return [...new Set(squads.map(s => s?.ownerUid).filter(Boolean))];
}

function worldDocument(world) {
  const squads = Array.isArray(world?.squads) ? world.squads : null;
  const map = world?.map;
  if (!squads || !map || !["lines", "zones", "labels", "pts"].every((key) => Array.isArray(map[key]))) {
    throw new Error("Не удалось подготовить отряды и карту для общей базы.");
  }
  // Firestore doesn't allow arrays nested inside arrays (map vertices live inside feature arrays).
  // Keep the map payload as JSON text while preserving squads as normal Firestore data.
  const data = JSON.parse(JSON.stringify({ squads, mapJson: JSON.stringify(map) }));
  if (new Blob([JSON.stringify(data)]).size > 850000) {
    throw new Error("Общая карта слишком большая для одной записи. Уменьшите число объектов или разделите их.");
  }
  return { ...data, squadOwners: squadOwners(squads), version: 1, updatedBy: state.user.uid, updatedAt: serverTimestamp() };
}

function comparablePublicMap(map) {
  if (!map || typeof map !== "object" || Array.isArray(map)) throw new Error("Не удалось прочитать общую карту.");
  const normalized = Object.fromEntries(["lines", "zones", "labels", "pts", "zoneTypes"].map(key => [key, Array.isArray(map[key]) ? map[key] : []]));
  // Match the editor's view: old border features are ignored and an omitted optional array is empty.
  normalized.lines = normalized.lines.filter(line => line && ["river", "road", "route"].includes(line.t));
  const stable = value => Array.isArray(value) ? value.map(stable) :
    value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])])) : value;
  return JSON.stringify(stable(normalized));
}

function inPublicMap(x, y) {
  return Number.isFinite(Number(x)) && Number.isFinite(Number(y)) &&
    x >= 0 && x <= 1280 && y >= 0 && y <= 715;
}

function checkPublicSquadPosition(squad, previous) {
  if ((squad.x == null && squad.y == null) || inPublicMap(squad.x, squad.y)) return;
  if (previous && previous.x === squad.x && previous.y === squad.y) return;
  throw new Error("Центр отряда виден всем игрокам. Разместите его на основной карте. Для отметки на новых землях откройте «Разведку».");
}

function checkPublicGeometry(next, previous) {
  const map = JSON.parse(next.mapJson);
  const oldMap = previous?.mapJson ? JSON.parse(previous.mapJson) : previous?.map || {};
  for (const kind of ["lines", "zones", "pts", "labels"]) {
    const oldFeatures = new Map((oldMap[kind] || []).map(feature => [feature.id, feature]));
    for (const feature of map[kind]) {
      const points = kind === "lines" || kind === "zones" ? feature.pts : [[feature.x, feature.y]];
      if (Array.isArray(points) && points.every(p => Array.isArray(p) && inPublicMap(p[0], p[1]))) continue;
      // Some old published contours extend past the image. Unrelated edits
      // must still save while new frontier information stays out of public/world.
      if (JSON.stringify(oldFeatures.get(feature.id)) === JSON.stringify(feature)) continue;
      throw new Error("Объект выходит за основную карту. На новых землях ставьте метки через «Разведку», чтобы их увидели только выбранные игроки.");
    }
  }
  const oldSquads = new Map((previous?.squads || []).map(squad => [String(squad.id), squad]));
  for (const squad of next.squads) checkPublicSquadPosition(squad, oldSquads.get(String(squad.id)));
}

function checkClockEditor(reviewer) {
  if (!reviewer || state.user?.uid !== reviewer || !["master", "owner"].includes(state.profile?.role)) {
    throw new Error("Аккаунт мастера изменился. Откройте окно заново.");
  }
}

function checkClockEditRevision(current, expected) {
  if (JSON.stringify(current) === JSON.stringify(normalizeGameClock(expected))) return;
  const error = new Error("Игровое время изменилось в другой вкладке. Сверьте актуальные значения перед сохранением.");
  error.code = "game-clock-stale";
  error.current = current;
  throw error;
}

function applicationReviewSnapshot(application) {
  if (!application || typeof application !== "object") return null;
  function timestamp(value) {
    if (value == null) return null;
    if (Number.isSafeInteger(value.seconds) && Number.isInteger(value.nanoseconds)) {
      return ["timestamp", value.seconds, value.nanoseconds];
    }
    if (value instanceof Date) return ["date", value.getTime()];
    // Older applications may have no timestamps or use a plain scalar.
    return ["legacy", value];
  }
  function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
    }
    return value;
  }
  // Do not round Firestore timestamps to milliseconds. Include the actual
  // review contents as a fallback when historical timestamps are missing.
  const copy = { ...application };
  delete copy.id; // listApplications adds the Firestore document ID to the row.
  for (const name of ["submittedAt", "updatedAt", "reviewedAt"]) copy[name] = timestamp(copy[name]);
  return JSON.stringify(canonical(copy));
}

function checkApplicationReviewer(reviewer) {
  if (reviewer && state.user?.uid === reviewer && ["master", "owner"].includes(state.profile?.role)) return;
  const error = new Error("Аккаунт мастера изменился. Обновите список заявок и откройте решение заново.");
  error.code = "application-review-stale";
  throw error;
}

function checkApplicationReview(uid, current, expected) {
  if (current?.applicantUid === uid && ["pending", "approved"].includes(current.status) &&
      typeof expected === "string" && applicationReviewSnapshot(current) === expected) return;
  const error = new Error("Заявка изменилась или уже рассмотрена. Обновите список заявок, откройте её заново и проверьте новую версию перед решением.");
  error.code = "application-review-stale";
  throw error;
}

function withApplicationRoster(squad, application) {
  // A submitted application is private; publish only the roster's game fields.
  // Derive IDs from the squad and original slot so retries use the same IDs.
  const field = value => typeof value === "string" ? value.trim().slice(0, 100) : "";
  const entries = Array.isArray(application.members) ? application.members.slice(0, 8) : [];
  const mem = entries.flatMap((member, index) => {
    const n = field(member?.n);
    if (!n) return [];
    const spec = field(member?.spec);
    const callSign = field(member?.callSign ?? (index === 0 ? application.callSign : "")).slice(0, 80);
    return [{ id: `application-member-${squad.id}-${index + 1}`, n, ...(callSign ? { callSign } : {}), ...(spec ? { spec } : {}) }];
  });
  if (!mem.length) throw new Error("В заявке нет персонажей с именем. Уточните состав перед созданием отряда.");
  return {
    ...squad, mem,
    dossier: { ...squad.dossier, rosterManaged: true },
    r: { ...squad.r, f: mem.length }
  };
}

function newApplicationSquad(squad) {
  const { id, n, l, c, x, y } = squad;
  const name = String(n || "").trim();
  const leader = String(l || "").trim();
  if (!Number.isSafeInteger(id) || id < 1 || !name || name.length > 100 || !leader || leader.length > 100) {
    throw new Error("Проверьте название и имя главы отряда.");
  }
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || !/^#[0-9a-f]{6}$/i.test(c)) {
    throw new Error("Проверьте цвет и координаты отряда на карте.");
  }
  checkPublicSquadPosition(squad, null);
  const count = (value, fallback) => Number.isSafeInteger(value) && value >= 0 ? value : fallback;
  return {
    id, n: name, l: leader, c, x, y,
    r: {
      f: count(squad.r?.f, 1), food: count(squad.r?.food, 20), water: count(squad.r?.water, 20),
      ammo: count(squad.r?.ammo, 30), mats: count(squad.r?.mats, 10), meds: count(squad.r?.meds, 3)
    },
    b: {
      farm: count(squad.b?.farm, 0), well: count(squad.b?.well, 0),
      shop: count(squad.b?.shop, 0), wall: count(squad.b?.wall, 0)
    },
    mor: Math.min(100, count(squad.mor, 70)), lvl: Math.max(1, count(squad.lvl, 1)),
    set: Boolean(squad.set), territoryRadius: Math.max(60, Math.min(350, count(squad.territoryRadius, 145)))
  };
}

function publish() {
  state.ready = true;
  reconStore.sync();
  window.LLAuthState = { ...state };
  window.dispatchEvent(new CustomEvent("ll:auth-state", { detail: window.LLAuthState }));
}

function isUsableConfig(config) {
  return !!config && ["apiKey", "authDomain", "projectId", "appId"].every((key) =>
    typeof config[key] === "string" && config[key].trim() && !config[key].includes("REPLACE")
  );
}

async function ensurePlayerProfile(user) {
  const ref = doc(db, "users", user.uid);
  const existing = await getDoc(ref);
  if (!existing.exists()) {
    await setDoc(ref, {
      uid: user.uid,
      displayName: user.displayName || "Игрок",
      photoURL: user.photoURL || "",
      email: user.email || "",
      role: "player",
      status: "visitor",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  }
}

function clearListeners() {
  wallScope = null;
  wallGeneration++;
  reconStore.suspend();
  if (stopProfile) stopProfile();
  if (stopApplication) stopApplication();
  if (stopPosts) stopPosts();
  if (stopOrders) stopOrders();
  if (stopBroadcasts) stopBroadcasts();
  if (stopPrivateMarkers) stopPrivateMarkers();
  stopProfile = stopApplication = null;
  stopPosts = stopOrders = stopBroadcasts = stopPrivateMarkers = null;
  postEntries = orderEntries = broadcastEntries = privateMapMarkers = [];
  wallEntries = [];
  window.dispatchEvent(new CustomEvent("ll:wall-data", { detail: wallEntries }));
  window.dispatchEvent(new CustomEvent("ll:private-markers", { detail: privateMapMarkers }));
}

function dispatchWallEntries() {
  wallEntries = postEntries.concat(orderEntries, broadcastEntries);
  window.dispatchEvent(new CustomEvent("ll:wall-data", { detail: wallEntries }));
}

function startPrivateMarkerListener() {
  if (stopPrivateMarkers) stopPrivateMarkers();
  stopPrivateMarkers = null;
  privateMapMarkers = [];
  if (!db || !state.user) {
    window.dispatchEvent(new CustomEvent("ll:private-markers", { detail: privateMapMarkers }));
    return;
  }
  const master = ["master", "owner"].includes(state.profile?.role);
  const markerQuery = master
    ? query(collection(db, "privateMapMarkers"), limit(200))
    : query(collection(db, "privateMapMarkers"), where("visibleTo", "array-contains", state.user.uid), limit(200));
  stopPrivateMarkers = onSnapshot(markerQuery, (snap) => {
    privateMapMarkers = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    window.dispatchEvent(new CustomEvent("ll:private-markers", { detail: privateMapMarkers }));
  }, (error) => { state.error = error.message; publish(); });
}

function startWallListeners() {
  if (!db) return;
  const uid = state.user?.uid || null;
  const master = ["master", "owner"].includes(state.profile?.role);
  const scope = JSON.stringify([uid, master]);
  if (scope === wallScope) return;
  const hadScope = wallScope !== null;
  wallScope = scope;
  const generation = ++wallGeneration;
  const isCurrent = () => generation === wallGeneration;
  const onError = (error) => {
    if (!isCurrent()) return;
    state.error = error.message;
    publish();
  };
  if (stopPosts) stopPosts();
  if (stopOrders) stopOrders();
  if (stopBroadcasts) stopBroadcasts();
  stopPosts = stopOrders = stopBroadcasts = null;
  postEntries = orderEntries = broadcastEntries = [];
  if (hadScope) dispatchWallEntries();
  stopPosts = onSnapshot(query(collection(db, "posts"), orderBy("createdAt", "desc"), limit(100)), (snap) => {
    if (!isCurrent()) return;
    postEntries = snap.docs.map((d) => ({ id: d.id, cloud: true, kind: "post", ...d.data() }));
    dispatchWallEntries();
  }, onError);
  if (uid) {
    const orderQuery = master
      ? query(collection(db, "orders"), orderBy("createdAt", "desc"), limit(100))
      : query(collection(db, "orders"), where("authorUid", "==", uid), limit(100));
    stopOrders = onSnapshot(orderQuery, (snap) => {
      if (!isCurrent()) return;
      orderEntries = snap.docs.map((d) => ({ id: d.id, cloud: true, kind: "order", ...d.data() }));
      dispatchWallEntries();
    }, onError);
  }
  const broadcastQueries = master
    ? [query(collection(db, "broadcasts"), limit(101 + sectorCount))]
    : [query(collection(db, "broadcasts"), where("audience", "==", "all"), limit(100))];
  if (!master && uid) broadcastQueries.push(query(collection(db, "broadcasts"), where("visibleTo", "array-contains", uid), limit(100 + sectorCount)));
  const broadcastStreams = broadcastQueries.map(() => new Map());
  let reconFallbackTimer = null;
  let reconFallbackPulseStop = null;
  let reconFallbackStartupTimer = null;
  let reconFallbackStopped = false;
  let reconFallbackActive = false;
  let reconFallbackBusy = false;
  let reconFallbackAgain = false;
  const reconFallbackUid = uid;
  async function refreshReconFallback() {
    if (reconFallbackStopped || state.user?.uid !== reconFallbackUid || !getDocFromServer) return;
    if (reconFallbackBusy) {reconFallbackAgain = true; return;}
    reconFallbackBusy = true;
    clearTimeout(reconFallbackTimer);
    try {
      const docs = await readGrantedReconParents(reconSectorIds, (sectorId) =>
        getDocFromServer(doc(db, "broadcasts", "recon-v1-" + sectorId)));
      if (reconFallbackStopped || state.user?.uid !== reconFallbackUid) return;
      if (reconFallbackAgain) return; // A newer grant or revocation is already queued.
      reconStore.acceptShared({docs, metadata:{fromCache:false,hasPendingWrites:false}});
      if (state.error === "Missing or insufficient permissions.") {state.error = ""; publish();}
    } catch (error) {
      if (!reconFallbackStopped && state.user?.uid === reconFallbackUid) {
        reconStore.sharedFailure(error);
      }
    } finally {
      reconFallbackBusy = false;
      if (!reconFallbackStopped && state.user?.uid === reconFallbackUid) {
        if (reconFallbackAgain) {
          reconFallbackAgain = false;
          queueMicrotask(refreshReconFallback);
        } else {
          // The per-player signal handles normal changes immediately. This
          // slow check also repairs missed events after a connection outage.
          reconFallbackTimer = setTimeout(refreshReconFallback, 900000);
        }
      }
    }
  }
  function startReconFallback() {
    if (reconFallbackActive || !reconFallbackUid) return;
    reconFallbackActive = true;
    let lastPulse;
    const refreshOnStartup = () => {
      clearTimeout(reconFallbackStartupTimer);
      reconFallbackStartupTimer = null;
      void refreshReconFallback();
    };
    // The initial server snapshot normally starts the first scan. Do not wait
    // indefinitely if the signal listener is slow or cannot connect.
    reconFallbackStartupTimer = setTimeout(refreshOnStartup, 1000);
    reconFallbackPulseStop = onSnapshot(doc(db,"public","reconPulse_"+reconFallbackUid),
      {includeMetadataChanges:true}, snap => {
        if (reconFallbackStopped || snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
        const stamp = snap.data()?.updatedAt;
        const next = snap.exists() ? JSON.stringify([stamp?.seconds, stamp?.nanoseconds]) : null;
        if (next === lastPulse) return;
        const first = lastPulse === undefined;
        lastPulse = next;
        // A missing initial signal cannot supersede a scan already started by the timer.
        if (first && next === null && reconFallbackStartupTimer === null) return;
        refreshOnStartup();
      }, () => {
        if (reconFallbackStartupTimer !== null) refreshOnStartup();
      });
  }
  const broadcastStops = broadcastQueries.map((broadcastQuery, streamIndex) => onSnapshot(broadcastQuery, {includeMetadataChanges:true}, (snap) => {
    if (!isCurrent()) return;
    if (!master && streamIndex === 1) reconStore.acceptShared(snap);
    const rows = broadcastStreams[streamIndex];
    rows.clear();
    snap.docs.filter(d => !isReconRecord(d.id)).slice(0,100).forEach((d) => rows.set(d.id, { id: d.id, cloud: true, kind: "broadcast", ...d.data() }));
    broadcastEntries = Array.from(new Map(broadcastStreams.flatMap((stream) => Array.from(stream.entries()))).values());
    dispatchWallEntries();
  }, (error) => {
    if (!isCurrent()) return;
    if (!master && streamIndex === 1 && error.code === "permission-denied") {
      // The collection query no longer proves access; hide old sectors until
      // the direct-document fallback confirms the current grants.
      reconStore.sharedFailure(error, false);
      startReconFallback();
      return;
    }
    if (!master && streamIndex === 1) reconStore.sharedFailure(error);
    state.error = error.message; publish();
  }));
  stopBroadcasts = () => {
    reconFallbackStopped = true;
    clearTimeout(reconFallbackTimer);
    clearTimeout(reconFallbackStartupTimer);
    reconFallbackStartupTimer = null;
    reconFallbackPulseStop?.();
    broadcastStops.forEach((stop) => stop());
  };
}

const api = {
  get state() { return { ...state }; },
  async signIn() {
    if (!auth) throw new Error("Google-вход ещё не подключён: сначала нужен Firebase-проект.");
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    try {
      const credential = await signInWithPopup(auth, provider);
      return credential.user;
    }
    catch (error) {
      if (error.code === "auth/operation-not-supported-in-this-environment") {
        await signInWithRedirect(auth, provider);
        return null;
      }
      throw error;
    }
  },
  async signOut() { if (auth) await signOut(auth); },
  async saveGameClockStep(value, unit, fallback) {
    if (!db || !["master", "owner"].includes(state.profile?.role)) throw new Error("Настраивать игровое время может только мастер.");
    const advanceUnit = unit === "months" ? "months" : "days";
    const max = advanceUnit === "months" ? 12 : 366;
    const advanceValue = Number(value);
    if (!Number.isInteger(advanceValue) || advanceValue < 1 || advanceValue > max) {
      throw new Error(advanceUnit === "months" ? "Укажите от 1 до 12 месяцев." : "Укажите от 1 до 366 дней.");
    }
    const reviewer = state.user?.uid, ref = doc(db, "public", "gameClock");
    return runTransaction(db, async (transaction) => {
      const snap = await transaction.get(ref);
      checkClockEditor(reviewer);
      const current = normalizeGameClock(snap.exists() ? snap.data() : fallback || DEFAULT_GAME_CLOCK);
      checkClockEditRevision(current, fallback);
      const next = { ...current, advanceValue, advanceUnit, revision: nextClockRevision(current) };
      transaction.set(ref, { ...next, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
      return next;
    });
  },
  async saveGameDate(year, month, day, fallback) {
    if (!db || !["master", "owner"].includes(state.profile?.role)) throw new Error("Менять игровую дату может только мастер.");
    const gameYear = Number(year);
    const gameMonth = Number(month);
    const gameDay = Number(day);
    if (!Number.isInteger(gameYear) || gameYear < 1 || gameYear > 9999) throw new Error("Укажите год от 1 до 9999.");
    if (!Number.isInteger(gameMonth) || gameMonth < 1 || gameMonth > 12) throw new Error("Выберите месяц от января до декабря.");
    const maxDay = daysInMonth(gameYear, gameMonth);
    if (!Number.isInteger(gameDay) || gameDay < 1 || gameDay > maxDay) throw new Error(`В этом месяце должно быть от 1 до ${maxDay} дней.`);
    const reviewer = state.user?.uid, ref = doc(db, "public", "gameClock");
    return runTransaction(db, async (transaction) => {
      const snap = await transaction.get(ref);
      checkClockEditor(reviewer);
      const current = normalizeGameClock(snap.exists() ? snap.data() : fallback || DEFAULT_GAME_CLOCK);
      checkClockEditRevision(current, fallback);
      const next = { ...current, year: gameYear, month: gameMonth, day: gameDay, revision: nextClockRevision(current) };
      transaction.set(ref, { ...next, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
      return next;
    });
  },
  async saveWorld(world) {
    if (!db || !["master", "owner"].includes(state.profile?.role)) throw new Error("Публиковать отряды и карту может только мастер.");
    const ref = doc(db, "public", "world"), next = worldDocument(world);
    await runTransaction(db, async tx => {
      const current = await tx.get(ref);
      checkPublicGeometry(next, current.data());
      tx.set(ref, next);
    });
  },
  async publishWorldMap(map, expectedBase) {
    if (!db || !state.user || !["master", "owner"].includes(state.profile?.role)) throw new Error("Общую карту может публиковать только мастер.");
    const ref = doc(db, "public", "world"), expected = comparablePublicMap(expectedBase);
    await runTransaction(db, async tx => {
      const snapshot = await tx.get(ref);
      if (!snapshot.exists()) throw new Error("Общая карта ещё не создана. Сначала опубликуйте первую версию.");
      const current = snapshot.data();
      const currentMap = typeof current.mapJson === "string" ? JSON.parse(current.mapJson) : current.map;
      if (comparablePublicMap(currentMap) !== expected) throw new Error("Общая карта изменилась в другом окне. Черновик сохранён. Дождитесь синхронизации и проверьте изменения перед повторной публикацией.");
      const next = worldDocument({ squads: current.squads, map });
      checkPublicGeometry(next, current);
      // Never publish squads or other world fields from this editor's browser state.
      tx.update(ref, { mapJson: next.mapJson, updatedBy: next.updatedBy, updatedAt: next.updatedAt });
    });
  },
  async uploadCharacterPortrait(file) {
    if (!db || !state.user || !["master", "owner"].includes(state.profile?.role)) throw new Error("Добавлять портрет может только мастер.");
    if (!file || !["image/webp", "image/jpeg", "image/png"].includes(file.type) || !file.size || file.size > 120000) throw new Error("Не удалось подготовить фотографию для загрузки.");
    const image = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Не удалось прочитать фотографию."));
      reader.readAsDataURL(file);
    });
    const id = "portrait_" + doc(collection(db, "public")).id;
    await setDoc(doc(db, "public", id), { kind: "characterPortrait", image, uploadedBy: state.user.uid, createdAt: serverTimestamp() });
    return { id };
  },
  async readCharacterPortrait(id) {
    if (!db || !/^portrait_[a-zA-Z0-9]{10,40}$/.test(String(id))) throw new Error("Портрет недоступен.");
    const snap = await getDoc(doc(db, "public", id));
    const value = snap.exists() ? snap.data() : null;
    const match = value?.kind === "characterPortrait" && typeof value.image === "string" && value.image.length <= 180000 && value.image.match(/^data:(image\/(?:webp|jpeg|png));base64,([a-zA-Z0-9+/=]+)$/);
    if (!match) throw new Error("Портрет недоступен.");
    const bytes = Uint8Array.from(atob(match[2]), character => character.charCodeAt(0));
    return new Blob([bytes], { type: match[1] });
  },
  async deleteCharacterPortrait(id) {
    if (!db || !state.user || !["master", "owner"].includes(state.profile?.role) || !/^portrait_[a-zA-Z0-9]{10,40}$/.test(String(id))) return false;
    const worldRef = doc(db, "public", "world"), portraitRef = doc(db, "public", id);
    return runTransaction(db, async transaction => {
      const hasPortrait = squads => squads.some(squad =>
        Array.isArray(squad?.mem) && squad.mem.some(member => member?.dossier?.portrait?.id === id));
      const world = await transaction.get(worldRef);
      if (world.exists()) {
        const squads = world.data().squads;
        if (!Array.isArray(squads) || hasPortrait(squads)) return false;
      }

      // Restoring a turn reuses its portrait IDs. Read the archive and the
      // current world in the same transaction so a concurrent save or restore
      // cannot make a referenced portrait look unused.
      const index = await transaction.get(doc(db, "public", "turnSaves"));
      const entries = index.exists() ? index.data().entries : [];
      if (!Array.isArray(entries) || entries.some(entry =>
        typeof entry?.id !== "string" || !/^turnSave_[a-zA-Z0-9-]+$/.test(entry.id))) return false;
      const saveIds = new Set(["turnUndo", ...entries.map(entry => entry.id)]);
      for (const saveId of saveIds) {
        const snapshot = await transaction.get(doc(db, "public", saveId));
        if (!snapshot.exists()) continue;
        const squads = snapshot.data().before?.squads;
        if (!Array.isArray(squads) || hasPortrait(squads)) return false;
      }
      transaction.delete(portraitRef);
      return true;
    });
  },
  watchRules(callback, onError) {
    if (!db) throw new Error("Общая база ещё подключается.");
    return onSnapshot(doc(db,"public","gameRules"), snap => callback(snap.exists() ? snap.data().sections : null), onError);
  },
  async saveRules(sections, expected) {
    if (!db || !state.user || !["master","owner"].includes(state.profile?.role)) throw new Error("Правила изменяет только мастер.");
    if (!Array.isArray(sections) || !sections.length || sections.length>100 || sections.some(r => !Array.isArray(r) || r.length!==2 || r.some(v => typeof v!=="string")) || new Blob([JSON.stringify(sections)]).size>500000) throw new Error("Неверный формат или слишком большой объём правил.");
    const ref=doc(db,"public","gameRules"), author=state.user.uid;
    return runTransaction(db, async tx => {
      const snap=await tx.get(ref);
      if (state.user?.uid !== author || !["master","owner"].includes(state.profile?.role)) throw new Error("Сеанс мастера изменился. Правила не сохранены.");
      const current=snap.exists()?snap.data().sections.map(r=>[r.title,r.text]):null;
      if(JSON.stringify(current)!==JSON.stringify(expected))throw new Error("Правила уже изменил другой мастер. Ваш черновик не перезаписал общую версию.");
      tx.set(ref,{sections:sections.map(r=>({title:r[0],text:r[1]})),updatedBy:author,updatedAt:serverTimestamp()});
    });
  },
  async uploadRuleMedia(file) {
    const author = state.user?.uid;
    const sameMaster = () => state.user?.uid === author && ["master", "owner"].includes(state.profile?.role);
    const checkMaster = () => {
      if (!sameMaster()) throw new Error("Сеанс мастера изменился. Откройте редактор заново.");
    };
    if (!db || !author || !sameMaster()) throw new Error("Вложения правил добавляет мастер.");
    if (!/^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm|ogg|quicktime)|audio\/(mpeg|mp3|mp4|ogg|wav|x-wav|webm|aac|flac))$/.test(file?.type) ||
        !file.size || file.size > 12 * 1024 * 1024) throw new Error("Выберите медиафайл до 12 МБ.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    checkMaster();
    let raw = "";
    for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const data = btoa(raw), id = "rulemedia" + doc(collection(db, "public")).id;
    const chunkSize = 400000, count = Math.ceil(data.length / chunkSize);
    const attempted = [];
    async function write(ref, value) {
      checkMaster();
      attempted.push(ref);
      await setDoc(ref, value);
    }
    try {
      for (let i = 0; i < count; i++) {
        await write(doc(db, "public", id + "chunk" + i), { data: data.slice(i * chunkSize, (i + 1) * chunkSize) });
      }
      await write(doc(db, "public", id), { kind: "ruleMedia", mime: file.type, count, ready: true });
      checkMaster();
      return { id, mime: file.type, name: String(file.name || "Вложение").slice(0, 160) };
    } catch (error) {
      // Only remove this upload's new documents, never existing attachments.
      // Cleanup is best effort: the connection or master session may be gone.
      if (sameMaster()) await Promise.allSettled(attempted.map(ref => deleteDoc(ref)));
      throw error;
    }
  },
  async manageSquad(input, expected, create = false, expectedReview) {
    if (!db || !state.user || !["master","owner"].includes(state.profile?.role)) throw new Error("Управлять отрядами может только мастер.");
    const n=String(input?.n||"").trim(),l=String(input?.l||"").trim(),c=String(input?.c||""),id=input?.id;
    if (!n || n.length>100 || l.length>100 || !/^#[0-9a-f]{6}$/i.test(c) || !id || String(id).length>100) throw new Error("Укажите название и корректный цвет отряда.");
    for(const [key,min,max] of [["x",-10000,10000],["y",-10000,10000],["territoryRadius",1,10000],["lvl",1,1000]]) if(!Number.isFinite(input[key])||input[key]<min||input[key]>max)throw new Error("Проверьте координаты, радиус и уровень отряда.");
    const nextOwner=String(input.playerUid||"");
    const oldOwner=String(expected?.ownerUid||""),master=state.user.uid;
    if(nextOwner && nextOwner!==oldOwner){const users=await getDocs(collection(db,"users"));const user=users.docs.find(d=>d.id===nextOwner);if(!user||!["player","master","owner"].includes(user.data().role))throw new Error("Выберите аккаунт игрока.");}
    const ref=doc(db,"public","world");
    return runTransaction(db,async tx=>{
      const snap=await tx.get(ref),world=snap.exists()?snap.data():null;if(!Array.isArray(world?.squads))throw new Error("Сначала опубликуйте общую карту в панели мастера.");
      const squads=world.squads.slice(),index=squads.findIndex(s=>String(s.id)===String(id));
      if(create&&index>=0)throw new Error("Этот отряд уже существует. Закройте форму и повторите создание.");
      if(!create&&index<0)throw new Error("Отряд больше не существует.");
      const current=create?null:squads[index],fields=["n","l","c","x","y","territoryRadius","set","lvl","ownerUid"];
      checkPublicSquadPosition(input,current);
      if(current&&fields.some(k=>(current[k]??null)!==(expected?.[k]??null)))throw new Error("Настройки уже изменил другой мастер. Откройте форму заново.");
      if(nextOwner&&squads.some(s=>String(s.id)!==String(id)&&s.ownerUid===nextOwner))throw new Error("У этого игрока уже есть отряд.");
      let app=null,appRef=null;
      if(nextOwner&&nextOwner!==oldOwner){
        appRef=doc(db,"applications",nextOwner);
        app=(await tx.get(appRef)).data();
        checkApplicationReview(nextOwner,app,expectedReview);
      }
      checkApplicationReviewer(master);
      let updated={...(current||{id,reg:"approved",mem:[],dossier:{rosterManaged:true},r:{f:0,food:0,water:0,ammo:0,mats:0,meds:0},b:{},mor:70}),n,l,c,x:input.x,y:input.y,territoryRadius:input.territoryRadius,set:!!input.set,lvl:Math.floor(input.lvl),statsRevision:Number(current?.statsRevision||0)+1,npc:nextOwner?0:1};
      if(create&&app)updated=withApplicationRoster(updated,app);
      if(nextOwner)updated.ownerUid=nextOwner;else delete updated.ownerUid;
      if(create)squads.push(updated);else squads[index]=updated;
      if(new Blob([JSON.stringify({...world,squads})]).size>850000)throw new Error("Общая база заполнена. Сократите старые описания.");
      tx.update(ref,{squads,squadOwners:squadOwners(squads),updatedBy:master,updatedAt:serverTimestamp()});
      if(oldOwner&&oldOwner!==nextOwner){const other=squads.find(s=>s.ownerUid===oldOwner);tx.update(doc(db,"users",oldOwner),{status:other?"active":"visitor",squadId:other?String(other.id):"",updatedBy:master,updatedAt:serverTimestamp()});}
      if(app){tx.update(appRef,{status:"approved",decisionReason:"",reviewedBy:master,reviewedAt:serverTimestamp(),updatedAt:serverTimestamp()});tx.update(doc(db,"users",nextOwner),{status:"active",squadId:String(id),updatedBy:master,updatedAt:serverTimestamp()});}
      return updated;
    });
  },
  async setSquadTerritoryVisible(squadId, visible, expectedVisible) {
    const master = state.user?.uid;
    checkClockEditor(master);
    if (!db || squadId == null || typeof visible !== "boolean" || typeof expectedVisible !== "boolean") {
      throw new Error("Выберите отряд и действие с его территорией.");
    }
    const ref = doc(db, "public", "world");
    return runTransaction(db, async tx => {
      const current = await tx.get(ref);
      checkClockEditor(master);
      const world = current.exists() ? current.data() : null;
      if (!Array.isArray(world?.squads) || typeof world.mapJson !== "string") throw new Error("Не удалось загрузить общую карту.");
      const matches = world.squads.filter(s => s?.id != null && String(s.id) === String(squadId));
      if (matches.length !== 1) throw new Error("Отряд больше не существует или его номер не уникален.");
      const squad = matches[0], currentlyVisible = squad.territoryHidden !== true;
      if (currentlyVisible !== expectedVisible) throw new Error("Видимость территории уже изменили. Обновите карту и попробуйте снова.");
      if (visible === currentlyVisible) return { squads: world.squads, mapJson: world.mapJson };
      const updated = { ...squad, statsRevision: Number(squad.statsRevision || 0) + 1 };
      if (visible) delete updated.territoryHidden; else updated.territoryHidden = true;
      const squads = world.squads.map(s => s === squad ? updated : s);
      tx.update(ref, { squads, updatedBy: master, updatedAt: serverTimestamp() });
      return { squads, mapJson: world.mapJson };
    });
  },
  async deleteSquad(squadId, expected) {
    const master = state.user?.uid;
    checkClockEditor(master);
    if (!db || !expected || expected.id == null || String(expected.id) !== String(squadId)) {
      throw new Error("Сначала откройте настройки нужного отряда.");
    }
    const saveId = "turnSave_" + crypto.randomUUID();
    const worldRef = doc(db, "public", "world"), clockRef = doc(db, "public", "gameClock");
    const indexRef = doc(db, "public", "turnSaves");
    const stable = value => Array.isArray(value) ? value.map(stable) :
      value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map(key => [key,stable(value[key])])) : value;
    return runTransaction(db, async tx => {
      const current = await tx.get(worldRef), clock = await tx.get(clockRef), index = await tx.get(indexRef);
      checkClockEditor(master);
      const world = current.exists() ? current.data() : null;
      if (!Array.isArray(world?.squads) || typeof world.mapJson !== "string") throw new Error("Не удалось загрузить общую карту.");
      const matches = world.squads.filter(s => s?.id != null && String(s.id) === String(squadId));
      if (matches.length !== 1) throw new Error("Отряд уже удалён или его номер не уникален.");
      const squad = matches[0];
      if (JSON.stringify(stable(squad)) !== JSON.stringify(stable(expected))) {
        throw new Error("Отряд изменился. Откройте настройки заново и проверьте данные перед удалением.");
      }
      if (!clock.exists()) throw new Error("Задайте общую игровую дату в профиле, чтобы создать сохранение перед удалением.");
      const map = JSON.parse(world.mapJson);
      if (!map || !Array.isArray(map.zones)) throw new Error("Не удалось прочитать территории на общей карте.");
      const squads = world.squads.filter(s => s !== squad);
      const zones = map.zones.filter(z => !(z?.t === "terr" && z.squadId != null && String(z.squadId) === String(squadId)));
      const mapJson = zones.length === map.zones.length ? world.mapJson : JSON.stringify({ ...map, zones });
      writeTurnSave(tx, index.exists() ? index.data() : {}, world, clock.data(), "squad-delete", saveId);
      tx.update(worldRef, { squads, squadOwners: squadOwners(squads), mapJson, updatedBy: master, updatedAt: serverTimestamp() });
      if (squad.ownerUid) {
        const other = squads.find(s => s?.ownerUid === squad.ownerUid);
        tx.update(doc(db, "users", squad.ownerUid), {
          status: other ? "active" : "visitor", squadId: other ? String(other.id) : "", updatedBy: master, updatedAt: serverTimestamp()
        });
      }
      return { squads, mapJson };
    });
  },
  async updateSquadDossier(squadId, patch, expected) {
    if (!db || !state.user || !["master", "owner"].includes(state.profile?.role)) throw new Error("Изменять статистику может только мастер.");
    const reviewer = state.user.uid;
    const keys = Object.keys(patch || {});
    if (!keys.length || keys.some(key => !["dossier", "mem", "mor", "r"].includes(key))) throw new Error("Неизвестные поля статистики.");
    if (patch.mem !== undefined && (!Array.isArray(patch.mem) || patch.mem.length > 100)) throw new Error("В составе может быть не больше 100 участников.");
    if (patch.mem?.some(member => !member || typeof member !== "object" || Array.isArray(member))) throw new Error("Неверный формат состава.");
    for (const key of ["dossier", "r"]) if (patch[key] !== undefined && (!patch[key] || typeof patch[key] !== "object" || Array.isArray(patch[key]))) throw new Error("Неверный формат данных.");
    if (patch.mor !== undefined && patch.mor !== null && (!Number.isFinite(patch.mor) || patch.mor < -1000000 || patch.mor > 100)) throw new Error("Проверьте значение морали (от −1000000 до 100).");
    const clean = JSON.parse(JSON.stringify(patch));
    if (new Blob([JSON.stringify(clean)]).size > 200000) throw new Error("Слишком много данных в записи. Сократите описания.");
    const stable = value => value == null ? "null" : Array.isArray(value) ? "[" + value.map(stable).join(",") + "]" : typeof value === "object" ? "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + stable(value[key])).join(",") + "}" : JSON.stringify(value);
    const ref = doc(db, "public", "world");
    return runTransaction(db, async transaction => {
      const snap = await transaction.get(ref);
      if (state.user?.uid !== reviewer || !["master", "owner"].includes(state.profile?.role)) throw new Error("Аккаунт мастера изменился. Откройте карточку заново.");
      if (!snap.exists()) throw new Error("Общая карта ещё не опубликована.");
      const world = snap.data(), squads = Array.isArray(world.squads) ? world.squads.slice() : [];
      const index = squads.findIndex(squad => String(squad?.id) === String(squadId));
      if (index < 0) throw new Error("Отряд удалён или больше недоступен.");
      const current = squads[index];
      if (keys.some(key => stable(current[key]) !== stable(expected?.[key]))) throw new Error("Эти данные уже изменил другой мастер. Закройте форму и откройте её заново.");
      const updated = { ...current, ...clean, statsRevision: Number(current.statsRevision || 0) + 1 };
      if (clean.mem !== undefined) {
        const previous = Array.isArray(current.mem) ? current.mem.filter(member => member && typeof member === "object" && !Array.isArray(member)) : [];
        const oldLeader = previous[0], newLeader = clean.mem[0];
        const name = member => String(member?.n || "").trim();
        const previousLabel = String(current.l || "").trim();
        updated.dossier = { ...(updated.dossier || {}), rosterManaged: true };
        updated.r = { ...(updated.r || {}), f: clean.mem.length };

        // The first roster entry is the leader. Keep a custom call sign
        // during edits to the same leader, but not after succession.
        if (oldLeader) {
          // The dialog identifies a deliberate first-slot deletion even
          // when two legacy entries without IDs have identical fields.
          const firstRemoved = expected?.removedLeader === true && stable(previous.slice(1)) === stable(clean.mem);
          const sameLeader = !firstRemoved && newLeader && (oldLeader.id != null
            ? String(oldLeader.id) === String(newLeader.id)
            : previous.length === clean.mem.length || stable(oldLeader) === stable(newLeader));
          if (!sameLeader || (name(oldLeader) !== name(newLeader) && previousLabel === name(oldLeader))) {
            updated.l = name(newLeader);
          }
        } else if (newLeader && !previousLabel) {
          updated.l = name(newLeader);
        }
      }
      squads[index] = updated;
      if (new Blob([JSON.stringify({ ...world, squads })]).size > 850000) throw new Error("Общая база заполнена. Сократите описания или старые записи.");
      transaction.update(ref, { squads, updatedBy: reviewer, updatedAt: serverTimestamp() });
      return updated;
    });
  },
  async initializeWorld(world) {
    if (!db || state.profile?.role !== "owner") throw new Error("Первую общую версию может опубликовать только создатель проекта.");
    const ref = doc(db, "public", "world");
    const payload = worldDocument(world);
    const created = await runTransaction(db, async (transaction) => {
      const snap = await transaction.get(ref);
      if (snap.exists()) return false;
      checkPublicGeometry(payload, null);
      transaction.set(ref, payload);
      return true;
    });
    if (!created) throw new Error("Общая версия уже создана другим мастером. Обновите страницу и продолжайте от неё.");
  },
  async advanceGameClock(fallback) {
    if (!db || !["master", "owner"].includes(state.profile?.role)) throw new Error("Менять игровой ход может только мастер.");
    const ref = doc(db, "public", "gameClock");
    const saveId = "turnSave_" + crypto.randomUUID();
    return runTransaction(db, async (transaction) => {
      const snap = await transaction.get(ref);
      const worldRef=doc(db,"public","world"),undoRef=doc(db,"public","turnUndo"),worldSnap=await transaction.get(worldRef);
      const saves = await transaction.get(doc(db,"public","turnSaves"));
      const current = normalizeGameClock(snap.exists() ? snap.data() : fallback || DEFAULT_GAME_CLOCK);
      const expected = normalizeGameClock(fallback);
      // A restore can return to the very same displayed turn and date.
      if (JSON.stringify(current) !== JSON.stringify(expected)) throw new Error("Игровой ход или дата уже изменились. Обновите страницу и проверьте текущий ход.");
      if(!worldSnap.exists()||!window.LLEconomy)throw new Error("Дождитесь загрузки общей карты и экономики.");
      const world=worldSnap.data(),squads=window.LLEconomy.advance(world.squads),before={squads:world.squads,mapJson:world.mapJson,version:world.version||1};
      const next = { ...advanceCalendar(current), revision: nextClockRevision(current) };
      const afterHash=await turnStateHash(squads,world.mapJson,next);
      if(new Blob([JSON.stringify({squads,mapJson:world.mapJson})]).size>850000)throw new Error("Общая база заполнена.");
      writeTurnSave(transaction,saves.exists()?saves.data():{},world,current,"turn",saveId);
      transaction.set(undoRef,{before,clock:current,afterHash,createdBy:state.user.uid,createdAt:serverTimestamp()});
      transaction.update(worldRef,{squads,updatedBy:state.user.uid,updatedAt:serverTimestamp()});
      transaction.set(ref, { ...next, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
      return {clock:next,squads};
    });
  },
  async listTurnSaves() {
    if (!db || !["master", "owner"].includes(state.profile?.role)) throw new Error("Сохранения доступны только мастеру.");
    const reviewer = state.user?.uid;
    return runTransaction(db, async tx => {
      const index = await tx.get(doc(db,"public","turnSaves"));
      const world = await tx.get(doc(db,"public","world"));
      const clock = await tx.get(doc(db,"public","gameClock"));
      const undo = await tx.get(doc(db,"public","turnUndo"));
      checkClockEditor(reviewer);
      if (!world.exists() || !clock.exists()) throw new Error("Дождитесь загрузки общей карты и даты.");
      const entries = index.exists() && Array.isArray(index.data().entries) ? index.data().entries : [];
      if (!entries.length && undo.exists()) entries.push(turnSaveMeta("turnUndo",undo.data().clock,"legacy"));
      const current = normalizeGameClock(clock.data());
      const expectedHash = await turnStateHash(world.data().squads,world.data().mapJson,current);
      checkClockEditor(reviewer);
      return { entries: entries.slice().reverse(), current, expectedHash };
    });
  },
  async restoreTurnSave(id, expectedHash) {
    if (!db || !["master", "owner"].includes(state.profile?.role)) throw new Error("Восстановление доступно только мастеру.");
    if (typeof id !== "string" || !/^(turnSave_[a-zA-Z0-9-]+|turnUndo)$/.test(id)) throw new Error("Выберите сохранение из списка.");
    const safetyId = "turnSave_" + crypto.randomUUID();
    const reviewer = state.user?.uid;
    return runTransaction(db, async tx => {
      const worldRef=doc(db,"public","world"),clockRef=doc(db,"public","gameClock");
      const index=await tx.get(doc(db,"public","turnSaves"));
      const world=await tx.get(worldRef),clock=await tx.get(clockRef),saved=await tx.get(doc(db,"public",id));
      const manifest=index.exists()?index.data():{};
      if (!saved.exists() || (id!=="turnUndo" && !(manifest.entries||[]).some(e=>e.id===id))) throw new Error("Это сохранение уже недоступно. Обновите список.");
      if (!world.exists() || !clock.exists()) throw new Error("Не удалось прочитать текущее состояние.");
      const current = normalizeGameClock(clock.data());
      if (await turnStateHash(world.data().squads,world.data().mapJson,current) !== expectedHash) throw new Error("Пока было открыто окно, данные изменились. Обновите список и подтвердите восстановление ещё раз.");
      checkClockEditor(reviewer);
      const value=saved.data();
      if (!value.clock) throw new Error("Сохранение повреждено.");
      const restoredWorld = restoredTurnWorld(value.before, world.data());
      writeTurnSave(tx,manifest,world.data(),current,"restore",safetyId);
      const restored = { ...normalizeGameClock(value.clock), revision: nextClockRevision(current) };
      tx.update(worldRef,{...restoredWorld,squadOwners:squadOwners(restoredWorld.squads),updatedBy:state.user.uid,updatedAt:serverTimestamp()});
      tx.set(clockRef,{...restored,updatedBy:state.user.uid,updatedAt:serverTimestamp()});
      tx.delete(doc(db,"public","turnUndo"));
      return {clock:restored,squads:restoredWorld.squads,mapJson:restoredWorld.mapJson};
    });
  },
  async resetTurnNumber(expectedHash) {
    if (!db || !["master", "owner"].includes(state.profile?.role)) throw new Error("Сброс хода доступен только мастеру.");
    const safetyId = "turnSave_" + crypto.randomUUID();
    const reviewer = state.user?.uid;
    return runTransaction(db, async tx => {
      const worldRef = doc(db, "public", "world");
      const clockRef = doc(db, "public", "gameClock");
      const indexRef = doc(db, "public", "turnSaves");
      const world = await tx.get(worldRef);
      const clock = await tx.get(clockRef);
      const index = await tx.get(indexRef);
      if (!world.exists() || !clock.exists()) throw new Error("Дождитесь загрузки общей карты и даты.");
      const current = normalizeGameClock(clock.data());
      const hash = await turnStateHash(world.data().squads, world.data().mapJson, current);
      if (hash !== expectedHash) throw new Error("Ход или данные изменились. Обновите список и повторите.");
      checkClockEditor(reviewer);
      if (current.turn === 1) return current;
      writeTurnSave(tx, index.exists() ? index.data() : {}, world.data(), current, "reset", safetyId);
      const first = { ...current, turn: 1, revision: nextClockRevision(current) };
      tx.set(clockRef, { ...first, updatedBy: state.user.uid, updatedAt: serverTimestamp() });
      tx.delete(doc(db, "public", "turnUndo"));
      return first;
    });
  },
  async rollbackGameTurn() {
    if(!db||!["master","owner"].includes(state.profile?.role))throw new Error("Откат доступен только мастеру.");
    return runTransaction(db,async tx=>{
      const worldRef=doc(db,"public","world"),clockRef=doc(db,"public","gameClock"),undoRef=doc(db,"public","turnUndo");
      const world=await tx.get(worldRef),clock=await tx.get(clockRef),undo=await tx.get(undoRef);
      if(!world.exists()||!clock.exists()||!undo.exists())throw new Error("Нет снимка для отката. Снимки создаются при смене хода начиная с этого обновления.");
      const saved=undo.data(), current=normalizeGameClock(clock.data());
      if(await turnStateHash(world.data().squads,world.data().mapJson,current)!==saved.afterHash)throw new Error("После смены хода уже изменены отряды, карта или дата. Откат остановлен, чтобы не потерять эти изменения. Используйте резервную копию.");
      if (!saved.clock) throw new Error("Сохранение повреждено.");
      const restoredWorld = restoredTurnWorld(saved.before, world.data());
      const restored = { ...normalizeGameClock(saved.clock), revision: nextClockRevision(current) };
      tx.update(worldRef,{...restoredWorld,squadOwners:squadOwners(restoredWorld.squads),updatedBy:state.user.uid,updatedAt:serverTimestamp()});
      tx.set(clockRef,{...restored,updatedBy:state.user.uid,updatedAt:serverTimestamp()});tx.delete(undoRef);
      return {clock:restored,squads:restoredWorld.squads};
    });
  },
  async submitApplication(application) {
    const user = state.user;
    if (!user || !db) throw new Error("Сначала войдите через Google.");
    if (!["player", "master", "owner"].includes(state.profile?.role)) {
      throw new Error("Не удалось подтвердить роль аккаунта.");
    }
    const field = (value, maxLength) => String(value ?? "").trim().slice(0, maxLength);
    const name = field(application.name, 80);
    const entries = application.members;
    if (!name) throw new Error("Укажите название отряда.");
    if (!Array.isArray(entries) || entries.length < 1 || entries.length > 8) {
      throw new Error("Укажите главу отряда и до семи бойцов.");
    }
    const members = entries.map((member, index) => {
      const n = field(member?.n, 100);
      const bio = field(member?.bio, 2000);
      if (!n || !bio) throw new Error(index === 0
        ? "Укажите имя и описание персонажа, за которого будете играть."
        : `Укажите имя и описание бойца №${index}.`);
      const age = Number(member?.age || 0);
      if (!Number.isInteger(age) || age < 0 || age > 130) throw new Error("Укажите возраст от 1 до 130 лет или оставьте поле пустым.");
      const callSign = field(member?.callSign ?? (index === 0 ? application.callSign : ""), 80);
      return { n, callSign, bio, age, sex: field(member?.sex, 40), spec: field(member?.spec, 100), inv: field(member?.inv, 2000) };
    });
    const appRef = doc(db, "applications", user.uid);
    // Re-read both records on every retry, including concurrent submissions
    // in other tabs and assignments made while the form was open.
    await runTransaction(db, async tx => {
      const current = (await tx.get(appRef)).data();
      if (current?.status === "pending") throw new Error("Ваша заявка уже на рассмотрении.");
      const world = (await tx.get(doc(db, "public", "world"))).data();
      if (world && !Array.isArray(world.squads)) throw new Error("Не удалось проверить отряды. Обновите страницу.");
      if (world?.squads.some(s => s?.ownerUid === user.uid)) throw new Error("За вами уже закреплён отряд.");
      if (state.user?.uid !== user.uid) throw new Error("Аккаунт изменился. Откройте регистрацию заново.");
      tx.set(appRef, {
        applicantUid: user.uid, submittedBy: user.uid, squadName: name, callSign: members[0].callSign, members,
        status: "pending", decisionReason: "", submittedAt: serverTimestamp(), updatedAt: serverTimestamp()
      });
    });
  },
  wallEntries() { return wallEntries.slice().sort((a, b) => {
    const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
    const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
    return tb - ta;
  }); },
  async createWallEntry(text, imageUrl = "") {
    const user = state.user;
    if (!user || !db) throw new Error("Сначала войдите через Google.");
    const body = String(text || "").trim();
    if (!body) throw new Error("Напишите текст.");
    if (["master", "owner"].includes(state.profile?.role)) {
      await setDoc(doc(collection(db, "posts")), {
        authorUid: user.uid, authorName: "Мастер проекта", text: body, imageUrl: imageUrl || "",
        status: "Событие", createdAt: serverTimestamp(), updatedAt: serverTimestamp()
      });
      return;
    }
    if (state.profile?.role !== "player" || state.profile?.status !== "active") {
      throw new Error("Игровые действия откроются после одобрения заявки мастером.");
    }
    if (body.length > 24000) throw new Error("Максимум 24 000 символов вместе с оформлением приказа.");
    const squad = sharedSquads.find((item) => item && item.ownerUid === user.uid && String(item.id) === String(state.profile.squadId))
      || sharedSquads.find((item) => item && item.ownerUid === user.uid);
    await setDoc(doc(collection(db, "orders")), {
      // The existing rules use this order field as another author UID. The assigned squad ID lives in the profile.
      authorUid: user.uid, authorName: squad?.l || state.application?.callSign || "Игрок", squadId: user.uid,
      squadName: squad?.n || state.application?.squadName || "Отряд", text: body, imageUrl: imageUrl || "",
      status: "Ожидает вердикта", createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    });
  },
  async uploadArticleMedia(file, readerUid = "") {
    if (!db || !state.user || !(["master", "owner"].includes(state.profile?.role) || state.profile?.status === "active")) {
      throw new Error("Загрузка доступна после назначения отряда.");
    }
    const mime = String(file.type || "").toLowerCase();
    if (!/^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm|ogg|quicktime)|audio\/(mpeg|mp3|mp4|ogg|wav|x-wav|webm|aac|flac))$/.test(mime)) {
      throw new Error("Выберите фотографию, GIF, видео MP4/WebM или аудиофайл.");
    }
    if (!file.size || file.size > 12 * 1024 * 1024) throw new Error("Размер одного вложения — до 12 МБ.");
    const ownerUid = state.user.uid;
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = () => reject(new Error("Не удалось прочитать файл."));
      reader.readAsDataURL(file);
    });
    if (state.user?.uid !== ownerUid) throw new Error("Аккаунт изменился. Откройте редактор заново.");
    if (readerUid && !["master", "owner"].includes(state.profile?.role)) throw new Error("Назначать получателя вложения может только мастер.");
    const ref = doc(collection(db, "orderMedia"));
    const count = Math.ceil(data.length / 400000);
    await setDoc(ref, {
      ownerUid, ...(readerUid ? { readerUid: String(readerUid).slice(0, 128) } : {}), mime, name: String(file.name || "Вложение").slice(0, 160),
      bytes: file.size, count, ready: false, createdAt: serverTimestamp()
    });
    try {
      const results = await Promise.allSettled(Array.from({ length: count }, (_, index) =>
        setDoc(doc(db, "orderMedia", ref.id, "chunks", String(index)), {
          data: data.slice(index * 400000, (index + 1) * 400000)
        })));
      const failure = results.find((result) => result.status === "rejected");
      if (failure) throw failure.reason;
      await updateDoc(ref, { ready: true });
      return { id: ref.id, mime, name: file.name || "Вложение" };
    } catch (error) {
      await Promise.allSettled(Array.from({ length: count }, (_, index) =>
        deleteDoc(doc(db, "orderMedia", ref.id, "chunks", String(index)))));
      await deleteDoc(ref).catch(() => {});
      throw error;
    }
  },
  async readArticleMedia(id) {
    if (/^rulemedia[a-zA-Z0-9]{20}$/.test(id)) {
      if (!db) throw new Error("Общая база подключается.");
      const snapshot = await getDoc(doc(db, "public", id));
      const meta = snapshot.exists() ? snapshot.data() : null;
      if (!meta || meta.kind !== "ruleMedia" || !meta.ready) throw new Error("Вложение недоступно.");
      if (!Number.isInteger(meta.count) || meta.count < 1 || meta.count > 48 || typeof meta.mime !== "string") {
        throw new Error("Повреждённое вложение.");
      }
      const chunks = await Promise.all(Array.from({ length: meta.count }, (_, i) =>
        getDoc(doc(db, "public", id + "chunk" + i))));
      const parts = chunks.map(chunk => {
        const data = chunk.exists() ? chunk.data()?.data : null;
        if (typeof data !== "string" || !data) throw new Error("Не удалось прочитать часть вложения.");
        let raw;
        try { raw = atob(data); } catch { throw new Error("Повреждённое вложение."); }
        return Uint8Array.from(raw, character => character.charCodeAt(0));
      });
      return new Blob(parts, { type: meta.mime });
    }

    if (!db || !state.user) throw new Error("Войдите, чтобы открыть вложение.");
    const snap = await getDoc(doc(db, "orderMedia", id));
    if (!snap.exists() || !snap.data().ready) throw new Error("Вложение недоступно.");
    const meta = snap.data();
    if (!Number.isInteger(meta.count) || meta.count < 1 || meta.count > 48) throw new Error("Повреждённое вложение.");
    const chunks = await Promise.all(Array.from({ length: meta.count }, (_, index) =>
      getDoc(doc(db, "orderMedia", id, "chunks", String(index)))));
    const parts = chunks.map((chunk) => {
      if (!chunk.exists()) throw new Error("Не удалось прочитать часть вложения.");
      const raw = atob(chunk.data().data);
      return Uint8Array.from(raw, (character) => character.charCodeAt(0));
    });
    return new Blob(parts, { type: meta.mime });
  },
  orderSnapshot(order) {
    return {
      text: typeof order?.text === "string" ? order.text : "",
      status: order?.status || "Ожидает вердикта",
      verdict: order?.verdict || ""
    };
  },
  isOrderPending(order) {
    const snapshot = api.orderSnapshot(order);
    return snapshot.status === "Ожидает вердикта" && !snapshot.verdict;
  },
  wallEditSnapshot(entry) {
    const changed = entry?.updatedAt;
    return {
      text: typeof entry?.text === "string" ? entry.text : "",
      revision: changed && Number.isInteger(changed.seconds) && Number.isInteger(changed.nanoseconds)
        ? changed.seconds + ":" + changed.nanoseconds : null
    };
  },
  async updateWallEntry(id, kind, text, expectedSnapshot, reopenDecided = false) {
    const user = state.user;
    if (!db || !user) throw new Error("Сначала войдите через Google.");
    const body = String(text || "").trim();
    if (!body) throw new Error("Текст публикации не может быть пустым.");
    const maxLength = kind === "order" ? 24000 : 12000;
    if (body.length > maxLength) throw new Error("Текст слишком длинный. Доступно до " + maxLength + " символов.");
    const isMaster = ["master", "owner"].includes(state.profile?.role);
    const parent = ({ order: "orders", post: "posts", broadcast: "broadcasts" })[kind];
    if (!parent) throw new Error("Неизвестный тип записи.");
    const ref = doc(db, parent, id);
    if (kind !== "order") {
      if (!isMaster) throw new Error("Редактировать публикации может только мастер.");
      if (!expectedSnapshot || typeof expectedSnapshot.text !== "string" ||
          !(expectedSnapshot.revision === null || typeof expectedSnapshot.revision === "string")) {
        throw new Error("Закройте редактор и откройте публикацию заново.");
      }
      const expected = { text: expectedSnapshot.text, revision: expectedSnapshot.revision };
      return runTransaction(db, async tx => {
        const snap = await tx.get(ref);
        if (state.user?.uid !== user.uid || !["master", "owner"].includes(state.profile?.role)) {
          throw new Error("Редактировать публикации может только мастер.");
        }
        if (!snap.exists()) throw new Error("Эта публикация больше недоступна. Черновик не сохранён на Стене.");
        const actual = api.wallEditSnapshot(snap.data());
        if (actual.text !== expected.text || actual.revision !== expected.revision) {
          const error = new Error("Публикация уже изменилась. Ваш черновик сохранён в редакторе.");
          error.code = "wall-edit-conflict";
          error.latest = actual;
          throw error;
        }
        if (actual.text !== body) tx.update(ref, { text: body, updatedAt: serverTimestamp() });
      });
    }
    // Read and write in one transaction: never change an order that was
    // revised or reviewed while this editor was open.
    if (!expectedSnapshot) throw new Error("Закройте редактор и откройте приказ заново.");
    const expected = api.orderSnapshot(expectedSnapshot);
    await runTransaction(db, async tx => {
      const snap = await tx.get(ref);
      if (state.user?.uid !== user.uid || (isMaster && !["master", "owner"].includes(state.profile?.role))) throw new Error("Аккаунт изменился. Откройте приказ заново.");
      if (!snap.exists()) throw new Error("Этот приказ больше недоступен.");
      const current = snap.data();
      if (!isMaster && (state.profile?.role !== "player" || current.authorUid !== user.uid)) {
        throw new Error("Можно редактировать только свой приказ.");
      }
      const actual = api.orderSnapshot(current);
      if (!isMaster && !api.isOrderPending(actual)) {
        throw new Error("Мастер уже вынес вердикт. Этот приказ больше нельзя редактировать.");
      }
      if (Object.keys(expected).some(key => actual[key] !== expected[key])) {
        throw new Error("Приказ изменился. Закройте редактор и откройте актуальную версию.");
      }
      if (actual.text === body) return;
      const patch = { text: body, updatedAt: serverTimestamp() };
      if (!api.isOrderPending(actual)) {
        if (!reopenDecided) throw new Error("Сначала подтвердите отмену прежнего вердикта.");
        Object.assign(patch, { status: "Ожидает вердикта", verdict: "", reviewedBy: "" });
      }
      tx.update(ref, patch);
    });
  },
  async deleteWallEntry(id, kind) {
    const user = state.user;
    if (!db || !user) throw new Error("Сначала войдите через Google.");
    const isMaster = ["master", "owner"].includes(state.profile?.role);
    const parent = ({ order: "orders", post: "posts", broadcast: "broadcasts" })[kind];
    if (!parent) throw new Error("Неизвестный тип записи.");
    const ref = doc(db, parent, id);
    if (!isMaster) {
      if (kind !== "order" || state.profile?.role !== "player") {
        throw new Error("Удалить публикацию может только её автор или мастер.");
      }
      const snap = await getDoc(ref);
      if (!snap.exists() || snap.data().authorUid !== user.uid) throw new Error("Можно удалить только свой пост.");
    }
    await deleteDoc(ref);
  },
  async createBroadcast(post) {
    if (!db || !state.user || !["master", "owner"].includes(state.profile?.role)) throw new Error("Создавать публикации может только мастер.");
    const text = String(post?.text || "").trim();
    const senderName = String(post?.senderName || "").trim().slice(0, 80);
    const channel = String(post?.channel || "События").trim().slice(0, 40);
    const audience = post?.audience === "selected" ? "selected" : "all";
    const visibleTo = Array.isArray(post?.visibleTo) ? Array.from(new Set(post.visibleTo.map(String).filter(Boolean))).slice(0, 100) : [];
    if (!text) throw new Error("Добавьте текст публикации.");
    if (!senderName) throw new Error("Укажите, от чьего лица публикуется запись.");
    if (audience === "selected" && !visibleTo.length) throw new Error("Выберите хотя бы одного игрока.");
    await setDoc(doc(collection(db, "broadcasts")), {
      authorUid: state.user.uid, senderName, channel, text, imageUrl: String(post?.imageUrl || ""),
      audience, visibleTo: audience === "all" ? [] : visibleTo,
      status: "Событие", createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    });
  },
  privateMarkers() { return privateMapMarkers.slice(); },
  async createPrivateMarker(marker) {
    if (!db || !state.user || !["master", "owner"].includes(state.profile?.role)) throw new Error("Создавать личные метки может только мастер.");
    const visibleTo = Array.isArray(marker?.visibleTo) ? Array.from(new Set(marker.visibleTo.map(String).filter(Boolean))).slice(0, 100) : [];
    const x = Number(marker?.x), y = Number(marker?.y);
    const color = /^#[0-9a-f]{6}$/i.test(String(marker?.color || "")) ? marker.color : "#e2b94a";
    if (!inPublicMap(x,y)) throw new Error("На новых землях добавляйте метки через «Разведку». Тогда метка откроется вместе с сектором.");
    if (!visibleTo.length) throw new Error("Выберите игроков, которым будет видна метка.");
    const description = String(marker?.description ?? "");
    if (description.length > 1000) throw new Error("Описание метки должно содержать не больше 1000 знаков.");
    const design = marker?.design;
    // Studio v1 generates at most 87,238 ASCII characters (20 paths with 240 points each).
    if (design !== undefined) {
      if (typeof design !== "string" || design.length > 90000) throw new Error("Рисунок метки слишком большой или повреждён.");
      if (design) {
        let data;
        try { data = JSON.parse(design); } catch (error) {}
        if (data?.v !== 1 || !Array.isArray(data.shapes) || data.shapes.length > 20) throw new Error("Не удалось прочитать рисунок метки.");
      }
    }
    await setDoc(doc(collection(db, "privateMapMarkers")), {
      x, y, symbol: String(marker?.symbol || "post").slice(0, 32),
      title: String(marker?.title || "Личная метка").trim().slice(0, 100),
      caption: String(marker?.caption || "").trim().slice(0, 48),
      description, ...(design === undefined ? {} : { design }),
      color, visibleTo, createdBy: state.user.uid,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    });
  },
  async deletePrivateMarker(id) {
    if (!db || !["master", "owner"].includes(state.profile?.role)) throw new Error("Удалять личные метки может только мастер.");
    await deleteDoc(doc(db, "privateMapMarkers", id));
  },
  async decideOrder(id, status, verdict, expectedOrder) {
    if (!db || !state.user || !["master", "owner"].includes(state.profile?.role)) throw new Error("Нет прав мастера.");
    if (!["Принято", "Отклонено"].includes(status)) throw new Error("Выберите решение по приказу.");
    if (!expectedOrder) throw new Error("Закройте редактор и откройте приказ заново.");
    const expected = api.orderSnapshot(expectedOrder);
    const ref = doc(db, "orders", id), reviewer = state.user.uid;
    await runTransaction(db, async tx => {
      const snap = await tx.get(ref);
      if (state.user?.uid !== reviewer || !["master", "owner"].includes(state.profile?.role)) throw new Error("Аккаунт мастера изменился. Откройте приказ заново.");
      if (!snap.exists()) throw new Error("Этот приказ больше недоступен.");
      const actual = api.orderSnapshot(snap.data());
      if (Object.keys(expected).some(key => actual[key] !== expected[key])) {
        throw new Error("Приказ или вердикт уже изменился. Закройте редактор и откройте актуальную версию.");
      }
      tx.update(ref, {
        status, verdict: String(verdict || ""), reviewedBy: reviewer, updatedAt: serverTimestamp()
      });
    });
  },
  watchPlayerOrders(uid, receive, fail) {
    if (!db || !state.user) return () => {};
    if (state.user.uid !== uid && !["master", "owner"].includes(state.profile?.role)) throw new Error("Нет доступа к приказам другого игрока.");
    return onSnapshot(query(collection(db, "orders"), where("authorUid", "==", uid)), (snap) => {
      const entries = snap.docs.map((entry) => ({ ...entry.data(), id: entry.id, kind: "order", cloud: true }));
      const timestamp = (entry) => entry.createdAt?.toMillis ? entry.createdAt.toMillis() : 0;
      entries.sort((a, b) => timestamp(b) - timestamp(a));
      receive(entries);
    }, fail);
  },
  watchComments(postId, collectionName, receive, fail) {
    if (!db) return () => {};
    const parent = collectionName === "broadcasts" ? "broadcasts" : "posts";
    return onSnapshot(query(collection(db, parent, postId, "comments"), orderBy("createdAt", "asc")), (snap) => {
      receive(snap.docs.map((entry) => ({ id: entry.id, ...entry.data() })));
    }, fail);
  },
  async listComments(postId, collectionName = "posts") {
    if (!db) return [];
    const parent = collectionName === "broadcasts" ? "broadcasts" : "posts";
    const snap = await getDocs(query(collection(db, parent, postId, "comments"), orderBy("createdAt", "asc"), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  },
  async addComment(postId, text, collectionName = "posts") {
    if (!state.user || !db || (!(["master", "owner"].includes(state.profile?.role)) && state.profile?.status !== "active")) {
      throw new Error("Комментарии доступны после одобрения заявки мастером.");
    }
    const body = String(text || "").trim();
    if (!body) return;
    const parent = collectionName === "broadcasts" ? "broadcasts" : "posts";
    await setDoc(doc(collection(db, parent, postId, "comments")), {
      authorUid: state.user.uid, displayName: ["master", "owner"].includes(state.profile?.role) ? "Мастер проекта" : (state.application?.callSign || "Игрок"),
      text: body, createdAt: serverTimestamp()
    });
  },
  async react(postId, value) {
    if (!state.user || !db || (!(["master", "owner"].includes(state.profile?.role)) && state.profile?.status !== "active")) {
      throw new Error("Реакции доступны после одобрения заявки мастером.");
    }
    await setDoc(doc(db, "posts", postId, "reactions", state.user.uid), {
      authorUid: state.user.uid, value: String(value), updatedAt: serverTimestamp()
    });
  },
  async listApplications() {
    if (!db || !["master", "owner"].includes(state.profile?.role)) throw new Error("Нет доступа к заявкам.");
    const snap = await getDocs(query(collection(db, "applications"), orderBy("submittedAt", "desc")));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  },
  applicationReviewSnapshot,
  async assignApplication(uid, assignment, expectedReview) {
    if (!db || !state.user || !["master", "owner"].includes(state.profile?.role)) throw new Error("Нет прав мастера.");
    const masterUid = state.user.uid;
    const existingId = String(assignment?.squadId ?? "");
    const newSquad = assignment?.squad ? newApplicationSquad(assignment.squad) : null;
    if ((!existingId && !newSquad) || (existingId && newSquad)) throw new Error("Выберите существующий отряд или создайте новый.");
    const appRef = doc(db, "applications", uid);
    const userRef = doc(db, "users", uid);
    const worldRef = doc(db, "public", "world");
    return runTransaction(db, async (transaction) => {
      const app = (await transaction.get(appRef)).data();
      checkApplicationReview(uid, app, expectedReview);
      const world = (await transaction.get(worldRef)).data();
      checkApplicationReviewer(masterUid);
      if (!Array.isArray(world?.squads)) throw new Error("Сначала опубликуйте общую карту в панели мастера.");
      const squads = world.squads.slice();
      if (squads.some((squad) => squad?.ownerUid === uid)) {
        throw new Error("У этого игрока уже есть отряд. Обновите список заявок.");
      }

      let assigned;
      if (newSquad) {
        if (squads.some((squad) => squad && String(squad.id) === String(newSquad.id))) {
          throw new Error("Такой номер отряда уже занят. Повторите создание.");
        }
        assigned = withApplicationRoster({ ...newSquad, ownerUid: uid, reg: "approved", npc: 0 }, app);
        squads.push(assigned);
      } else {
        const index = squads.findIndex((squad) => squad && String(squad.id) === existingId);
        if (index === -1) throw new Error("Выбранный отряд больше не существует.");
        if (squads[index].ownerUid) throw new Error("Выбранный отряд уже закреплён за другим игроком.");
        assigned = { ...squads[index], ownerUid: uid, reg: "approved", npc: 0 };
        squads[index] = assigned;
      }

      if (new Blob([JSON.stringify({...world, squads})]).size > 850000) throw new Error("Общая база заполнена. Сократите старые описания.");
      transaction.update(worldRef, { squads, squadOwners: squadOwners(squads), updatedBy: masterUid, updatedAt: serverTimestamp() });
      transaction.update(appRef, {
        status: "approved", decisionReason: "", reviewedBy: masterUid,
        reviewedAt: serverTimestamp(), updatedAt: serverTimestamp()
      });
      transaction.update(userRef, {
        status: "active", squadId: String(assigned.id), updatedBy: masterUid, updatedAt: serverTimestamp()
      });
      return assigned;
    });
  },
  async unassignSquad(squadId, expectedOwnerUid) {
    if (!db || !state.user || !["master", "owner"].includes(state.profile?.role)) {
      throw new Error("Снимать игрока с отряда может только мастер.");
    }
    if (!expectedOwnerUid) throw new Error("У отряда нет закреплённого игрока.");
    const masterUid = state.user.uid;
    const worldRef = doc(db, "public", "world");
    return runTransaction(db, async (transaction) => {
      const world = (await transaction.get(worldRef)).data();
      const squads = Array.isArray(world?.squads) ? world.squads.slice() : [];
      const index = squads.findIndex((squad) => squad && String(squad.id) === String(squadId));
      if (index < 0) throw new Error("Отряд больше не существует. Обновите страницу.");
      if (squads[index].ownerUid !== expectedOwnerUid) {
        throw new Error("Привязка отряда уже изменилась. Обновите страницу.");
      }
      const releasedSquad = { ...squads[index], npc: 1 };
      delete releasedSquad.ownerUid;
      squads[index] = releasedSquad;
      const otherSquad = squads.find((squad) => squad?.ownerUid === expectedOwnerUid);
      transaction.update(worldRef, { squads, squadOwners: squadOwners(squads), updatedBy: masterUid, updatedAt: serverTimestamp() });
      transaction.update(doc(db, "users", expectedOwnerUid), {
        status: otherSquad ? "active" : "visitor",
        squadId: otherSquad ? String(otherSquad.id) : "",
        updatedBy: masterUid,
        updatedAt: serverTimestamp()
      });
      return releasedSquad;
    });
  },
  async decideApplication(uid, decision, reason = "", expectedReview) {
    if (!db || !state.user || !["master", "owner"].includes(state.profile?.role)) throw new Error("Нет прав мастера.");
    if (decision !== "rejected") throw new Error("Для одобрения заявки создайте или выберите отряд игрока.");
    const decisionReason = String(reason).trim();
    if (!decisionReason) throw new Error("Укажите причину отказа.");
    const masterUid = state.user.uid;
    const appRef = doc(db, "applications", uid);
    const userRef = doc(db, "users", uid);
    await runTransaction(db, async (transaction) => {
      const app = (await transaction.get(appRef)).data();
      checkApplicationReview(uid, app, expectedReview);
      const world = (await transaction.get(doc(db, "public", "world"))).data();
      checkApplicationReviewer(masterUid);
      if (Array.isArray(world?.squads) && world.squads.some((squad) => squad?.ownerUid === uid)) {
        throw new Error("За игроком уже закреплён отряд. Сначала снимите привязку в панели мастера.");
      }
      transaction.update(appRef, {
        status: "rejected", decisionReason, reviewedBy: masterUid,
        reviewedAt: serverTimestamp(), updatedAt: serverTimestamp()
      });
      transaction.update(userRef, {
        status: "visitor", squadId: "", updatedBy: masterUid, updatedAt: serverTimestamp()
      });
    });
  },
  async listMapPreviewPlayers() {
    if (!db || !state.user || !["master", "owner"].includes(state.profile?.role)) throw new Error("Предпросмотр доступен только мастерам.");
    const snap = await getDocs(query(collection(db, "users"), where("role", "==", "player")));
    return snap.docs.map(d => ({ id: d.id, role: d.data().role, status: d.data().status, displayName: d.data().displayName }));
  },
  watchMapPreviewMarkers(uid, receive, fail) {
    const owner = state.user?.uid;
    const current = () => owner && state.user?.uid === owner && ["master", "owner"].includes(state.profile?.role);
    if (!db || !current() || !uid) throw new Error("Предпросмотр доступен только мастерам.");
    const markerQuery = query(collection(db, "privateMapMarkers"), where("visibleTo", "array-contains", uid), limit(200));
    return onSnapshot(markerQuery, {includeMetadataChanges:true}, snap => {
      if (current()) {
        if (snap.metadata.fromCache) return;
        receive(snap.docs.map(d => ({...d.data(), id: d.id})));
      }
    }, error => { if (current()) fail(error); });
  },
  async listUsers() {
    if (!db || !["master", "owner"].includes(state.profile?.role)) throw new Error("Список игроков доступен только мастерам.");
    const snap = await getDocs(query(collection(db, "users"), orderBy("createdAt", "desc"), limit(200)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  },
  async listMasterNotes() {
    if (!db || !["master", "owner"].includes(state.profile?.role)) throw new Error("Мастерские заметки доступны только мастерам.");
    const snap = await getDocs(query(collection(db, "masterNotes"), limit(200)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  },
  async saveMasterNote(uid, alias) {
    if (!db || !["master", "owner"].includes(state.profile?.role)) throw new Error("Менять мастерские имена может только мастер.");
    await setDoc(doc(db, "masterNotes", String(uid)), {
      uid: String(uid), alias: String(alias || "").trim().slice(0, 80),
      updatedBy: state.user.uid, updatedAt: serverTimestamp()
    });
  },
  async setUserRole(uid, role) {
    if (!db || state.profile?.role !== "owner" || !["player", "master"].includes(role)) {
      throw new Error("Управлять ролями может только создатель проекта.");
    }
    if (uid === state.user.uid) throw new Error("Свой аккаунт нельзя понизить в роли из этого меню.");
    await updateDoc(doc(db, "users", uid), {
      role,
      updatedBy: state.user.uid,
      updatedAt: serverTimestamp()
    });
  }
};
window.LLAuth = api;

const config = window.LAST_LIGHT_FIREBASE_CONFIG;
if (!isUsableConfig(config)) {
  state.configured = false;
  publish();
} else {
  try {
    const [appSdk, authSdk, firestoreSdk] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/13.3.0/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js"),
      import("https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js")
    ]);
    ({ initializeApp } = appSdk);
    ({ getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signInWithRedirect, getRedirectResult, signOut, browserLocalPersistence, browserSessionPersistence, setPersistence } = authSdk);
    ({ getFirestore, doc, getDoc, getDocFromServer, setDoc, updateDoc, deleteDoc, collection, getDocs, query, orderBy, limit, where, onSnapshot, serverTimestamp, runTransaction } = firestoreSdk);
    const app = initializeApp(config);
    auth = getAuth(app);
    try {
      await setPersistence(auth, browserLocalPersistence);
      authPersistence = browserLocalPersistence;
    } catch (error) {
      authPersistence = browserSessionPersistence;
      state.notice = "Браузер не сохранил вход надолго. Используйте обычное окно. В Edge разрешите cookies и данные сайта для hikikamoris.github.io и отключите их удаление при закрытии браузера. Пока вход действует только до закрытия вкладки.";
      await setPersistence(auth, browserSessionPersistence);
    }
    db = getFirestore(app);
    state.configured = true;
    watchGameClock();
    watchWorld();
    getRedirectResult(auth).catch((error) => {
      state.error = error.message || "Не удалось завершить вход Google.";
      publish();
    });
    let authGeneration = 0;
    onAuthStateChanged(auth, async (user) => {
      const generation = ++authGeneration;
      clearListeners();
      state.user = user;
      state.profile = null;
      state.application = null;
      state.applicationReady = false;
      state.error = "";
      if (!user) { startWallListeners(); publish(); return; }
      publish();
      try {
        await ensurePlayerProfile(user);
        if (generation !== authGeneration) return;
        stopProfile = onSnapshot(doc(db, "users", user.uid), (snap) => {
          if (generation !== authGeneration) return;
          state.profile = snap.exists() ? snap.data() : null;
          startWallListeners();
          startPrivateMarkerListener();
          publish();
        }, (error) => {
          if (generation !== authGeneration) return;
          state.profile = null;
          state.error = error.message;
          publish();
        });
        stopApplication = onSnapshot(doc(db, "applications", user.uid), { includeMetadataChanges: true }, (snap) => {
          if (generation !== authGeneration) return;
          // A cached miss or an optimistic write cannot establish the application's server version.
          if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
          state.application = snap.exists() ? { id: snap.id, ...snap.data() } : null;
          state.applicationReady = true;
          startWallListeners();
          publish();
        }, (error) => {
          if (generation === authGeneration) { state.applicationReady = false; state.error = error.message; publish(); }
        });
      } catch (error) {
        if (generation !== authGeneration) return;
        state.error = error.message || "Не удалось загрузить профиль.";
        publish();
      }
    });
  } catch (error) {
    state.error = error.message || "Не удалось подключить Firebase.";
    publish();
  }
}
