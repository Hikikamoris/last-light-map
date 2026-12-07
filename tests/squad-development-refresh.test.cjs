'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','squad-development.js'),'utf8');
const escape=value=>String(value).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function fixture(){
 const handlers={},dialogHandlers={},writes=[],error={textContent:''},world={squads:[{id:'a',n:'Альфа',dossier:{}},{id:'b',n:'Маяк'},{id:'c',n:'Роща'}]};
 const values={};
 const inputs=()=>Object.entries(values).map(([key,value])=>({dataset:{key},type:'text',value,closest:()=>null}));
 const dialog={dataset:{},open:false,showModal(){this.open=true},close(){this.open=false},
  querySelector(selector){return selector==='[data-dev-error]'?error:selector==='[data-dev-fields]'?{dataset:{devFields:''},querySelectorAll:inputs}:null},
  querySelectorAll:()=>[],addEventListener:(type,fn)=>{dialogHandlers[type]=fn}};
 const document={openTrade:[],querySelectorAll(){return this.openTrade},createElement:()=>dialog,body:{append(){}},addEventListener:(type,fn)=>{handlers[type]=fn}};
 const window={LLAuthState:{user:{uid:'master-a'}}};
 window.LLAuth={async updateSquadDossier(id,patch){writes.push(patch.dossier);return {...world.squads[0],...patch}}};
 new Function('document','window','D','esc','isMaster','LLSquadDossier','rState','LLAuth','worldSyncReady','worldCloudExists','save','toast','confirm','BLD',source)(
  document,window,world,escape,()=>true,{squad:()=>world.squads[0]},()=>{},window.LLAuth,true,true,()=>{},()=>{},()=>true,{});
 return {world,window,document,dialog,values,error,writes,
   click:async(dev,index)=>handlers.click({target:{closest:()=>({hasAttribute:()=>false,dataset:{dev,index:String(index)}})}}),
   submit:async()=>dialogHandlers.submit({preventDefault(){}}),
   render:tab=>window.LLDevelopment.render(world.squads[0],tab)};
}

test('saving an inferred diplomatic contact does not freeze unrelated inferred contacts',async()=>{
 const f=fixture();
 await f.click('contact',0);
 Object.assign(f.values,{name:'Маяк',facts:'Установлен контакт'});
 await f.submit();
 assert.deepEqual(f.writes[0].contacts.map(c=>c.squadId),['b']);
 f.world.squads[2].n='Новая роща';
 assert.match(f.render('Дипломатия'),/<b>Новая роща<\/b>/);
 await f.click('delete-contact',0);
 assert.deepEqual(f.writes[1].contacts,[]);
 assert.deepEqual(f.writes[1].hiddenContactIds,['b']);
 assert.match(f.render('Дипломатия'),/<b>Новая роща<\/b>/);
 assert.doesNotMatch(f.render('Дипломатия'),/<b>Маяк<\/b>/);
});

test('with no settlements the master can add the first unassigned building',async()=>{
 const f=fixture();
 assert.match(f.render('Поселения'),/data-dev="building" data-index="-1"/);
 await f.click('building',-1);
 assert.match(f.dialog.innerHTML,/<option value="">Вне поселения<\/option>/);
 Object.assign(f.values,{name:'Мастерская',settlementId:''});
 await f.submit();
 assert.deepEqual(f.writes[0].buildings.map(({name,settlementId,location})=>[name,settlementId,location]),[['Мастерская','','']]);
});

test('a whitespace-only settlement name is rejected without closing or saving the form',async()=>{
 const f=fixture();
 await f.click('settlement',-1);
 f.values.name=' \u00a0  ';
 await f.submit();
 assert.deepEqual(f.writes,[]);
 assert.equal(f.dialog.open,true);
 assert.match(f.error.textContent,/Введите название поселения/);
});

test('expanded route risks follow the matching contract after reorder, not another account or duplicate',()=>{
 const f=fixture(),d=f.world.squads[0].dossier;
 d.trade=[{name:'Договор А',route:'Север'},{name:'Договор Б',route:'Юг'}];
 const markup=f.render('Торговля');
 const pair=/<details class="dev-threats" data-dev-trade-key="([^"]*)" data-dev-trade-scope="([^"]*)"/g;
 const attrs=Array.from(markup.matchAll(pair));
 assert.equal(attrs.length,2);
 const unescape=value=>value.replace(/&quot;/g,'"');
 f.document.openTrade=[{dataset:{devTradeKey:unescape(attrs[1][1]),devTradeScope:unescape(attrs[1][2])}}];
 d.trade.reverse();
 const rerender=f.render('Торговля');
 const details=Array.from(rerender.matchAll(/<details class="dev-threats"[^>]*>/g),r=>r[0]);
 assert.deepEqual(details.map(t=>t.endsWith(' open>')),[true,false]);
 f.window.LLAuthState.user.uid='another-master';
 assert.doesNotMatch(f.render('Торговля'),/ open>/);
 f.window.LLAuthState.user.uid='master-a';
 d.trade.push({...d.trade[0]});
 assert.doesNotMatch(f.render('Торговля'),/ open>/);
});
