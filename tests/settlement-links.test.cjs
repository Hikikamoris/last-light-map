// Run from the repository root: node tests/settlement-links.test.cjs
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const checkSettlementLinks = async function test(source){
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
   return JSON.parse(JSON.stringify({...world.squads[0],...patch,statsRevision:world.squads[0].statsRevision+1}));
 }}};
 const dossier={squad:()=>world.squads[0]};
 let generated=0;
 const names=["esc","document","window","isMaster","worldSyncReady","worldCloudExists","LLAuth","D","save","rState","toast","crypto","LLSquadDossier"];
 new Function(...names,source)(String,document,window,()=>true,true,true,window.LLAuth,world,()=>{},()=>{},()=>{},{randomUUID:()=>`test-${++generated}`},dossier);
 const app=window.LLDevelopment;
 async function edit(index,name){
   forms["[data-dev-fields]"]=rows({name});forms["[data-settlement-economy]"]=rows({});
   await documentEvents.click({target:{closest:()=>({hasAttribute:()=>false,dataset:{dev:"settlement",index:String(index)}})}});
   await dialogEvents.submit({preventDefault(){}});
   assert(!errors.textContent,errors.textContent);
 }
 assert(app.settlements(world.squads[0]).some(p=>p.id===legacyId),"fixture missing inferred settlement");
 await edit(1,"Новый форт");
 let squad=world.squads[0], d=squad.dossier, saved=d.settlements.find(p=>p.name==="Новый форт");
 assert(saved?.id==="st_test1"&&!saved.legacy,"permanent settlement missing");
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
