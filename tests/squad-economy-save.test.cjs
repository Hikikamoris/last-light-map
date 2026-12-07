const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const source = readFileSync(join(__dirname, '..', 'squad-economy.js'), 'utf8');

function fixture(kind) {
  const events = {}, dialogs = [], requests = [];
  const D = {squads:[{id:'one',statsRevision:1,dossier:{}}],log:[]};
  const text = {value:'Черновик',disabled:false}, submit = {disabled:false};
  const preDisabled = {disabled:true}, status = {textContent:''};
  const document = {
    createElement() {
      const dialog = {
        events:{}, dataset:{}, open:false,
        showModal(){this.open=true}, close(){this.open=false},
        addEventListener(name,fn){this.events[name]=fn},
        querySelector(key) {
          if (key==='textarea') return text;
          if (key==='[data-adjustments]') return {querySelectorAll:()=>[]};
          return status;
        },
        querySelectorAll(key){return key==='[data-resource]'?[]:[text,submit,preDisabled]}
      };
      dialogs.push(dialog); return dialog;
    },
    body:{append(){}},
    addEventListener(name,fn){(events[name]??=[]).push(fn)}
  };
  const LLAuth = {updateSquadDossier(id, patch) {
    return new Promise((resolve,reject)=>requests.push({patch,reject,resolve:()=>resolve({...D.squads[0],...patch,statsRevision:2})}));
  }};
  new Function('document','window','esc','isMaster','LLDevelopment','LLSquadDossier','LLAuth','D','save','rState',source)(
    document,{},String,()=>true,{render(){}},{squad:()=>D.squads[0]},LLAuth,D,()=>{},()=>{}
  );
  for (const handler of events.click) handler({target:{closest:x=>x===(kind==='history'?'[data-squad-history]':'[data-economy-edit]')}});
  const dialog=dialogs[kind==='history'?1:0];
  return {text,submit,dialog,status,requests,preDisabled,save:()=>dialog.events.submit({preventDefault(){}})};
}

for (const kind of ['economy','history']) {
  test(kind+': pending save locks editing and a failure restores the form for retry',async()=>{
    const f=fixture(kind);
    const save=f.save();
    assert.equal(f.text.disabled,true);
    assert.equal(f.submit.disabled,true);
    assert.match(f.status.textContent,/Сохраняем/);
    await f.save();
    assert.equal(f.requests.length,1);
    f.requests[0].reject(new Error('Тестовый сбой'));
    await save;
    assert.equal(f.dialog.open,true);
    assert.equal(f.text.disabled,false);
    assert.equal(f.submit.disabled,false);
    assert.equal(f.preDisabled.disabled,true);
    assert.equal(f.text.value,'Черновик');
    assert.match(f.status.textContent,/Тестовый сбой/);
    f.text.value='Исправленный текст';
    const retry=f.save();
    if(kind==='history')assert.deepEqual(f.requests[1].patch.dossier.squadHistory,['Исправленный текст']);
    else assert.equal(f.requests[1].patch.dossier.economyNote,'Исправленный текст');
    f.requests[1].resolve();
    await retry;
    assert.equal(f.dialog.open,false);
  });
}
