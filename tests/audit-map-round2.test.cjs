const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const read = f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const app = read('app.html'), auth=read('firebase-auth.js');
const clip = (s,a,b) => s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)+a.length));
const mapGeometry = clip(app,'var TERRITORY_RADIUS_MIN','function drawMap(');
const settings = read('squad-settings.js');

function editor(){
 const D={zones:[],lines:[],labels:[],pts:[],zoneTypes:[],squads:[]};
 const polygons=[],notes=[],saves=[];
 return new Function('D','polygons','notes','saves',`
 var W=1280,H=715,TOOL='sel',VACT='',SELO=null,VIS={},UND=[],RED=[],TERRITORY_PANEL=false;
 const EM={latLngToContainerPoint:p=>Array.isArray(p)?{x:p[1],y:p[0]}:{x:p.lng,y:p.lat}};
 const L={DomEvent:{stopPropagation(){}},polygon(){
  const polygon={events:{},addTo(){return this},on(name,fn){this.events[name]=fn;return this}};
  polygons.push(polygon);return polygon;
 }};
 const uid=()=>'generated'+D.zones.length,save=()=>saves.push(true),refresh=()=>{},handles=()=>{},insp=()=>{},toast=t=>notes.push(t),setT=t=>{TOOL=t};
 const zoneStyle=()=>['Зона','#445566',.18],zoneColor=()=>zoneStyle()[1];
 `+mapGeometry+clip(app,'function toLL(','function ico2(')+
 clip(app,'function cent(','function drawSquadTerritoryGuides(')+clip(app,'function openSquadTerritory(','function drawFeat(')+
 clip(app,'function SO()','function handles(')+clip(app,'function insertZoneVertex(','function simplifyZone(')+clip(app,'function pointInZone(','function fi(')+
 clip(auth,'function inPublicMap(','function checkClockEditor(')+`
 return {D,polygons,saves,notes,emClick,openSquadTerritory,checkPublicGeometry,parseMapImport,squadTerritoryPoints,effectiveTerritoryRadius,
  draw(){drawOn({clearLayers(){}},true)},add(id){SELO={k:'zones',id};VACT='add'},state:()=>[SELO.id,VACT]};
 `)(D,polygons,notes,saves);
}

test('adding a vertex via map background or an overlapping Leaflet layer keeps the selected zone',()=>{
 for(const method of ['background','layer']){
  const e=editor(),a={id:'a',t:'terr',pts:[[0,0],[20,0],[20,20],[0,20]]},b={id:'b',t:'terr',pts:[[15,0],[30,0],[30,20],[15,20]]};
  e.D.zones.push(a,b);e.add('a');e.draw();
  const click=latlng=>method==='background'?e.emClick({latlng}):e.polygons[1].events.click({latlng});
  click({lat:700,lng:80});
  assert.deepEqual(e.state(),['a','add']);
  assert.deepEqual([a.pts.length,b.pts.length,e.saves.length],[4,4,0]);
  click({lat:711,lng:17});
  assert.deepEqual(e.state(),['a','']);
  assert.deepEqual([a.pts.length,b.pts.length,e.saves.length],[5,4,1]);
 }
});

test('rejects duplicate IDs in imported feature and zone-type lists; preserves legacy imports with no IDs',()=>{
 const e=editor(), base={l:[],z:[],b:[],p:[],zt:[]};
 const example={
  p:{x:1,y:2}, b:{x:1,y:2},l:{pts:[[0,0],[1,1]],t:'road'},
  z:{pts:[[0,0],[1,1],[0,1]]},zt:{name:'Мой тип'}
 };
 for(const [key,val] of Object.entries(example)){
  const input={...base,[key]:[{...val,id:'1'},{...val,id:1}]};
  assert.throws(()=>e.parseMapImport(JSON.stringify(input)),{code:'duplicate-map-id'});
 }
 const legacy=e.parseMapImport(JSON.stringify({...base,p:[example.p,{...example.p,x:50}]})).p;
 assert.equal(new Set(legacy.map(p=>p.id)).size,2);
 assert.ok(legacy.every(p=>typeof p.id==='string'&&p.id));
 assert.equal(e.parseMapImport(JSON.stringify({...base,p:[{...example.p,id:'same'}],z:[{...example.z,id:'same'}]})).p.length,1);
});

test('generated squad territories stay inside the public map bounds, including corners, without duplicate vertices',()=>{
 const e=editor();
 for(const [x,y] of [[1260,350],[0,0],[1280,715],[5,713],[5,5],[1279,1],[640,350]]){
  const squad={id:String(e.D.squads.length),name:'Тест',x,y,territoryRadius:145};
  e.D.squads.push(squad);
  e.openSquadTerritory(squad.id);
  const pts=e.D.zones.at(-1).pts;
  assert.ok(pts.length>=3);
  assert.equal(new Set(pts.map(p=>p.join(','))).size,pts.length);
  assert.ok(pts.every(([a,b])=>a>=0&&a<=1280&&b>=0&&b<=715));
 }
 assert.doesNotThrow(()=>e.checkPublicGeometry({squads:e.D.squads,mapJson:JSON.stringify(e.D)},null));
 e.D.squads.push({id:'outside',x:1300,y:350});const count=e.D.zones.length;
 e.openSquadTerritory('outside');assert.equal(e.D.zones.length,count);
 assert.match(e.notes.at(-1),/пределах основной карты/);
 assert.equal(e.squadTerritoryPoints(640,350,145,8).length,8);
});

async function settingsFixture(initialRadius){
 const D={squads:[{id:'one',n:'Форт',territoryRadius:initialRadius}]},sent=[],listeners={},nodes=new Map();
 const select=key=>{
  if(!nodes.has(key))nodes.set(key,{disabled:false,focus(){},elements:{set:{checked:true}}});
  return nodes.get(key);
 };
 const dialog={dataset:{},open:false,querySelector:select,querySelectorAll:()=>[],
  setAttribute(){},addEventListener(k,fn){listeners[k]=fn},
  showModal(){this.open=true},close(){this.open=false;listeners.close();}};
 const document={createElement:()=>dialog,body:{append(){}},addEventListener(){}};
 const window={addEventListener(){}};
 const auth={listUsers:async()=>[],listApplications:async()=>[],manageSquad:async payload=>{sent.push(payload);return payload}};
 var data={territoryRadius:'60',n:'Форт'};
 function FormData(){}
 FormData.prototype.forEach=function(fn){Object.entries(data).forEach(([k,v])=>fn(v,k))};
 new Function('D','document','window','LLAuth','FormData',`
   var W=1280,H=715,worldSyncReady=true,worldCloudExists=true,LLAuthState={user:{uid:'master'}};
   const isMaster=()=>true,esc=String,LLSquadDossier={squad:()=>D.squads[0],select(){}},save=()=>{},drawMap=()=>{},drawFeat=()=>{},drawLeg=()=>{},rState=()=>{},toast=()=>{};
   `+mapGeometry+settings)(D,document,window,auth,FormData);
 await window.LLSquadSettings.open(false);
 return {dialog,sent,nodes,data,listeners,submit:()=>listeners.submit({preventDefault(){}})};
}

test('squad radius settings share the map bounds and keep historical values unchanged on unrelated edits',async()=>{
 const e=editor();
 assert.deepEqual([e.effectiveTerritoryRadius(10),e.effectiveTerritoryRadius(100),e.effectiveTerritoryRadius(600)],[60,100,350]);
 const legacy=await settingsFixture(10);
 assert.match(legacy.dialog.innerHTML,/name="territoryRadius"[^>]*value="60"[^>]*min="60" max="350"/);
 assert.match(legacy.dialog.innerHTML,/прежнее значение 10 сохранится/);
 await legacy.submit();assert.equal(legacy.sent[0].territoryRadius,10);
 const changed=await settingsFixture(10);
 changed.listeners.input({target:{name:'territoryRadius'}});
 changed.data.territoryRadius='59';await changed.submit();assert.equal(changed.sent.length,0);
 changed.data.territoryRadius='120';await changed.submit();assert.equal(changed.sent[0].territoryRadius,120);
});
