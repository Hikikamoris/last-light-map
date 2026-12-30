'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const local=/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||'');

test('DEI / real Firestore rules and recon-store grant, transfer and revoke a simulated sector and its 3D pin', {skip:!local},async()=>{
  const {initializeTestEnvironment,assertFails,assertSucceeds}=require('@firebase/rules-unit-testing');
  const {doc,setDoc,getDocFromServer,updateDoc,runTransaction,serverTimestamp}=require('firebase/firestore');
  const read=file=>fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
  // No bootstrap module or real data. Only the original sector mutation code
  // is needed for this isolated rules test.
  const source=read('recon-store.js').replace(/^import .*$/gm,'').replace(/^export /gm,'');
  const createStore=new Function(source+'\nreturn createReconStore;')();
  const env=await initializeTestEnvironment({projectId:'demo-dei-3d-access',firestore:{rules:read('firestore.rules')}});
  try {
    await env.withSecurityRulesDisabled(async context=>{
      const db=context.firestore();
      for(const uid of ['owner','a','b'])await setDoc(doc(db,'users',uid),{
        uid,role:uid==='owner'?'master':'player',status:'active'
      });
    });
    const host=env.authenticatedContext('owner').firestore();
    const [a,b]=['a','b'].map(id=>env.authenticatedContext(id).firestore());
    const guest=env.unauthenticatedContext().firestore();
    const id='r-1c2';
    const grant=db=>doc(db,'broadcasts','recon-v1-'+id);
    const payload=db=>doc(grant(db),'comments','atlas');
    const api=createStore(()=>({db:host,doc,runTransaction,serverTimestamp,
      state:{user:{uid:'owner'},profile:{role:'master'}}})).api;
    await setDoc(grant(host),{authorUid:'owner',senderName:'Демо',channel:'Разведка карты',
      text:'Тестовый сектор',audience:'selected',visibleTo:[null],status:'Событие'});
    await setDoc(payload(host),{authorUid:'owner',displayName:'Тест',text:JSON.stringify({
      key:Buffer.alloc(32,42).toString('base64'),markers:[]})});
    const hidden=async db=>{
      await assertFails(getDocFromServer(grant(db)));
      await assertFails(getDocFromServer(payload(db)));
    };
    const pin={id:'training',x:401.25,y:-42.625,title:'Метка из редактора'};
    await api.updateMarkers(id,[pin],[]);
    const check=async db=>{
      const snap=await assertSucceeds(getDocFromServer(payload(db)));
      const [row]=JSON.parse(snap.data().text).markers;
      assert.deepEqual([row.id,row.x,row.y],[pin.id,pin.x,pin.y]);
    };
    await check(host);await hidden(a);await hidden(guest);
    await api.setAudience(id,['a'],[]);
    await check(a);await hidden(b);
    await assertFails(updateDoc(grant(b),{visibleTo:['b']}));
    await api.setAudience(id,['b'],['a']);
    await hidden(a);await check(b);
    await api.setAudience(id,[],['b']);
    await hidden(b);await hidden(guest);await check(host);
  } finally {await env.cleanup();}
});
