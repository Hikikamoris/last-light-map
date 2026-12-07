const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const read = (file) => readFileSync(join(__dirname,'..',file),'utf8');

function transaction() {
  const full=read('firebase-auth.js');
  const source=full.slice(full.indexOf('let initializeApp'),full.indexOf('const config = window.'));
  const writes=[];
  let finish;
  const gate=new Promise((resolve)=>{finish=resolve;});
  const result=new Function('window','createReconStore','gate','writes',source+`
    db={};state.user={uid:'a'};state.profile={role:'owner'};
    doc=(_, ...parts)=>parts.join('/');
    serverTimestamp=()=>123;
    runTransaction=(_, run)=>run({get:()=>gate,set:(...args)=>writes.push(args)});
    return {api,state};
  `)({},()=>({api:{}}),gate,writes);
  return {...result,finish,writes};
}

test('saving rules stops if the master account or role changes during the read', async()=>{
  for(const scope of [{uid:'b',role:'owner'},{uid:'a',role:'player'}]){
    const f=transaction();
    const p=f.api.saveRules([['title','mine']],[['title','base']]);
    f.state.user={uid:scope.uid};f.state.profile={role:scope.role};
    f.finish({exists:()=>true,data:()=>({sections:[{title:'title',text:'base'}]})});
    await assert.rejects(p,/Сеанс мастера изменился/);
    assert.deepEqual(f.writes,[]);
  }
});

test('same master cannot overwrite newer rules using an older base', async()=>{
  const f=transaction();
  const p=f.api.saveRules([['title','mine']],[['title','base']]);
  f.finish({exists:()=>true,data:()=>({sections:[{title:'title',text:'theirs'}]})});
  await assert.rejects(p,/Правила уже изменил другой мастер/);
  assert.deepEqual(f.writes,[]);
});

test('reader can keep using Rules after another master removes the displayed section', ()=>{
  const app=read('app.html');
  const source=app.slice(app.indexOf('function rRules()'),app.indexOf("$('rules').addEventListener"));
  const box={innerHTML:''};
  const next=new Function('RS','rs','RS0','$','window','esc',source+';rRules();return rs;')(
    [['Первый','Остался']],2,[['Резерв','Текст']],()=>box,{},String
  );
  assert.equal(next,0);
  assert.match(box.innerHTML,/Первый/);
  assert.match(box.innerHTML,/Остался/);
});
