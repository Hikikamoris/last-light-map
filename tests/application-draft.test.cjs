const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const html = fs.readFileSync(path.join(__dirname, '..', 'app.html'), 'utf8');
const helpers = html.slice(html.indexOf('var APPLICATION_DRAFT_PREFIX='), html.indexOf('function ok(q)')) +
  html.slice(html.indexOf('function draftApplicationMember('), html.indexOf('function applicationMemberForm('));

function fixture() {
  const drafts = new Map(), state = {user:{uid:'a'}, master:false, broken:false};
  const pointers = new Map();
  const storage = {
    get length(){return drafts.size},
    key(i){return [...drafts.keys()][i] ?? null},
    getItem(key) { if(state.broken)throw Error('unavailable');return drafts.get(key) ?? null; },
    setItem(key,value) { if(state.broken)throw Error('quota');drafts.set(key,value); },
    removeItem(key) { if(state.broken)throw Error('unavailable');drafts.delete(key); }
  };
  function tab(tabPointers=new Map()){
    const session={getItem:key=>tabPointers.get(key)??null,setItem:(key,value)=>tabPointers.set(key,value)};
    return new Function('LLAuthState','localStorage','sessionStorage','isMaster',
      helpers+';return {base:applicationDraftBase,uid:applicationDraftUid,read:readApplicationDraft,copies:applicationDraftCopies,save:persistApplicationDraft,remove:removeSentApplicationDraft};'
    )(state,storage,session,()=>state.master);
  }
  return {drafts,state,api:tab(pointers),tab,pointers};
}
function draft(api, n='Local') {
  return {uid:api.uid(),base:api.base(null,null),edited:true,n,l:'Позывной',mem:[{n:'Игрок',bio:'Биография'}]};
}

test('drafts stay separate by account for players and masters and cannot be saved by guests', () => {
  const {drafts,state,api}=fixture();
  const a=draft(api);api.save(a);
  state.user=null;assert.equal(api.uid(),''); api.save(a); assert.equal(api.read(api.uid(),a.base),null);
  state.user={uid:'b'}; assert.equal(api.read(api.uid(),a.base),null); api.save(draft(api,'Draft B'));
  state.master=true; assert.equal(api.uid(),'b'); api.save(a); assert.equal(drafts.size,2);
  api.save(draft(api,'Master'));assert.equal(api.read('b',a.base).n,'Master');
  state.master=false; state.user={uid:'a'}; assert.equal(api.read(api.uid(),a.base).n,'Local');
});

test('rejected drafts follow only the server revision they were based on', () => {
  const {drafts,api}=fixture();
  const rejected={id:'app',status:'rejected',updatedAt:{seconds:1},members:[{n:'Игрок',bio:'Server biography'}]};
  const a=draft(api);a.base=api.base(rejected,null);api.save(a);
  assert.equal(api.read(api.uid(),api.base({...rejected},null)).n,'Local');
  assert.equal(api.read(api.uid(),api.base({...rejected,updatedAt:{seconds:2}},null)),null);
  assert.equal(api.read(api.uid(),api.base({...rejected,decisionReason:'new feedback'},null)),null);
  assert.ok(![...drafts.values()].some(raw=>raw.includes('Server biography')));
});

test('submission cleanup does not delete a newer draft; storage failures are non-fatal', () => {
  const {drafts,state,api}=fixture();
  const old=draft(api);api.save(old);
  const newer=draft(api,'Newer edits');api.save(newer);
  api.remove(old);assert.equal(api.read(api.uid(),newer.base).n,'Newer edits');
  state.broken=true;
  assert.doesNotThrow(()=>api.save(old));
  assert.doesNotThrow(()=>api.remove(newer));
  assert.equal(api.read(api.uid(),newer.base),null);
  state.broken=false;api.remove(newer);assert.equal(drafts.size,0);
});


test('same-account tabs never overwrite each other, even after resuming the same legacy copy', () => {
  const {drafts,api,tab,pointers}=fixture();
  const uid=api.uid(),base=api.base(null,null);
  drafts.set('lastlight_application_draft_v1:'+uid,JSON.stringify({v:1,base,id:'legacy',n:'Название',l:'Позывной',mem:[{n:'Игрок',bio:'Первая биография'}]}));
  const otherPointers=new Map(pointers),other=tab(otherPointers);
  const a=api.read(uid,base),b=other.read(uid,base);
  a.l='Правка позывного';api.save(a);
  b.mem[0].bio='Правка биографии';other.save(b);
  assert.notEqual(a.key,b.key);
  assert.equal(tab(pointers).read(uid,base).l,'Правка позывного');
  assert.equal(tab(otherPointers).read(uid,base).mem[0].bio,'Правка биографии');
  assert.equal(api.copies(uid,base).length,3);
  api.remove(a);
  assert.equal(other.read(uid,base).mem[0].bio,'Правка биографии');
});
