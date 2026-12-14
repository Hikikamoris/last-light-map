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

function rulesDraftEditor(initial, index) {
  const source=read('rules-editor.js');
  const handlers={}; let callback, field, submitted;
  const elements={
    adm:{addEventListener(key,fn){handlers[key]=fn}},
    'order-writing-note':{},
    'order-writing-title':{},
    'order-writing-dialog':{addEventListener(){}},
  };
  const doc={
    getElementById:id=>elements[id],
    createElement:()=>({dataset:{},addEventListener(key,fn){this[key]=fn}}),
    querySelector:()=>({firstChild:{}}),
  };
  const api={
    watchRules(fn){callback=fn},
    async saveRules(rows){submitted=rows}
  };
  const window={LLAuth:api,LLAuthState:{configured:true,user:{uid:'m'}},addEventListener(){}};
  const state=new Function('window','document','LLAuth','LLArticles','initial','index','sessionStorage',`
    var location={hash:''}, RS=initial, D={rules:RS}, ar=index, rs=0, at='Правила';
    var rAdm=()=>{}, rRules=()=>{}, isMaster=()=>true, projectName=v=>v, save=()=>{};
    `+source+`
    return { select(index){ar=index} };
  `)(window,doc,api,{open(f){field=f;return true},parse(){return null}},initial,index,
    {getItem(){return '[]'},setItem(){},removeItem(){}});
  function publish(rows) {callback(rows.map(([title,text])=>({title,text})))}
  publish(initial);
  return {publish,select:state.select,get submitted(){return submitted},open(){
    handlers.click({target:{closest:s=>s==='[data-act]'?{dataset:{act:'rsave'}}:null},preventDefault(){},stopImmediatePropagation(){}});
    return field;
  }};
}
test('a same-tab rules draft reopens after a preceding chapter disappears',()=>{
  const section=['Экономика','Старый текст'];
  const f=rulesDraftEditor([['Введение','Текст'],section],1);
  const draft=f.open();
  draft.value='Мой черновик';
  draft.input();
  f.select(0);
  f.publish([section]);
  assert.equal(f.open().value,'Мой черновик');
});
test('a rules draft does not move onto an indistinguishable chapter',()=>{
  const section=['Экономика','Старый текст'];
  const f=rulesDraftEditor([['Введение','Текст'],section,section],2);
  const draft=f.open();
  draft.value='Мой черновик другого раздела';
  draft.input();
  f.select(0);
  f.publish([section,section]);
  assert.equal(f.open().value,'Старый текст');
});
test('a same-index twin does not inherit the draft of a deleted identical chapter',()=>{
  const section=['Экономика','Одинаковый текст'];
  const f=rulesDraftEditor([section,section],0);
  const draft=f.open();
  draft.value='Черновик первого раздела';
  draft.input();
  f.publish([section]);
  assert.equal(f.open().value,'Одинаковый текст');
});
test('a formerly unique chapter does not auto-resume its draft after an identical twin appears',()=>{
  const section=['Экономика','Одинаковый текст'];
  const f=rulesDraftEditor([section],0);
  const draft=f.open();
  draft.value='Мой черновик';
  draft.input();
  f.publish([section,section]);
  assert.equal(f.open().value,'Одинаковый текст');
});
test('an intentionally empty rules draft stays empty when reopened',()=>{
  const f=rulesDraftEditor([['Экономика','Старый текст']],0);
  const draft=f.open();
  draft.value='';
  draft.input();
  assert.equal(f.open().value,'');
});
