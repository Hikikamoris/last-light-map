'use strict';

const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const {test}=require('node:test');

test('Firestore emulator: closed reconnaissance keys and markers require a master or an active selected player', {
  skip:!process.env.FIRESTORE_EMULATOR_HOST, timeout:30000
}, async()=>{
  const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
  const {doc,setDoc,getDocFromServer,updateDoc}=require('firebase/firestore');
  const env=await initializeTestEnvironment({projectId:'demo-last-light-recon',firestore:{
    rules:readFileSync(join(__dirname,'..','firestore.rules'),'utf8')
  }});
  try {
    const sector='recon-v1-r-1c1', normal='selected-notice';
    const payload={text:JSON.stringify({key:Buffer.alloc(32,7).toString('base64'),markers:[]})};
    await env.withSecurityRulesDisabled(async context=>{
      const db=context.firestore();
      for(const [uid,role,status] of [['host','master','active'],['owner','owner','active'],
        ['alice','player','active'],['bob','player','visitor'],['other','player','active']]){
        await setDoc(doc(db,'users',uid),{uid,role,status});
      }
      await setDoc(doc(db,'broadcasts',sector),{channel:'Разведка карты',audience:'selected',visibleTo:['alice','bob']});
      await setDoc(doc(db,'broadcasts',sector,'comments','atlas'),payload);
      await setDoc(doc(db,'broadcasts',normal),{channel:'События',audience:'selected',visibleTo:['bob']});
      await setDoc(doc(db,'broadcasts',normal,'comments','ordinary'),{text:'Обычное сообщение'});
    });
    const connection=uid=>uid?env.authenticatedContext(uid).firestore():env.unauthenticatedContext().firestore();
    const read=(uid,id=sector,child='atlas')=>getDocFromServer(doc(connection(uid),'broadcasts',id,'comments',child));
    for(const uid of ['host','owner','alice']) assert.equal((await assertSucceeds(read(uid))).data().text,payload.text);
    for(const uid of ['bob','other',null]) await assertFails(read(uid));
    assert.equal((await assertSucceeds(read('bob',normal,'ordinary'))).data().text,'Обычное сообщение');
    await env.withSecurityRulesDisabled(async context=>{
      await updateDoc(doc(context.firestore(),'users','alice'),{status:'visitor'});
    });
    await assertFails(read('alice'));
    await env.withSecurityRulesDisabled(async context=>{
      await updateDoc(doc(context.firestore(),'users','alice'),{status:'active'});
    });
    await assertSucceeds(read('alice'));
    await env.withSecurityRulesDisabled(async context=>{
      await updateDoc(doc(context.firestore(),'broadcasts',sector),{visibleTo:['bob']});
    });
    await assertFails(read('alice'));
  } finally {await env.cleanup();}
});
