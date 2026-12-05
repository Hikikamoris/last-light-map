const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const html = fs.readFileSync(path.join(__dirname, '..', 'app.html'), 'utf8');
const code = html.slice(html.indexOf('// JSON backups never write'), html.indexOf("$('bell').onclick"));

function fixture() {
  const state = { ready: true, shared: false, draft: false, master: true, approved: true };
  const messages = [], store = new Map([['lastlight', 'original']]);
  let reloads = 0, reader, confirmations = 0, storageErrors = 0;
  function FileReader() { reader = this; }
  FileReader.prototype.readAsText = function () {};
  const api = new Function('state','FileReader','localStorage','location','confirm','toast','storageError',
    'var MAP_DRAFT_KEY="draft",worldSyncReady,worldCloudExists,mapDraftActive;function isMaster(){return state.master;}function hasStoredMapDraft(){return !!localStorage.getItem(MAP_DRAFT_KEY);}\n' + code +
    'return function(file){worldSyncReady=state.ready;worldCloudExists=state.shared;mapDraftActive=state.draft;restoreLocalBackupFile(file);return function(raw){worldSyncReady=state.ready;worldCloudExists=state.shared;mapDraftActive=state.draft;if(this.reader){this.reader.result=raw;this.reader.onload();}}};'
  )(state, FileReader, { getItem: k => store.get(k), setItem: (k, v) => { if(state.noSpace) throw Error('quota');store.set(k, v); } },
    { reload() { reloads++; } }, () => { confirmations++; return state.approved; },
    text => messages.push(text), () => { storageErrors++; });
  return { state, messages, store, get reloads() {return reloads;},
    get confirmations() {return confirmations;},get storageErrors() {return storageErrors;},
    get reader() {return reader;}, begin(){ const finish = api({name:'copy.json'}); return raw => finish.call({reader}, raw); } };
}

const valid = JSON.stringify({turn:4,squads:[{id:1,x:11,y:10}],posts:[],pts:[{x:1,y:2}],lines:[{t:'route',pts:[[0,0],[1,1]]}]});

test('JSON replacement is blocked for active shared worlds, uncertain connection, and saved drafts', () => {
  for(const status of [{shared:true},{ready:false},{master:false},{draft:true}]){
    const f=fixture();Object.assign(f.state,status);f.begin()(valid);
    assert.equal(f.reader,undefined);assert.equal(f.store.get('lastlight'),'original');assert.equal(f.reloads,0);
  }
  const f=fixture();f.store.set('draft','saved');f.begin()(valid);
  assert.equal(f.reader,undefined);assert.equal(f.store.get('draft'),'saved');
});

test('rechecks whether local import is permitted after asynchronous read and before writing', () => {
  const f=fixture();const complete=f.begin();f.state.shared=true;complete(valid);
  assert.match(f.messages.at(-1),/Сохранённые ходы/);
  assert.equal(f.store.get('lastlight'),'original');assert.equal(f.confirmations,0);assert.equal(f.reloads,0);
});

test('invalid data, a cancelled confirmation, and a write error leave the current copy unchanged', () => {
  const f=fixture();
  f.begin()('{"turn":4,"squads":[null],"posts":[],"pts":[]}');
  assert.equal(f.confirmations,0);
  f.state.approved=false;f.begin()(valid);
  assert.equal(f.confirmations,1);
  f.state.approved=true;f.state.noSpace=true;f.begin()(valid);
  assert.equal(f.storageErrors,1);
  assert.equal(f.store.get('lastlight'),'original');assert.equal(f.reloads,0);
});

test('an accepted local-only import writes the replacement and reloads exactly once', () => {
  const f=fixture();f.begin()(valid);
  const restored=JSON.parse(f.store.get('lastlight'));
  assert.equal(restored.turn,4);assert.equal(restored.lines[0].t,'route');
  assert.equal(f.confirmations,1);assert.equal(f.reloads,1);
});
