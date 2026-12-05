'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const economySource = readFileSync(join(__dirname, '..', 'squad-economy.js'), 'utf8');
const developmentSource = readFileSync(join(__dirname, '..', 'squad-development.js'), 'utf8');

function fixture() {
  const window = {};
  const document = { createElement:()=>({addEventListener(){}}),body:{append(){}},addEventListener(){} };
  function load(source) {
    new Function('window','document','esc','isMaster','BLD','LLDevelopment',source)(
      window,document,String,()=>true,{ farm:['','Ферма',''],well:['','Колодец',''],shop:['','Мастерская',''] },window.LLDevelopment,
    );
  }
  load(developmentSource);
  load(economySource);
  return { ...window.LLEconomy, render:s=>window.LLDevelopment.render(s,'Экономика') };
}

test('the economy handles a fractional balance exactly and detects exhausted provisions', () => {
  const api=fixture(), squad={ mem:[{}],mor:80,r:{food:0.1,water:5},dossier:{
    buildings:[{food:0.9}], resources:[{name:'Сплав',stock:0.1,production:0.2,consumption:0.3}],
  } };
  const rows=api.rows(squad);
  assert.equal(rows.find(r=>r.key==='food').balance,-0.1);
  const [after]=api.advance([squad]);
  assert.equal(after.r.food,0);
  assert.equal(after.mor,70);
  assert.equal(after.dossier.resources[0].stock,0);
  assert.equal(squad.r.food,0.1);
});

test('NPC projections explicitly show that resources will not be changed automatically', () => {
  const api=fixture(), squad={npc:1,mem:[{}],r:{food:10,water:8},dossier:{buildings:[{food:6}]}};
  const row=api.rows(squad).find(r=>r.key==='food');
  assert.equal(row.balance,5);
  assert.equal(row.nextStock,10);
  assert.match(api.render(squad),/не меняются автоматически/);
  assert.deepEqual(api.advance([squad]),[squad]);
});

test('empty legacy slots do not consume food, and the old headcount is explained', () => {
  const api=fixture(), squad={mem:[null,{id:'a'},false],r:{food:20,water:20,f:7}};
  assert.equal(api.rows(squad).find(r=>r.key==='food').consumption,1);
  const legacy={...squad,mem:[null],dossier:{settlements:[{id:'a',name:'Мост',population:3}]}};
  assert.equal(api.rows(legacy).find(r=>r.key==='food').consumption,7);
  assert.match(api.render(legacy),/Вне учтённого населения: 4/);
});

test('overall and settlement forecasts use the same list of legacy buildings', () => {
  const api=fixture(), squad={r:{food:3,water:7},b:{farm:2,well:-1,shop:1}};
  const rows=api.rows(squad);
  assert.equal(rows.find(r=>r.key==='food').production,8);
  assert.equal(rows.find(r=>r.key==='water').production,0);
  const [after]=api.advance([squad]);
  assert.equal(after.r.water,7);
});
