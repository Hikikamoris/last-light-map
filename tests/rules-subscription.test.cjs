const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const source = readFileSync(join(__dirname, '../rules-editor.js'), 'utf8');

function run(watchRules, configured = false) {
  const handlers = {}, timers = new Map(), data = {};
  let timer = 0, saves = 0;
  const window = { LLAuth: {watchRules}, LLAuthState: {configured}, addEventListener(type, fn) { handlers[type] = fn; } };
  const document = {getElementById() { return {addEventListener() {}}; }};
  new Function('window','document','rAdm','location','RS','D','projectName','save','setTimeout','clearTimeout',source)(
    window,document,()=>{},{hash:'#map'},[],data,x=>x,()=>{saves++;},fn=>{timers.set(++timer,fn);return timer;},id=>timers.delete(id)
  );
  return {window,handlers,data,timers,get saves(){return saves;},tick(){const [id,fn]=timers.entries().next().value;timers.delete(id);fn();}};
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
