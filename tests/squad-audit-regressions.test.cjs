'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const source=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');

function development() {
  const events={}, dialog={showModal(){},addEventListener(){}}, window={};
  const squad={id:'a',dossier:{settlements:[{id:'p',name:'Север'}],buildings:[{name:'Ферма',location:' север '}],contacts:[{name:'Один'},{name:'Два'},{name:'Три'}]}};
  const document={createElement:()=>dialog,body:{append(){}},addEventListener:(type,fn)=>{events[type]=fn}};
  new Function('document','window','D','esc','isMaster','LLSquadDossier','rState',source('squad-development.js'))(
    document,window,{squads:[squad]},String,()=>true,{squad:()=>squad},()=>{}
  );
  async function click(attr,dataset) {return events.click({target:{closest:()=>({hasAttribute:name=>name===attr,dataset})}});}
  return {squad,dialog,click,render:tab=>window.LLDevelopment.render(squad,tab)};
}

test('editing a building preselects the same normalized legacy settlement shown on its card',async()=>{
  const f=development();
  await f.click('data-dev',{dev:'building',index:'0'});
  assert.match(f.dialog.innerHTML,/<option value="p" selected>Север/);
});

test('the open diplomacy contact follows its identity when a preceding entry disappears',async()=>{
  const f=development();
  await f.click('data-dev-contact',{devContact:'1'});
  f.squad.dossier.contacts.shift();
  assert.match(f.render('Дипломатия'),/<h3>Два<\/h3>/);
  assert.doesNotMatch(f.render('Дипломатия'),/<h3>Три<\/h3>/);
});

test('last assignment rolls forward, without overwriting an explicit manual correction',()=>{
  const combat=source('squad-combat.js');
  const rule=combat.match(/if\(ed\.v\.currentTask&&.*?v\.lastTask=ed\.v\.currentTask;/)[0];
  const apply=new Function('ed','v',rule+'return v.lastTask;');
  const ed={v:{currentTask:'Б',lastTask:'А'}};
  assert.equal(apply(ed,{currentTask:'В',lastTask:'А'}),'Б');
  assert.equal(apply(ed,{currentTask:'',lastTask:'А'}),'Б');
  assert.equal(apply(ed,{currentTask:'В',lastTask:'Уточнение'}),'Уточнение');
  assert.equal(apply(ed,{currentTask:'Б',lastTask:'А'}),'А');
});

function dossier() {
  const markup={querySelector(){return null},classList:{add(){},remove(){}},querySelectorAll(selector){
    if(selector.includes('[open]'))return this.details.filter(detail=>detail.open);
    return this.details;
  },details:[],set innerHTML(html){
    this.html=html;
    this.details=Array.from(html.matchAll(/<details data-task-details="([^"]+)"/g),m=>({open:false,dataset:{taskDetails:m[1]}}));
  }};
  const document={createElement:()=>({setAttribute(){},addEventListener(){}}),body:{append(){}},getElementById:()=>markup,addEventListener(){}};
  const window={addEventListener(){}},auth={user:{uid:'player'}};
  const squad={id:'one',dossier:{tasks:[{id:'before',title:'Прежде',type:'story'}, {id:'active',title:'Старый проект'}],events:[{title:'Запись',turn:1}]}};
  const handlers={};
  markup.addEventListener=(type,fn)=>{handlers[type]=fn};
  let tab='Задачи';
  const runtime=new Function('document','window','esc','D','LLAuthState','GAME_CLOCK','rState','ok','isMaster','isActivePlayer','me','sub','location',source('squad-dossier.js')+'return {setTab(tab){sub=tab}}')(
    document,window,v=>String(v).replace(/"/g,'&quot;'),{squads:[squad],log:[],turn:1},auth,null,()=>{},()=>true,()=>false,()=>true,()=>squad,tab,{hash:''});
  return {render:window.LLSquadDossier.render,markup,squad,auth,select(next,filter){
    tab=next;runtime.setTab(next);
    handlers.click({target:{closest:()=>({getAttribute:key=>key==='data-filter'?filter:tab==='Задачи'?'task-filter':'event-filter',hasAttribute:()=>false})}});
  }};
}

test('legacy assignments and events are included in their displayed default filters',()=>{
  const f=dossier();
  f.select('Задачи','project');
  assert.match(f.markup.html,/<h3>Старый проект<\/h3>/);
  assert.match(f.markup.html,/<strong>1<\/strong><span>Проект отряда/);
  assert.doesNotMatch(f.markup.html,/<h3>Прежде<\/h3>/);
  f.select('Хроника','squad');
  assert.match(f.markup.html,/<b>Запись<\/b>/);
});

test('expanded details survive rerenders and reordering but not a change of reader',()=>{
  const f=dossier();
  f.select('Задачи','all');
  f.markup.details[1].open=true;
  f.squad.dossier.tasks.reverse();
  f.squad.dossier.tasks[0].title='Переименованная задача';
  f.render();
  assert.deepEqual(f.markup.details.map(x=>x.open),[true,false]);
  f.auth.user.uid='another';
  f.render();
  assert.deepEqual(f.markup.details.map(x=>x.open),[false,false]);
});

test('an online event retries a failed portrait without recreating its DOM node',async()=>{
  let reads=0;
  const events={}, img={isConnected:true,dataset:{characterPortrait:'portrait_aaaaaaaaaa'},src:'',classList:{remove(){},add(){}}, title:'',
    getAttribute(attr){return this[attr]||null},
    removeAttribute(attr){if(attr==='data-loading')delete this.dataset.loading;else delete this[attr]}};
  const window={LLAuth:{async readCharacterPortrait(){
    if(++reads===1)throw Error('offline');
    return new Blob(['image']);
  }},addEventListener:(name,fn)=>{events[name]=fn}};
  const document={body:{},querySelectorAll:selector=>!selector.includes('data-loading')||img.dataset.loading==='error'?[img]:[]};
  const ObjectURL={createObjectURL:()=> 'blob:portrait'};
  new Function('document','window','LLAuthState','URL','MutationObserver',source('character-equipment.js'))(
    document,window,{user:{uid:'player'}},ObjectURL,class{observe(){}}
  );
  const settle=()=>new Promise(resolve=>setImmediate(resolve));
  window.LLCharacterEquipment.hydrate();
  await settle();
  assert.equal(img.dataset.loading,'error');
  window.LLCharacterEquipment.hydrate();
  await settle();
  assert.equal(reads,1);
  events.online();
  await settle();
  assert.equal(reads,2);
  assert.equal(img.src,'blob:portrait');
});
