/* Each sector's recipient list is enforced by Firestore. Its decryption key and
   markers live in a child document governed by that same recipient list. */
import {bootstrapId,masterWrappingKey,readAtlas} from "./recon-bootstrap.js?v=20261204-auto1";
const prefix = "recon-v1-";
const channel = "Разведка карты";
const sectorIds = new Set();
for (let row = -1; row <= 5; row++) {
  for (let col = -1; col <= 8; col++) {
    if (row === -1 || row === 5 || col === -1 || col === 8) sectorIds.add("r" + row + "c" + col);
  }
}
export const sectorCount = sectorIds.size;
export const reconSectorIds = [...sectorIds];
export const isReconRecord = id => id === bootstrapId || (id.startsWith(prefix) && sectorIds.has(id.slice(prefix.length)));

function validKey(raw) {
  return typeof raw === "string" && /^[A-Za-z0-9+/]{43}=$/.test(raw) && btoa(atob(raw)) === raw;
}
function sortedReaders(values) {
  if (!Array.isArray(values)) throw new Error("Укажите получателей.");
  return [...new Set(values.filter(uid => typeof uid === "string" && uid.length && uid.length <= 128))].sort();
}
function parseMarkers(id, values) {
  if (!Array.isArray(values) || values.length > 100) throw new Error("В одном секторе можно разместить до 100 меток.");
  const [,r,c] = /^r(-?\d+)c(-?\d+)$/.exec(id);
  const x = Number(c) * 160, y = Number(r) * 143;
  const markerIds = new Set();
  return values.map(marker => {
    if (!marker || typeof marker.id !== "string" || !marker.id.length || marker.id.length > 100 || markerIds.has(marker.id))
      throw new Error("У каждой метки должен быть свой идентификатор.");
    if (!Number.isFinite(marker.x) || !Number.isFinite(marker.y) || marker.x < x || marker.x > x + 160 || marker.y < y || marker.y > y + 143)
      throw new Error("Поставьте метку внутри выбранного сектора.");
    markerIds.add(marker.id);
    return {
      id: marker.id, x: marker.x, y: marker.y, title: String(marker.title || "Метка").slice(0,100),
      caption: String(marker.caption || "").slice(0,48), description: String(marker.description || "").slice(0,1000),
      color: /^#[a-f0-9]{6}$/i.test(marker.color) ? marker.color : "#e2b94a",
      symbol: /^[a-z0-9_-]{1,32}$/i.test(marker.symbol) ? marker.symbol : "post"
    };
  });
}
function parsePayload(id, snap) {
  const data = JSON.parse(snap.data().text);
  if (!validKey(data.key)) throw new Error("Данные разведки повреждены.");
  return {key: data.key, markers: parseMarkers(id, data.markers)};
}

export function createReconStore(context) {
  const subscribers = new Set();
  const sectors = new Map();
  let stopEnvelopes = null, receiveShared = null, sharedSnapshot = null, sharedUid = "", identity = "", epoch = 0;
  let publishPending = false;
  let activation = "", canRetry = false, needsSetup = false;
  let attempt = null, retryTimer = null, delay = 5000, holder = null;
  let streamRetryTimer = null, streamDelay = 2000;
  function setStatus(message,retry = false) {
    if (activation === message && canRetry === retry) return;
    activation = message;
    canRetry = retry;
    if (typeof window !== "undefined") window.dispatchEvent(new Event("ll:recon-activation"));
  }
  function stopSetup() {
    needsSetup = false;
    clearTimeout(retryTimer);
    retryTimer = null;
    attempt?.abort();
    attempt = null;
    holder = null;
    delay = 5000;
    setStatus("");
  }
  async function activate() {
    if (!needsSetup || !identity.endsWith(":master") || attempt) return;
    clearTimeout(retryTimer);
    retryTimer = null;
    const active = attempt = new AbortController();
    const check = () => {
      if (attempt !== active) throw new Error("Сеанс мастера изменился.");
      ensureMaster();
    };
    try {
      setStatus("Подключаем разведку…");
      const wrapping = holder || await masterWrappingKey(context(),check);
      check();
      holder = wrapping;
      const bundle = await readAtlas(wrapping,active.signal);
      check();
      if (bundle) {
        await importKeys(bundle);
        check();
        setStatus("Открываем карту…");
      } else {
        setStatus("Карта готовится. Разведка подключится автоматически.",true);
      }
    } catch (error) {
      if (attempt === active) setStatus("Не удалось подключиться к разведке. Попробуем ещё раз.",true);
    } finally {
      if (attempt === active) {
        attempt = null;
        retryTimer = setTimeout(()=>{retryTimer=null;activate();},delay);
        delay = Math.min(60000,delay * 2);
      }
    }
  }
  function requestSetup() {
    needsSetup = true;
    if (!attempt && !retryTimer) void activate();
  }
  function rows() {
    return Array.from(sectors.entries()).filter(([,sector]) => sector.payload).map(([id,sector]) => ({
      id, visibleTo: [...sector.readers], markers: sector.payload.markers.map(marker => ({...marker}))
    }));
  }
  function notify() {
    if (publishPending) return;
    publishPending = true;
    queueMicrotask(() => {
      publishPending = false;
      for (const sub of subscribers) sub.receive(rows());
    });
  }
  function problem(error) {
    for (const sub of subscribers) sub.fail?.(error);
  }
  function suspend() {
    epoch++;
    identity = "";
    clearTimeout(streamRetryTimer);
    streamRetryTimer = null;
    stopSetup();
    stopEnvelopes?.();
    stopEnvelopes = null;
    receiveShared = null;
    if (!context().state.user || sharedUid !== context().state.user.uid) {
      sharedSnapshot = null;
      sharedUid = "";
    }
    for (const sector of sectors.values()) sector.stop();
    sectors.clear();
    notify();
  }
  function refs(id) {
    if (!sectorIds.has(id)) throw new Error("Неизвестный сектор разведки.");
    const {db,doc} = context();
    const parent = doc(db, "broadcasts", prefix + id);
    return {parent, payload: doc(parent, "comments", "atlas")};
  }
  function sync() {
    const {db,state,query,collection,where,onSnapshot} = context();
    const master = ["owner","master"].includes(state.profile?.role);
    const allowed = db && state.user && (master || (state.profile?.role === "player" && state.profile.status === "active"));
    const next = allowed && subscribers.size ? state.user.uid + (master ? ":master" : ":player") : "";
    if (next === identity) return;
    suspend();
    identity = next;
    if (!identity) return;
    const generation = epoch;
    const receive = snapshot => {
      if (epoch !== generation || snapshot.metadata.fromCache) return;
      streamDelay = 2000;
      const available = new Set();
      for (const docSnap of snapshot.docs) {
        const envelope = docSnap.data();
        if (docSnap.id === bootstrapId || !isReconRecord(docSnap.id) || envelope.channel !== channel || envelope.audience !== "selected") continue;
        const id = docSnap.id.slice(prefix.length);
        const readers = sortedReaders(envelope.visibleTo);
        if (!master && !readers.includes(state.user.uid)) continue;
        available.add(id);
        const existing = sectors.get(id);
        if (existing) { existing.readers = readers; continue; }
        const sector = {readers, payload:null, keyEpoch:0, stopListener:() => {}, retryTimer:null, retryDelay:2000,
          stop() { this.stopListener(); clearTimeout(this.retryTimer); this.retryTimer=null; }};
        sectors.set(id,sector);
        const attachPayload = () => {
          if (epoch !== generation || sectors.get(id) !== sector) return;
          sector.stopListener = onSnapshot(refs(id).payload, {includeMetadataChanges:true}, data => {
            if (epoch !== generation || sectors.get(id) !== sector || data.metadata.fromCache) return;
            sector.retryDelay=2000;
            let payload = null;
            try { payload = data.exists() ? parsePayload(id, data) : null; }
            catch (error) { problem(error); }
            if (sector.payload?.key !== payload?.key) sector.keyEpoch++;
            sector.payload = payload;
            if (master && !data.metadata.hasPendingWrites) {
              if (!data.exists()) requestSetup();
              else if (sectors.size === sectorCount && [...sectors.values()].every(s => s.payload)) stopSetup();
            }
            notify();
          }, error => {
            if (epoch !== generation || sectors.get(id) !== sector) return;
            sector.payload = null;
            sector.keyEpoch++;
            problem(new Error(error.code === "permission-denied" ? "Доступ к сектору пока не подтвердился. Повторяем подключение…" : (error.message || "Повторяем подключение к сектору…")));
            notify();
            clearTimeout(sector.retryTimer);
            sector.retryTimer=setTimeout(() => {sector.retryTimer=null;sector.stopListener();attachPayload();},sector.retryDelay);
            sector.retryDelay=Math.min(30000,sector.retryDelay*2);
          });
        };
        attachPayload();
      }
      for (const [id, sector] of sectors) {
        if (!available.has(id)) {sector.stop(); sectors.delete(id);}
      }
      if (master && !snapshot.metadata.hasPendingWrites && available.size !== sectorCount) requestSetup();
      notify();
    };
    if (!master) {
      // The ordinary selected-broadcast listener is already authorized for
      // this player. Reuse its result instead of opening a second collection query.
      receiveShared = receive;
      if (sharedUid === state.user.uid && sharedSnapshot) receive(sharedSnapshot);
      return;
    }
    const request = query(collection(db,"broadcasts"),where("channel","==",channel));
    stopEnvelopes = onSnapshot(request, {includeMetadataChanges:true}, receive, error => {
      if (epoch !== generation) return;
      suspend();
      problem(new Error(error.code === "permission-denied" ? "Доступ к разведке пока не подтвердился. Повторяем подключение…" : (error.message || "Повторяем подключение к разведке…")));
      if (subscribers.size) {
        streamRetryTimer = setTimeout(() => {streamRetryTimer=null;sync();},streamDelay);
        streamDelay = Math.min(30000,streamDelay * 2);
      }
    });
  }
  function acceptShared(snapshot) {
    const {state} = context();
    if (!state.user || !snapshot || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
    sharedUid = state.user.uid;
    sharedSnapshot = snapshot;
    if (identity.endsWith(":player")) receiveShared?.(snapshot);
  }
  function sharedFailure(error, report = true) {
    // A terminal error (including a failed direct-document refresh) no longer
    // confirms the previous recipient list. Fail closed until a server read
    // succeeds, without losing the subscription for the next verified result.
    sharedUid = "";
    sharedSnapshot = null;
    if (!identity.endsWith(":player")) return;
    for (const sector of sectors.values()) sector.stop();
    sectors.clear();
    notify();
    if (report) problem(new Error(error?.message || "Не удалось загрузить доступные сектора."));
  }
  function ensureMaster() {
    const {state,db} = context();
    if (!db || !state.user || !["master","owner"].includes(state.profile?.role)) throw new Error("Разведкой управляет мастер.");
  }
  async function importKeys(data) {
    ensureMaster();
    const originalUid = context().state.user.uid, originalEpoch = epoch;
    const checkIdentity = () => {
      ensureMaster();
      if (originalEpoch !== epoch || context().state.user.uid !== originalUid) throw new Error("Сеанс мастера изменился.");
    };
    if (data?.version !== 1 || !data.keys || Object.keys(data.keys).length !== sectorCount ||
      ![...sectorIds].every(id => validKey(data.keys[id]))) throw new Error("Данные новых участков карты повреждены.");
    const keys = new Map(Object.entries(data.keys)), {db,state,runTransaction,serverTimestamp} = context();
    const records = [...keys].map(([id,key]) => ({id,key,...refs(id)}));
    // A digest binds all envelopes to one bundle even if a network outage
    // interrupts the per-sector writes or two masters import at once.
    const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(records.map(r => [r.id,r.key]).sort((a,b) => a[0].localeCompare(b[0],"en")))));
    const packageLabel = "Закрытый сектор карты · " + [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2,"0")).join("");
    // Rules check the existing parent on child creation. Empty envelopes commit
    // first so an interrupted/retried import never exposes partial secrets.
    await runTransaction(db, async tx => {
      const current = await Promise.all(records.map(record => tx.get(record.parent)));
      checkIdentity();
      records.forEach((record, i) => {
        if (current[i].exists()) {
          const old = current[i].data();
          if (old.channel !== channel || old.audience !== "selected") throw new Error("Конфликт данных сектора.");
          if (old.text !== packageLabel) throw new Error("Сектора уже связаны с другим комплектом карты.");
          return;
        }
        tx.set(record.parent, {
          authorUid:state.user.uid, senderName:"Мастер", channel, text:packageLabel, imageUrl:"",
          // Rules require a nonempty array. A null value cannot match an account UID.
          visibleTo:[null], audience:"selected", status:"Событие", createdAt:serverTimestamp(), updatedAt:serverTimestamp()
        });
      });
    });
    // Reading protected child documents uses a separate rule lookup of the
    // parent per sector. Keep each transaction below the rule-call limit.
    for (let i = 0; i < records.length; i += 6) {
      const group = records.slice(i,i+6);
      await runTransaction(db, async tx => {
        const current = await Promise.all(group.map(record => tx.get(record.payload)));
        checkIdentity();
        group.forEach((record, j) => {
          if (current[j].exists()) {
            if (parsePayload(record.id,current[j]).key !== record.key)
              throw new Error("Эта карта уже использует другой комплект участков.");
            return;
          }
          tx.set(record.payload, {authorUid:state.user.uid, displayName:"Мастер", createdAt:serverTimestamp(),
            text:JSON.stringify({key:record.key, markers:[]})});
        });
      });
    }
    return sectorCount;
  }
  async function setAudience(id, uids, previous) {
    ensureMaster();
    const readers = sortedReaders(uids);
    if (readers.length !== new Set(uids).size || readers.length > 100) throw new Error("Выберите до 100 игроков.");
    const {db,doc,runTransaction,serverTimestamp} = context(), {parent,payload} = refs(id);
    return runTransaction(db, async tx => {
      const [envelope,secret] = await Promise.all([tx.get(parent),tx.get(payload)]);
      if (!envelope.exists() || !secret.exists()) throw new Error("Дождитесь подключения разведки.");
      const current = envelope.data();
      if (current.channel !== channel || current.audience !== "selected") throw new Error("Неверные настройки доступа сектора.");
      if (previous && JSON.stringify(sortedReaders(current.visibleTo)) !== JSON.stringify(sortedReaders(previous)))
        throw new Error("Другой мастер уже изменил доступ. Откройте сектор ещё раз.");
      tx.update(parent,{visibleTo:readers.length ? readers : [null], updatedAt:serverTimestamp()});
      const oldReaders = sortedReaders(current.visibleTo);
      for (const uid of new Set([...oldReaders,...readers])) {
        if (oldReaders.includes(uid) === readers.includes(uid)) continue;
        // A signal contains no sector data. It wakes only this player's
        // direct document checks when the master grants or revokes access.
        tx.set(doc(db,"public","reconPulse_"+uid),{updatedAt:serverTimestamp()},{merge:true});
      }
    });
  }
  async function updateMarkers(id, markers, previous) {
    ensureMaster();
    const next = parseMarkers(id,markers), {db,runTransaction} = context(), {payload} = refs(id);
    return runTransaction(db, async tx => {
      const snap = await tx.get(payload);
      if (!snap.exists()) throw new Error("Дождитесь подключения разведки.");
      const current = parsePayload(id,snap);
      if (previous && JSON.stringify(parseMarkers(id, previous)) !== JSON.stringify(current.markers))
        throw new Error("Метки изменились в другом окне. Откройте сектор ещё раз.");
      tx.update(payload,{text:JSON.stringify({key:current.key,markers:next})});
    });
  }
  async function decrypt(id, bytes) {
    const sector = sectors.get(id), key = sector?.payload?.key, generation = epoch;
    const keyEpoch = sector?.keyEpoch;
    if (!key) throw new Error("Сектор пока не открыт.");
    const cryptoKey = await crypto.subtle.importKey("raw",Uint8Array.from(atob(key),c=>c.charCodeAt(0)),{name:"AES-GCM"},false,["decrypt"]);
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const result = await crypto.subtle.decrypt({name:"AES-GCM",iv:data.subarray(0,12)},cryptoKey,data.subarray(12));
    // A revoke/regrant can restore the same immutable key, but it is a new
    // permission lifetime. Never return plaintext from the previous grant.
    if (epoch !== generation || sectors.get(id) !== sector || sector.keyEpoch !== keyEpoch ||
        sector.payload?.key !== key) throw new Error("Доступ к сектору изменился.");
    return result;
  }
  function watch(receive,fail) {
    const sub = {receive,fail};
    subscribers.add(sub);
    sync();
    receive(rows());
    return () => {subscribers.delete(sub); if (!subscribers.size) suspend();};
  }
  return {api:{watch, importKeys, setAudience, updateMarkers, decrypt,
    get activation(){return activation;},get canRetryActivation(){return canRetry;},retryActivation:activate},sync,suspend,acceptShared,sharedFailure};
}
