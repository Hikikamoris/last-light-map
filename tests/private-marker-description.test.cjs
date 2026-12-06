const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const file = name => fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const social = file('rp-social.js');
const source = social.slice(social.indexOf('  function normalizeStudioShape'),social.indexOf('  function studioSnapshot'));
const studio = new Function(source+'return {write:privateMarkerDesign,read:privateMarkerContent,parse:parseStudioDesign};')();
const firebase = file('firebase-auth.js').replace(/^import .*\r?\n/gm,'').split('const config = window.')[0];
const original = 'А'.repeat(590)+' КОНЕЦ ОПИСАНИЯ';
const template=JSON.stringify({v:1,shapes:[{t:'c',x:50,y:50,s:10,fill:true}]});

function fixture() {
  const writes=[];
  const deps={collection:(_,name)=>name,doc:(col)=>col+'/test-id',serverTimestamp:()=>1,
    setDoc:async(key,marker)=>{writes.push({key,marker});}};
  const api=new Function('window','deps',`const createReconStore=()=>({api:{}}); ${firebase}
    db={};state.user={uid:'owner'};state.profile={role:'owner'};({doc,collection,setDoc,serverTimestamp}=deps);return api;`)({},deps);
  return {api,writes};
}
const base={x:100,y:100,visibleTo:['selected-player']};

test('new markers keep the exact Cyrillic description and design in separate fields',async()=>{
  assert.equal(original.length,605);
  const {api,writes}=fixture();
  await api.createPrivateMarker({...base,description:original,design:studio.write(template)});
  const stored=writes[0].marker;
  assert.equal(stored.description,original);
  assert.deepEqual(stored.visibleTo,['selected-player']);
  assert.deepEqual(studio.read(stored),{description:original,shapes:studio.parse(template)});
  assert.notEqual(stored.design,stored.description);
});

test('new marker can hold the maximum supported drawing and full multilingual description',async()=>{
  const design=studio.write({v:1,shapes:Array.from({length:20},()=>({t:'p',s:18,fill:false,points:Array.from({length:240},()=>({x:100,y:100}))}))});
  assert.equal(design.length,87238);
  const description='🚩'.repeat(400)+'я'.repeat(198)+'  ';
  assert.equal(description.length,1000);
  const {api,writes}=fixture();
  await api.createPrivateMarker({...base,description,design});
  const rendered=studio.read(writes[0].marker);
  assert.equal(rendered.description,description);
  assert.equal(rendered.shapes.at(-1).points.length,240);
  await assert.rejects(api.createPrivateMarker({...base,description:description+'!',design}), /1000/);
  await assert.rejects(api.createPrivateMarker({...base,description,design:design+' '.repeat(3000)}), /слишком большой/);
  assert.equal(writes.length,1);
});

test('legacy LLD1 and plain legacy marks still render; new literal text is not interpreted as legacy',async()=>{
  const encoded='LLD1:06:Старыйc1e1ea0';
  assert.deepEqual(studio.read({description:encoded}),{description:'Старый',shapes:[{t:'c',x:50,y:50,s:10,r:0,fill:false}]});
  assert.deepEqual(studio.read({description:'Обычные слова'}),{description:'Обычные слова',shapes:null});
  const {api,writes}=fixture();
  await api.createPrivateMarker({...base,description:encoded,design:''});
  assert.deepEqual(studio.read(writes[0].marker),{description:encoded,shapes:null});
  await api.createPrivateMarker({...base,description:encoded});
  assert.equal(Object.hasOwn(writes[1].marker,'design'),false);
});
