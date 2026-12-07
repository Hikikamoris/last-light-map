const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const source = readFileSync(join(__dirname, '../rules-editor.js'), 'utf8');

function run(watchRules, configured = false, hash = '#map') {
  const handlers = {}, timers = new Map(), data = {};
  let timer = 0, saves = 0;
  const window = { LLAuth: {watchRules}, LLAuthState: {configured}, addEventListener(type, fn) { handlers[type] = fn; } };
  const document = {getElementById() { return {addEventListener() {}}; }};
  const reader = readFileSync(join(__dirname, '../app.html'), 'utf8');
  const render = reader.slice(reader.indexOf('function rRules()'), reader.indexOf("$('rules').addEventListener"));
  const box = {innerHTML:''};
  const select = new Function('window','document','rAdm','location','RS','rs','D','projectName','save','setTimeout','clearTimeout','$','esc','RS0',render + source + ';return i=>{rs=i;rRules()}')(
    window,document,()=>{},{hash},[],0,data,x=>x,()=>{saves++;},fn=>{timers.set(++timer,fn);return timer;},id=>timers.delete(id),()=>box,String,[['Резерв','Текст']]
  );
  return {window,handlers,data,timers,select,get html(){return box.innerHTML;},get saves(){return saves;},tick(){const [id,fn]=timers.entries().next().value;timers.delete(id);fn();}};
}

test('waits for Firebase and subscribes once across auth events',()=>{
  let attempts = 0, emit;
  const s=run(cb=>{attempts++;emit=cb;});
  assert.equal(attempts,0);
  s.window.LLAuthState.configured=true;
  s.handlers['ll:auth-state']();s.handlers['ll:auth-state']();
  assert.equal(attempts,1);
  emit([{title:'Новые правила',text:'Текст'}]);
  assert.deepEqual(s.data.rules,[['Новые правила','Текст']]);
  assert.equal(s.saves,1);
});
test('retries after startup and transient listener errors, not after a permission error',()=>{
  let attempts=0, error;
  const s=run((cb,fail)=>{if(++attempts===1)throw Error('not ready');error=fail;},true);
  assert.equal(s.timers.size,1);s.tick();
  assert.equal(attempts,2);
  error({code:'unavailable'});
  assert.equal(s.timers.size,1);s.tick();
  assert.equal(attempts,3);
  error({code:'permission-denied'});
  assert.equal(s.timers.size,0);
});

function player(sections, selected) {
  let receive;
  const tab = run(cb=>{receive=cb;},true,'#rules');
  const publish = rows => receive(rows.map(([title,text])=>({title,text})));
  publish(sections);
  tab.select(selected);
  return { publish, heading:()=>tab.html.match(/<h2[^>]*>([^<]*)<[/]h2>/)?.[1], tab };
}
const geography = ['География','Первый текст'];
const economy = ['Экономика','Урожай'];
const map = ['Карта','Сектора'];

test('a remote deletion before the selected chapter keeps the reader on that chapter',()=>{
  const p = player([geography,economy,map],1);
  p.publish([economy,map]);
  assert.equal(p.heading(),'Экономика');
  assert.match(p.tab.html, /data-r="0" class="on">Экономика/);
});

test('a uniquely named edited chapter remains selected after moving',()=>{
  const p = player([geography,economy,map],1);
  p.publish([geography,map,['Экономика','Новый урожай']]);
  assert.equal(p.heading(),'Экономика');
  assert.match(p.tab.html,/Новый урожай/);
});

test('deleting the selected chapter opens the first available one',()=>{
  const p = player([geography,economy,map],1);
  p.publish([geography,map]);
  assert.equal(p.heading(),'География');
});

test('matching text disambiguates duplicate titles, but an ambiguous replacement does not',()=>{
  const p = player([geography,economy,['Экономика','Другой текст'],map],1);
  p.publish([geography,['Экономика','Другой текст'],map,economy]);
  assert.match(p.tab.html,/data-r="3" class="on">Экономика/);
  p.publish([geography,['Экономика','Другой текст'],map,['Экономика','Изменённый текст']]);
  assert.equal(p.heading(),'География');
});
