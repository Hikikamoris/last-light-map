'use strict';

const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const file = readFileSync(join(__dirname, '..', 'order-articles.js'), 'utf8');
const helpers = file.slice(file.indexOf('  function editorActor('), file.indexOf('  function expenses('));
const parseCode = file.slice(file.indexOf('  function parse('), file.indexOf('  function plainHtml('));
const prefix = 'LLARTICLE1\n';

function fixture() {
  const auth = { user:{uid:'master-a'}, profile:{role:'master',status:'active'} };
  const storage = new Map();
  const localStorage = { getItem:key=>storage.get(key)??null,removeItem:key=>storage.delete(key) };
  const api = new Function('window','localStorage','prefix',`
    const clean=v=>v, expenses=v=>v;
    let editorSession;
    ${helpers}
    ${parseCode}
    return { editorActor, sessionCurrent, storedDraftTicket, clearDraftTicket, parse,
      start(){editorSession={actor:editorActor()};return editorSession;} };
  `)({ LLAuthState: auth }, localStorage, prefix);
  return { api, storage, auth };
}

test('draft parser recovers an explicit verdict and does not invent one for legacy text', () => {
  const { api } = fixture(), article = { title:'Вердикт', html:'<p>Текст</p>' };
  for (const decision of ['Принято','Отклонено']) {
    const value = prefix + JSON.stringify({ ...article, decision });
    assert.equal(api.parse(value).decision,decision);
  }
  assert.equal(api.parse(prefix+JSON.stringify(article)).decision,'');
  assert.equal(api.parse(prefix+JSON.stringify({ ...article, decision:'Ошибка' })).decision,'');
});

test('success clears only the captured draft revision, not a newer draft or another account', () => {
  const { api, storage } = fixture();
  const key='master-a:verdict:order', other='master-b:verdict:order';
  const field={dataset:{wallDraftKey:key},value:'Старый текст'};
  const sent=JSON.stringify({text:field.value,savedAt:1}), newer=JSON.stringify({text:'Новый текст',savedAt:2});
  storage.set(key,sent);
  const ticket=api.storedDraftTicket(field);
  storage.set(key,newer);storage.set(other,'Черновик второго мастера');
  api.clearDraftTicket(ticket,field);
  assert.equal(storage.get(key),newer);
  assert.equal(storage.get(other),'Черновик второго мастера');
  storage.set(key,sent);
  api.clearDraftTicket(ticket,field);
  assert.equal(storage.has(key),false);
  assert.equal(storage.has(other),true);
  assert.equal(field.value,'');
});

test('a replaced editor, or a different signed-in master, cannot complete an old UI session', () => {
  const { api, auth } = fixture(), dialog={open:true};
  const old=api.start();
  assert.equal(api.sessionCurrent(old,dialog),true);
  const replacement=api.start();
  assert.equal(api.sessionCurrent(old,dialog),false);
  assert.equal(api.sessionCurrent(replacement,dialog),true);
  auth.user.uid='master-b';
  assert.equal(api.sessionCurrent(replacement,dialog),false);
});
