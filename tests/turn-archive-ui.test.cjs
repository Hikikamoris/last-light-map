'use strict';

const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const html = readFileSync(join(__dirname, '..', 'app.html'), 'utf8');
const clockForms = html.slice(html.indexOf('var clockEditor=null;'), html.indexOf('function isMaster()'));
const archive = readFileSync(join(__dirname, '..', 'turn-saves.js'), 'utf8');

test('a shared clock notification refreshes clean fields without destroying a dirty date draft', async () => {
  const fields = new Map(['clock-year','clock-month','clock-day','clock-step','clock-unit','clock-save','clock-date-save','clock-editor-refresh','clock-editor-status'].map(id => [id, {}]));
  const initial = { turn: 3, year: 4, month: 2, day: 12, advanceUnit: 'days', advanceValue: 7, revision: 16 };
  const update = { ...initial, month: 3, day: 8, advanceValue: 8, revision: 17 };
  let expected;
  const next = { ...update, day: 10, revision: 18 };
  const window = {
    addEventListener() {},
    LLAuth: { async saveGameDate(y,m,d,base) { expected=base;return next; } },
  };
  const harness = new Function('window','fields','initial',`
    const $=id=>fields.get(id), LLAuthState={user:{uid:'master'}}, D={};
    let GAME_CLOCK=initial;
    const save=()=>{},clock=()=>{},toast=()=>{},authMessage=e=>{throw e},isMaster=()=>true;
    const confirm=()=>true,updateClockDayLimit=()=>{};
    ${clockForms}
    bindClockEditor(initial);
    paintClockInputs(initial);
    return {receiveGameClock};
  `)(window, fields, initial);
  fields.get('clock-year').value=14;
  fields.get('clock-year').oninput();
  harness.receiveGameClock(update);
  assert.equal(fields.get('clock-year').value,14);
  assert.equal(fields.get('clock-month').value,2);
  assert.equal(fields.get('clock-step').value,8);
  assert.equal(fields.get('clock-editor-refresh').hidden,false);
  fields.get('clock-editor-refresh').onclick();
  assert.equal(fields.get('clock-year').value,4);
  assert.equal(fields.get('clock-month').value,3);
  assert.equal(fields.get('clock-editor-refresh').hidden,true);
  await fields.get('clock-date-save').onclick();
  assert.equal(expected.revision,17);
});

test('failed archive refresh removes stale restore and reset controls', async () => {
  let error = false;
  const clock = { turn: 6, year: 4, month: 2, day: 12 };
  const list = { entries: [{ id: 'turnSave_old', clock, kind: 'turn', createdMs: 100 }], current: clock, expectedHash: 'demo' };
  const window = { addEventListener() {} };
  const nodes = ['[type=submit]','[data-first-turn]','[data-refresh]','[data-close]','[role=status]'];
  const dialog = {
    open:false,setAttribute(){},handlers:{},
    fields:new Map(nodes.map(n=>[n,{}])),
    querySelector(k){ return this.fields.get(k); },querySelectorAll(){return this.fields.values();},
    addEventListener(k,h){this.handlers[k]=h;},showModal(){this.open=true;},close(){this.open=false;}
  };
  const doc = { createElement:()=>dialog, body:{append(){}}, activeElement:null };
  const LLAuth = { async listTurnSaves(){ if(error)throw Error('Связь потеряна');return list; } };
  new Function('window','document','LLAuth','esc','LLAuthState','isMaster',archive)(window,doc,LLAuth,String,{user:{uid:'m'}},()=>true);
  await window.LLTurnSaves.open();
  assert.match(dialog.innerHTML,/turnSave_old/);
  error = true;
  dialog.handlers.click({target:{closest:s=>s==='[data-refresh]'}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.doesNotMatch(dialog.innerHTML,/turnSave_old/);
  assert.match(dialog.innerHTML,/Связь потеряна/);
  assert.equal(dialog.querySelector('[type=submit]').disabled,true);
  assert.equal(dialog.querySelector('[data-first-turn]').disabled,true);
});
