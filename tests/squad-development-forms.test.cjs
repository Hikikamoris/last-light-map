const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const source = readFileSync(join(__dirname, '..', 'squad-development.js'), 'utf8');

function fixture() {
  const handlers = {}, dialogEvents = {}, writes = [], errors = {};
  const d = {settlements:[{id:'one',name:'Форт'}]};
  const world = {squads:[{id:'alpha',dossier:d}]};
  const form = (data) => ({
    dataset:{},
    querySelectorAll:()=>Object.entries(data).map(([key,value])=>({
      type:key==='name'?'text':'number',dataset:{key},value,closest:()=>null
    }))
  });
  let formData;
  const dialog = {
    dataset:{},showModal(){},close(){},
    querySelector(selector){
      if(selector==='[data-dev-error]')return errors;
      return form(selector==='[data-dev-fields]'?formData:{});
    },
    querySelectorAll(){return []},
    addEventListener(event, cb){dialogEvents[event]=cb}
  };
  const doc = {createElement:()=>dialog,body:{append(){}},addEventListener(event,cb){handlers[event]=cb}};
  const w = {LLAuth:{async updateSquadDossier(id,patch){
    writes.push(patch);
    return {id,...patch};
  }}};
  new Function('document','window','esc','D','isMaster','worldSyncReady','worldCloudExists','LLAuth','LLSquadDossier','save','rState','toast','BLD',source)(
    doc,w,String,world,()=>true,true,true,w.LLAuth,{squad:()=>world.squads[0]},()=>{},()=>{},()=>{},{}
  );
  async function editor(kind,index){
    await handlers.click({target:{closest:()=>({hasAttribute:()=>false,dataset:{dev:kind,index:String(index)}})}});
    return dialog.innerHTML;
  }
  return {
    writes, errors, editor,
    async submit(values){
      formData={name:'Форт',population:'',adults:'',children:'',wounded:'',...values};
      await editor('settlement',0);
      await dialogEvents.submit({preventDefault(){}});
    },
    trade(data){return w.LLDevelopment.render({dossier:{trade:[{name:'Договор',...data}]}},'Торговля');}
  };
}

test('population limits reject an oversized group even with the other field empty', async()=>{
  for (const [adults,children,wounded] of [['12','',''],['','12',''],['6','5',''],['','','12']]) {
    const f=fixture();
    await f.submit({population:'10',adults,children,wounded});
    assert.equal(f.writes.length,0);
    assert.match(f.errors.textContent,/Проверьте численность/);
  }
});

test('partial population data can be saved when within the stated total or no total is set', async()=>{
  for (const [population,adults] of [['10','10'],['','12']]) {
    const f=fixture();
    await f.submit({population,adults});
    assert.equal(f.writes.length,1);
    const saved=f.writes[0].dossier.settlements[0];
    assert.equal(saved.adults,Number(adults));
    assert.equal(saved.children,null);
  }
});

test('a trade deal with no risk estimate does not show a measured risk of zero',()=>{
  const f=fixture();
  for (const data of [{},{risk:null},{risk:''},{risk:'  '},{risk:'неизвестно'}]) {
    const html=f.trade(data);
    assert.match(html,/Риск не указан/);
    assert.doesNotMatch(html,/dev-riskbar|0%/);
  }
  assert.match(f.trade({risk:0}),/Низкая · 0%/);
  assert.match(f.trade({risk:'0'}),/Низкая · 0%/);
  assert.match(f.trade({risk:70}),/Высокая · 70%/);
});

function inputMarkup(html,key) {
  return html.match(new RegExp('<input data-key="'+key+'"[^>]*>'))?.[0]||'';
}

test('building production accepts fractions while the number of buildings stays integral',async()=>{
  const html=await fixture().editor('building',-1);
  for(const key of ['food','water','mats'])assert.match(inputMarkup(html,key),/step="any"/);
  assert.match(inputMarkup(html,'quantity'),/min="1"/);
  assert.doesNotMatch(inputMarkup(html,'quantity'),/step="any"/);
});

test('settlement adjustments accept fractions while population fields stay integral',async()=>{
  const html=await fixture().editor('settlement',0);
  for(const key of ['food','water','mats','ammo','meds','fuel','equipment'])assert.match(inputMarkup(html,key),/step="any"/);
  assert.match(inputMarkup(html,'population'),/min="0"/);
  assert.doesNotMatch(inputMarkup(html,'population'),/step="any"/);
});
