const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const { join } = require('node:path');
const read = file => fs.readFileSync(join(__dirname, '..', file), 'utf8');

function fakeNode() {
  const elements = new Map(), children = [];
  return {
    children, dataset:{}, innerHTML:'', classList:{add(){},remove(){},toggle(){}},
    querySelector(selector){
      if(!elements.has(selector))elements.set(selector,fakeNode());
      return elements.get(selector);
    },
    querySelectorAll(selector){return selector==='button'?children:[];},
    append(node){children.push(node);},
    appendChild(node){children.push(node);},
    addEventListener(){},setAttribute(){},focus(){}
  };
}

function reference() {
  const squad = {n:'Отряд',mem:[],r:{food:5},dossier:{
    settlements:[{id:'one',name:'Север'},{id:'empty',name:'Юг'}],
    buildings:[{settlementId:'one',name:'Склад',location:'Старое название'},{name:'Ферма',location:' север '},{name:'Амбар'}],
    resources:[{name:'Сплав',stock:8,unit:'кг'},{name:'Пустой запас',stock:0,settlementId:''},{name:'Местный запас',stock:4,settlementId:'one'}]
  }};
  const window = {}, document = {createElement:fakeNode,body:fakeNode(),addEventListener(){}};
  new Function('window','document','esc','isMaster',read('squad-development.js'))(window,document,String,()=>false);
  new Function('window','document','esc','me','innerWidth',read('order-reference.js'))(window,document,String,()=>squad,360);
  const dialog = fakeNode();
  window.LLOrderReference.install(dialog,{dataset:{}});
  const dock=dialog.children[0];
  const click=(selector,data)=>dock.onclick({target:{closest:s=>s===selector?{dataset:data}:null}});
  return {
    tab(category){click('[data-or-category]',{orCategory:category});},
    select(i){click('[data-or-item]',{orItem:String(i)});},
    list:()=>dock.querySelector('.or-list').innerHTML,
    detail:()=>dock.querySelector('.or-detail').innerHTML,
    tabs:()=>dock.querySelector('.or-tabs').innerHTML
  };
}

test('order reference uses canonical settlements even if empty, preserves old named links and unassigned buildings',()=>{
  const ref = reference();
  ref.tab('bases');
  assert.match(ref.list(),/Север.*Юг.*Вне поселений/);
  assert.doesNotMatch(ref.list(),/Старое название|<b> север <\/b>/);
  assert.match(ref.detail(),/Склад.*Ферма/);
  ref.select(1);
  assert.match(ref.detail(),/В поселении пока нет построек/);
  ref.select(2);
  assert.match(ref.detail(),/Амбар/);
});

test('order reference includes custom shared resources, including zero, but excludes settlement resources',()=>{
  const ref = reference();
  ref.tab('resources');
  assert.match(ref.detail(),/Сплав<\/span><b>8<\/b><small>кг/);
  assert.match(ref.detail(),/Пустой запас<\/span><b>0<\/b>/);
  assert.doesNotMatch(ref.detail(),/Местный запас/);
  assert.match(ref.tabs(),/Ресурсы <small>9<\/small>/);
});

function orders() {
  const nodes = new Map(), box = id => {
    if(!nodes.has(id))nodes.set(id,fakeNode());
    return nodes.get(id);
  };
  const filter = box('squad-order-filter');
  const document = {getElementById:box,createElement:fakeNode,addEventListener(){}};
  const calls = [];
  const window = {
    addEventListener(){}, LLWallDraft:{bind(){}}, LLArticles:{mount(){},render:String},
    LLAuth:{
      isOrderPending:()=>true,
      watchPlayerOrders(uid,receive,fail){
        const call={uid,receive,fail,stopped:0};
        calls.push(call);
        return ()=>call.stopped++;
      }
    }
  };
  new Function('window','document','LLAuthState','rState','location','sub','isMaster','esc',read('squad-orders.js'))(
    window,document,{user:{uid:'player'}},()=>{},{hash:'#state'},'Приказы',()=>false,String);
  const list=box('squad-order-list');
  const render=()=>{
    filter.querySelector('div').children.length=0;
    window.LLSquadOrders.renderPlayer();
  };
  render();
  return {
    render,calls,list,retry:()=>list.querySelector('[data-orders-retry]').onclick(),
    select:status=>filter.querySelector('div').children.find(button=>button.textContent===status).onclick()
  };
}

test('a terminal orders error survives repaints and retries via a fresh listener',()=>{
  const f=orders();
  assert.match(f.list.innerHTML,/Загружаем/);
  f.calls[0].receive([{id:'first',text:'Старый снимок'}]);
  f.calls[0].fail(Error('Связь прервалась'));
  f.render();
  assert.match(f.list.innerHTML,/Связь прервалась/);
  assert.doesNotMatch(f.list.innerHTML,/пока нет|Старый снимок/);
  assert.equal(f.calls.length,1);
  assert.equal(f.calls[0].stopped,1);
  f.retry();
  assert.equal(f.calls.length,2);
  assert.equal(f.calls[1].uid,'player');
  assert.match(f.list.innerHTML,/Загружаем/);
  f.calls[0].receive([{id:'stale',text:'Просроченная строка'}]);
  assert.match(f.list.innerHTML,/Загружаем/);
  f.calls[1].receive([{id:'new',text:'Новый приказ'}]);
  assert.match(f.list.innerHTML,/Новый приказ/);
  assert.doesNotMatch(f.list.innerHTML,/Просроченная строка|Связь прервалась/);
});

test('legacy orders displayed as pending remain in the pending filter',()=>{
  const f=orders();
  f.calls[0].receive([{id:'legacy',text:'Старый приказ'},{id:'accepted',text:'Принятый приказ',status:'Принято'}]);
  f.select('Ожидает вердикта');
  assert.match(f.list.innerHTML,/Ожидает вердикта.*Старый приказ/);
  assert.doesNotMatch(f.list.innerHTML,/Принятый приказ/);
});
