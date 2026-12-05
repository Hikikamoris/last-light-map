const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const file = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const source = file('firebase-auth.js').replace(/^import .*\n/, '').split('const config = window.')[0];
const app = file('app.html');
const appSource = app.slice(app.indexOf('function copyMapState('), app.indexOf('function cloudWorldFingerprint(')) +
  app.slice(app.indexOf('async function publishMapDraft('), app.indexOf('function discardMapDraft('));
const empty = () => ({lines:[],zones:[],labels:[],pts:[],zoneTypes:[]});
const place = (id, x=40) => ({id,x,y:50,t:'post'});

function fixture({role='master', initial} = {}) {
  const live = { squads: [{id:'a',r:{food:77},statsRevision:8}], mapJson: JSON.stringify(initial ?? empty()), version:7, extra:'preserved' };
  const writes = [];
  const fake = {
    doc(_, ...p) { return p.join('/'); },
    async runTransaction(_, fn) {
      const result = await fn({ async get() { return {exists:()=>true,data:()=>structuredClone(live)}; },
        update(key, patch) { writes.push({key,patch}); } });
      for (const {patch} of writes.slice(-1)) Object.assign(live, patch);
      return result;
    },
    serverTimestamp() { return 123; }
  };
  const api = new Function('fake','role',`const window={};const createReconStore=()=>({api:{}}); ${source}
    db={};state.user={uid:'m1'};state.profile={role};({doc,runTransaction,serverTimestamp}=fake);return api;`)(fake,role);
  return {api,live,writes};
}

function browser(api) {
  const state = { D: {...empty(),pts:[place('draft')],squads:[{id:'a',r:{food:100}}]},base:empty(), messages:[] };
  const methods = new Function('state','api',`var MAP_KEYS=['lines','zones','labels','pts','zoneTypes'],D=state.D,
    mapDraftActive=true,mapDraftDirty=true,mapPublishInFlight=false,mapDraftSession=1,mapPublishedSnapshot=state.base,
    worldSyncReady=true,worldCloudExists=true,pendingCloudWorldData=null;
    const window={LLAuth:api};
    function toast(text){state.messages.push(text)} function updateDraftUi(){} function authMessage(e){state.messages.push(e.message)}
    function save(){state.savedMap=copyMapState(D);state.savedBase=copyMapState(mapPublishedSnapshot);mapDraftDirty=JSON.stringify(state.savedMap)!==JSON.stringify(state.savedBase)}
    ${appSource}
    return {submit:publishMapDraft,dirty:()=>mapDraftDirty};`)(state,api);
  return {state,...methods};
}

test('editor publishes only map fields and does not replace newer squads or world metadata', async () => {
  const f=fixture();
  const b=browser(f.api);
  assert.equal(await b.submit(),true);
  assert.equal(f.live.squads[0].r.food,77);
  assert.equal(f.live.squads[0].statsRevision,8);
  assert.equal(f.live.version,7); assert.equal(f.live.extra,'preserved');
  assert.deepEqual(JSON.parse(f.live.mapJson).pts,[place('draft')]);
  assert.deepEqual(Object.keys(f.writes[0].patch).sort(),['mapJson','updatedAt','updatedBy']);
  assert.equal(b.dirty(),false);
});

test('unseen concurrent map updates are rejected and the browser retains its draft', async () => {
  const f=fixture({initial:{...empty(),pts:[place('remote')]}});
  const b=browser(f.api);
  assert.equal(await b.submit(),false);
  assert.equal(f.writes.length,0);
  assert.deepEqual(JSON.parse(f.live.mapJson).pts,[place('remote')]);
  assert.deepEqual(b.state.D.pts,[place('draft')]);
  assert.equal(b.dirty(),true);
  assert.match(b.state.messages.at(-1),/Черновик сохранён/);
});

test('normalizes old border lines, optional arrays, and object-key order in the optimistic comparison', async () => {
  const current = {lines:[{id:'old',t:'border',pts:[[0,0],[1,1]]}],zones:[],labels:[],pts:[{t:'post',y:50,id:'p',x:40}]};
  const f=fixture({initial:current});
  const base={...empty(),pts:[place('p')]};
  const next={...empty(),pts:[place('p'),place('draft')]};
  await f.api.publishWorldMap(next,base);
  assert.deepEqual(JSON.parse(f.live.mapJson),next);
});

test('rejects non-master writes and map features outside the public map bounds', async () => {
  const p=fixture({role:'player'});
  await assert.rejects(p.api.publishWorldMap(empty(),empty()),/только мастер/);
  const m=fixture();
  await assert.rejects(m.api.publishWorldMap({...empty(),pts:[place('too-far',1300)]},empty()),/выходит за основную карту/);
  assert.equal(m.writes.length,0);
});

test('new local changes made while the transaction runs remain in the draft', async () => {
  const f=fixture();
  const b=browser({publishWorldMap:async (map,base)=>{
    b.state.D.pts.push(place('not-yet-published'));
    await f.api.publishWorldMap(map,base);
  }});
  assert.equal(await b.submit(),true);
  assert.deepEqual(JSON.parse(f.live.mapJson).pts,[place('draft')]);
  assert.deepEqual(b.state.savedBase.pts,[place('draft')]);
  assert.deepEqual(b.state.savedMap.pts,[place('draft'),place('not-yet-published')]);
  assert.equal(b.dirty(),true);
});
