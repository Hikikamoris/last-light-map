const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const app = fs.readFileSync(path.join(__dirname, '../app.html'), 'utf8');
const read = (a,b) => app.slice(app.indexOf(a), app.indexOf(b,app.indexOf(a)+a.length));

function editor() {
  const events={}, dom={}, logs=[];
  const code=read('function snap()','function ico2(')+read('function SO()','function del1(')+
    read('function insertZoneVertex(','function simplifyZone(')+read('function pointInZone(','function emClick(')+
    read("$('ed2').addEventListener('click'","document.addEventListener('keydown',function(e){if(location.hash!=='#editor'");
  const state=new Function('events','dom','logs',`
    var D={lines:[],zones:[],labels:[],pts:[{id:'p',x:5,y:5,n:'Склад'}],zoneTypes:[]},UND=[],RED=[],SELO={k:'pts',id:'p'},VIS={},TOOL='sel',VACT='',H=100;
    const save=()=>logs.push('save'),refresh=()=>{},lite=()=>{},handles=()=>{},insp=()=>{},drawFeat=()=>{},drawEPts=()=>{},drawTop=()=>{},toast=(v)=>logs.push(v),uid=()=>'copy',toLL=p=>[H-p[1],p[0]];
    const EM={latLngToContainerPoint:p=>Array.isArray(p)?{x:p[1],y:p[0]}:{x:p.lng,y:p.lat}};
    const del1=(kind,id)=>logs.push([kind,id]), $=id=>id==='ed2'?{addEventListener:(type,fn)=>events[type]=fn}:dom[id];
    `+code+`
    return {D,VIS,parseMapImport,snap,undo,redo,insertZoneVertex,selectAt,eraseZoneAt,get RED(){return RED},get selection(){return SELO},select(zone){SELO={k:'zones',id:zone.id};VACT='add'}};
  `)(events,dom,logs);
  const target=(key,value)=>({closest(){return this},getAttribute(name){return name===key?value:null}});
  return {state,logs,events,dom,target,click(key,value){events.click({target:target(key,value),preventDefault(){}})}};
}

test('copying an object writes the updated map draft before leaving the editor',()=>{
  const f=editor();
  f.click('data-ia','dup');
  assert.equal(f.state.D.pts.length,2);
  assert.deepEqual(f.logs,['save']);
  assert.deepEqual(f.state.selection,{k:'pts',id:'copy'});
});

test('invalid map imports do not edit the draft or consume redo history',()=>{
  const f=editor(),map=f.state.snap();
  f.state.RED.push(map);
  f.dom.emod={style:{display:'flex'}};
  for (const raw of ['{}','null','{"l":[],"z":[{"pts":[]}],"b":[],"p":[]}','{"l":[],"z":[],"b":[],"p":[{"x":"-","y":1}]}']) {
    f.dom.emt={value:raw};
    f.click('data-ie','imp');
    assert.equal(f.state.snap(),map);
    assert.deepEqual(f.state.RED,[map]);
    assert.equal(f.dom.emod.style.display,'flex');
  }
  assert.ok(f.logs.every(text=>text.startsWith('Не удалось импортировать')));
  f.dom.emt={value:'{"l":[],"z":[],"b":[],"p":[{"id":"old","x":"1.5","y":"2"}]}'};
  f.click('data-ie','imp');
  assert.deepEqual(f.state.D.pts,[{id:'old',x:1.5,y:2}]);
  assert.equal(f.dom.emod.style.display,'none');
});

test('turning off a layer deselects its object and prevents hidden hits and erased zones',()=>{
  const f=editor();
  f.state.D.zones=[{id:'z',pts:[[0,0],[20,0],[20,20],[0,20]]}];
  f.click('data-iv','pts');
  f.click('data-iv','zones');
  assert.equal(f.state.selection,null);
  assert.equal(f.state.selectAt({lat:95,lng:5}),null);
  assert.equal(f.state.eraseZoneAt(10,10),false);
  assert.equal(f.state.D.zones.length,1);
  f.click('data-iv','zones');
  assert.equal(f.state.eraseZoneAt(10,10),true);
  assert.deepEqual(f.logs.at(-1),['zones','z']);
});

test('rewriting the same inspector value preserves redo; a real edit creates one undo per field session',()=>{
  const f=editor(),input=f.target('data-ip','n');
  f.state.RED.push(f.state.snap());
  f.events.focusin?.({target:input});
  input.value='Склад';
  f.events.input({target:input});
  assert.equal(f.state.RED.length,1);
  input.value='Н';
  f.events.input({target:input});
  input.value='Новый склад';
  f.events.input({target:input});
  assert.equal(f.state.RED.length,0);
  assert.equal(f.state.D.pts[0].n,'Новый склад');
  f.state.undo();
  assert.equal(f.state.D.pts[0].n,'Склад');
});

test('insertion exactly at a vertex is a no-op, but a distinct point is saved',()=>{
  const f=editor(), zone={id:'z',pts:[[0,0],[20,0],[20,20]]};
  f.state.select(zone);
  assert.equal(f.state.insertZoneVertex(zone,{lng:0,lat:100}),false);
  assert.equal(zone.pts.length,3);
  assert.equal(f.state.insertZoneVertex(zone,{lng:10,lat:100}),true);
  assert.deepEqual(zone.pts,[[0,0],[10,0],[20,0],[20,20]]);
  assert.ok(f.logs.includes('save'));
});

test('local restore accepts legacy copies with missing rules, and rejects broken rule rows',()=>{
  const parse=new Function(read('function readLocalBackup(raw)','function restoreLocalBackupFile(')+'return readLocalBackup;')();
  const raw={turn:4,squads:[],posts:[],pts:[]};
  for(const rules of [{length:0},[null],[['Без текста']],[['Заголовок', {}]]]){
    assert.throws(()=>parse(JSON.stringify({...raw,rules})),/bad backup/);
  }
  assert.equal(parse(JSON.stringify(raw)).rules,undefined);
  assert.deepEqual(parse(JSON.stringify({...raw,rules:[['Раздел','Текст']]})).rules,[['Раздел','Текст']]);
});

test('the map wrapper forwards section fragments without changing the app file or cache token',()=>{
  const html=fs.readFileSync(path.join(__dirname,'../map/index.html'),'utf8'), code=html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const base='https://example.test/last-light-map/app.html?v=xyz#map';
  for(const hash of ['#rules','']){
    const frame={src:base};
    new Function('document','location',code)({getElementById:()=>frame},{hash});
    assert.equal(frame.src,base.replace('#map',hash||'#map'));
  }
});

test('rules use keyboard-focusable links and restore focus after selection',()=>{
  const els={root:{innerHTML:'',addEventListener(type,fn){this.select=fn},querySelector(){return {focus(){els.focusCount++}}}},focusCount:0};
  const link={dataset:{r:'1'}},doc={activeElement:link};
  new Function('$','RS','RS0','window','esc','document',
    'var rs=0;'+read('function rRules()','// профиль')+'rRules();'
  )(()=>els.root,[['Первый','A'],['Второй','Б']],[],{},String,doc);
  assert.match(els.root.innerHTML,/<a href="#rules" data-r="1"/);
  let prevented=false;
  els.root.select({target:{closest:()=>link},preventDefault(){prevented=true}});
  assert.equal(prevented,true);
  assert.equal(els.focusCount,1);
  assert.match(els.root.innerHTML,/<h2[^>]*>Второй/);
});
