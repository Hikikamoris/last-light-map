// Run from the repository root: node tests/settlement-links.test.cjs
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { deepEqual, equal } = require('node:assert/strict');

const checkSettlementLinks = async function test(source, scenario){
 const assert=(ok,detail)=>{if(!ok)throw Error(detail)};
 const legacyId="legacy:Старый форт";
 const affectedGroup={name:"Дозор",settlementId:legacyId,status:"active"};
 const affectedResource={name:"Запчасти",settlementId:legacyId,stock:14,production:3,consumption:1,adjustment:2};
 const unrelatedGroup={name:"Чужой дозор",settlementId:"st_other"};
 const generalResource={name:"Общие запчасти",settlementId:"",stock:5};
 const world={squads:[{id:"squad",statsRevision:1,dossier:{buildings:[{name:"Мастерская",location:"Старый форт"},{name:"Дозорная башня",location:"старый форт "},{name:"Склад",settlementId:"st_other"}],settlements:[{id:"st_other",name:"Другое поселение"}],combatGroups:[affectedGroup,unrelatedGroup],resources:[affectedResource,generalResource]}}]};
 const documentEvents={}, dialogEvents={}, forms={}, errors={};
 const rows=(values)=>({dataset:{},querySelectorAll:()=>Object.entries(values).map(([key,v])=>({dataset:{key},type:"text",value:v,closest:()=>null}))});
 const dialog={dataset:{},showModal(){},close(){},querySelector(k){return k==="[data-dev-error]"?errors:forms[k]},querySelectorAll(){return []},addEventListener(k,f){dialogEvents[k]=f}};
 const document={createElement:()=>dialog,body:{append(){}},addEventListener(k,f){documentEvents[k]=f}};
 const window={LLAuth:{async updateSquadDossier(id,patch,expected){
   assert(id===world.squads[0].id,"wrong squad");
   assert(JSON.stringify(expected.dossier)===JSON.stringify(world.squads[0].dossier),"optimistic check lost");
   if(rejectNextSave){rejectNextSave=false;throw Error("Связь прервалась");}
   return JSON.parse(JSON.stringify({...world.squads[0],...patch,statsRevision:world.squads[0].statsRevision+1}));
 }}};
 const dossier={squad:()=>world.squads[0]};
 let generated=0;
 let rejectNextSave=scenario==='retry';
 const names=["esc","document","window","isMaster","worldSyncReady","worldCloudExists","LLAuth","D","save","rState","toast","crypto","LLSquadDossier","confirm"];
 new Function(...names,source)(String,document,window,()=>true,true,true,window.LLAuth,world,()=>{},()=>{},()=>{},{randomUUID:()=>`test-${++generated}`},dossier,()=>true);
 const app=window.LLDevelopment;
 async function edit(index,name){
   forms["[data-dev-fields]"]=rows({name});forms["[data-settlement-economy]"]=rows({});
   await documentEvents.click({target:{closest:()=>({hasAttribute:()=>false,dataset:{dev:"settlement",index:String(index)}})}});
   await dialogEvents.submit({preventDefault(){}});
   if(scenario==='retry'&&index===1&&generated===1){
     equal(errors.textContent,"Связь прервалась");
     equal(world.squads[0].dossier.resources[0].settlementId,legacyId);
     errors.textContent="";
     await dialogEvents.submit({preventDefault(){}});
   }
   assert(!errors.textContent,errors.textContent);
 }
 if(scenario==='rename'||scenario==='delete'){
   const initial=world.squads[0].dossier;
   initial.settlements.unshift({id:'st_fort',name:'Старый форт'});
   initial.buildings.push({name:'Ферма',settlementId:'st_fort',location:'Старый форт',food:4}, {name:'Чужая ферма',settlementId:'st_other',location:'Старый форт'});
   initial.combatGroups[0].settlementId='st_fort';initial.resources[0].settlementId='st_fort';
   if(scenario==='rename')await edit(0,'Северный форт');
   else await documentEvents.click({target:{closest:()=>({hasAttribute:()=>false,dataset:{dev:'delete-settlement',index:'0'}})}});
   const squad=world.squads[0], saved=squad.dossier, places=app.settlements(squad);
   const linked=[saved.buildings[0],saved.buildings[1],saved.buildings[3]];
   const expectedId=scenario==='rename'?'st_fort':'';
   equal(places.some(p=>p.name==='Старый форт'),false);
   for(const building of linked){
     equal(building.settlementId,expectedId);
     equal(building.location,scenario==='rename'?'Северный форт':'');
     equal(app.buildingSettlement(building,places)?.id,expectedId||undefined);
   }
   equal(saved.buildings.length,initial.buildings.length);
   equal(saved.buildings[3].food,4);
   deepEqual(saved.buildings[4],initial.buildings[4]);
   equal(saved.combatGroups[0].settlementId,expectedId);
   equal(saved.resources[0].settlementId,expectedId);
   return;
 }
 assert(app.settlements(world.squads[0]).some(p=>p.id===legacyId),"fixture missing inferred settlement");
 await edit(1,"Новый форт");
 let squad=world.squads[0], d=squad.dossier, saved=d.settlements.find(p=>p.name==="Новый форт");
 assert(saved?.id===(scenario==='retry'?"st_test2":"st_test1")&&!saved.legacy,"permanent settlement missing");
 assert(d.buildings.slice(0,2).every(b=>app.buildingSettlement(b,app.settlements(squad))?.id===saved.id&&b.location==="Новый форт"),"buildings lost");
 assert(d.combatGroups[0].settlementId===saved.id,"group lost its settlement");
 assert(d.resources[0].settlementId===saved.id,"resource lost its settlement");
 assert(JSON.stringify(d.resources[0])===JSON.stringify({...affectedResource,settlementId:saved.id}),"resource values changed");
 assert(JSON.stringify(d.combatGroups[1])===JSON.stringify(unrelatedGroup)&&JSON.stringify(d.resources[1])===JSON.stringify(generalResource)&&d.buildings[2].settlementId==="st_other","unrelated references changed");
 await edit(1,"Форт");
 assert(world.squads[0].dossier.settlements[1].id===saved.id&&world.squads[0].dossier.combatGroups[0].settlementId===saved.id,"editing configured settlement changed its ID");
};

test('configuring an inferred settlement preserves related records', async () => {
  await checkSettlementLinks(readFileSync(join(__dirname, '..', 'squad-development.js'), 'utf8'));
});

for (const [scenario, message] of [
  ['rename','renaming a saved settlement keeps buildings linked by the old name'],
  ['delete','deleting a saved settlement with old building links does not recreate it'],
]) {
  test(message, async () => {
    await checkSettlementLinks(readFileSync(join(__dirname, '..', 'squad-development.js'), 'utf8'), scenario);
  });
}

test("retrying a failed settlement save keeps buildings, groups and resources linked", async () => {
  await checkSettlementLinks(readFileSync(join(__dirname, "..", "squad-development.js"), "utf8"), "retry");
});
