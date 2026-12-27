'use strict';

const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runInNewContext}=require('node:vm');
const source=readFileSync(join(__dirname,'..','recon-store.js'),'utf8')
  .replace(/^import .*$/m,'const bootstrapId="recon-atlas-bootstrap-v1";')
  .replace(/\bexport /g,'')+'\nthis.createReconStore=createReconStore;';
const id='r-1c1', key=Buffer.alloc(32,7).toString('base64');
const flush=()=>new Promise(setImmediate);

function fixture(){
  const state={user:{uid:'alice'},profile:{role:'player',status:'active'}};
  const listeners=[], snapshots=[], errors=[], decrypts=[];
  const createContext=()=>({
    db:{},state,
    doc:(parent,...segments)=>[typeof parent==='string'?parent:'',...segments].filter(Boolean).join('/'),
    onSnapshot:(path,options,receive,fail)=>{
      const listener={path,receive,fail,stopped:false};listeners.push(listener);
      return ()=>{listener.stopped=true;};
    }
  });
  const sandbox={atob,btoa,queueMicrotask,setTimeout,clearTimeout,AbortController,Uint8Array,
    crypto:{subtle:{async importKey(){return {};},decrypt(){return new Promise(resolve=>decrypts.push(resolve));}}}};
  runInNewContext(source,sandbox);
  const store=sandbox.createReconStore(createContext);
  const unwatch=store.api.watch(rows=>snapshots.push(JSON.parse(JSON.stringify(rows))),error=>errors.push(error));
  const envelope={id:'recon-v1-'+id,data:()=>({channel:'Разведка карты',audience:'selected',visibleTo:['alice']})};
  const snapshot=(granted=true,fromCache=false)=>({docs:granted?[envelope]:[],metadata:{fromCache,hasPendingWrites:false}});
  const grant=async()=>{
    store.acceptShared(snapshot());
    const l=listeners.at(-1);
    assert.ok(l&&!l.stopped);
    l.receive({metadata:{fromCache:false,hasPendingWrites:false},exists:()=>true,data:()=>({text:JSON.stringify({key,markers:[]})})});
    await flush();
    assert.deepEqual(snapshots.at(-1).map(row=>row.id),[id]);
  };
  return {state,store,snapshots,errors,listeners,decrypts,snapshot,grant,unwatch};
}

test('failed recipient stream invalidates old sector grants and accepts a fresh verified snapshot', async t=>{
  const f=fixture();t.after(f.unwatch);
  await f.grant();
  const old=f.listeners.at(-1);
  f.store.sharedFailure({code:'permission-denied',message:'Доступ не подтверждён'});
  await flush();
  assert.deepEqual(f.snapshots.at(-1),[],'no stale terrain access after authoritative stream error');
  assert.equal(old.stopped,true);
  await assert.rejects(f.store.api.decrypt(id,new Uint8Array(32)),/Сектор пока не открыт/);
  old.receive({metadata:{fromCache:false,hasPendingWrites:false},exists:()=>true,data:()=>({text:JSON.stringify({key,markers:[]})})});
  await flush();
  assert.deepEqual(f.snapshots.at(-1),[],'late payload callbacks must not restore a failed grant');
  await f.grant();
  assert.notEqual(f.listeners.at(-1),old);
});

test('a late decrypt from a revoked sector cannot succeed after the same key is granted again',async t=>{
  const f=fixture();t.after(f.unwatch);
  await f.grant();
  const old=f.store.api.decrypt(id,new Uint8Array(32));
  const rejected=assert.rejects(old,/Доступ к сектору изменился/);
  await flush();
  assert.equal(f.decrypts.length,1);
  f.store.acceptShared(f.snapshot(false));
  await flush();
  await f.grant();
  f.decrypts[0](new Uint8Array([9]).buffer);
  await rejected;
  const fresh=f.store.api.decrypt(id,new Uint8Array(32));
  await flush();
  f.decrypts[1](new Uint8Array([8]).buffer);
  assert.deepEqual(new Uint8Array(await fresh),new Uint8Array([8]));
});

test('payload key disappearance and restoration invalidates a previous decrypt without evicting normal marker-only updates', async t=>{
  const f=fixture();t.after(f.unwatch);
  await f.grant();
  const l=f.listeners.at(-1), payload=()=>({metadata:{fromCache:false,hasPendingWrites:false},exists:()=>true,data:()=>({text:JSON.stringify({key,markers:[]})})});
  const old=f.store.api.decrypt(id,new Uint8Array(32));
  const rejected=assert.rejects(old,/Доступ к сектору изменился/);
  await flush();
  l.receive({metadata:{fromCache:false,hasPendingWrites:false},exists:()=>false});
  l.receive(payload());
  f.decrypts[0](new Uint8Array([9]).buffer);
  await rejected;
  const fresh=f.store.api.decrypt(id,new Uint8Array(32));
  await flush();
  l.receive(payload()); // another confirmed snapshot, same key
  f.decrypts[1](new Uint8Array([8]).buffer);
  assert.deepEqual(new Uint8Array(await fresh),new Uint8Array([8]));
});
