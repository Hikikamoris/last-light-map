const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'rp-social.js'), 'utf8');
const start = source.indexOf('  var wallCommentPending');
const block = source.slice(start, source.indexOf('  document.getElementById("adm").addEventListener("click"', start));
const ID = 'same-id';

function fixture() {
  let handleClick;
  let author = 'owner-a';
  const DB = new Map(), writes = [], toastMessages = [], cards = [];
  const localStorage = {
    getItem(key) { return DB.get(key) ?? null; },
    setItem(key, value) { DB.set(key, value); },
    removeItem(key) { DB.delete(key); }
  };
  const window = {get LLAuthState() {return {user:{uid:author}}}};
  const document = {getElementById() {return {
    addEventListener(name, fn) {if(name==='click')handleClick=fn;},
    querySelectorAll() {return cards.map(card=>card.opener);}
  };}};
  const api = {
    addComment(id,text,collection) {
      return new Promise((resolve,reject)=>writes.push({id,text,collection,resolve,reject}));
    },
    listComments() {return Promise.resolve([]);}
  };
  const handlers = new Function('window','document','localStorage','authApi','toast',block+
    'return {key:wallCommentKey, write:writeWallCommentDraft, draft:wallCommentDraft};'
  )(window,document,localStorage,()=>api,message=>toastMessages.push(message));
  function card(collection) {
    const input={value:'',dataset:{}}, results={innerHTML:''};
    const send={disabled:false,dataset:{cloudCommentSend:ID,collection}};
    const thread={isConnected:true,dataset:{commentOwner:author,open:'true'},
      querySelector(select) {return ({'[data-cloud-comment-send]':send,'[data-wall-comment-input]':input,'[data-wall-comment-results]':results})[select] || null;}};
    const post={querySelector(){return thread;}};
    send.closest=()=>post;
    const opener={dataset:{cloudComments:ID,collection},closest(){return post;}};
    function type(text,token) {
      input.value=text;input.dataset.commentDraftToken=token;
      handlers.write(handlers.key(thread.dataset.commentOwner,collection,ID),{text,token,savedAt:Date.now()});
    }
    function press() {
      return handleClick({target:{closest:query=>query==='[data-cloud-comment-send]'?send:null},
        preventDefault(){},stopPropagation(){},stopImmediatePropagation(){}});
    }
    const record={input,send,thread,type,press,opener};cards.push(record);return record;
  }
  return {card,writes,handlers,toastMessages,switchUser(uid){author=uid;cards.splice(0);}};
}

test('rapid comment sends hold one request open, and success does not erase a newer draft', async () => {
  const f=fixture(), thread=f.card('broadcasts');
  thread.type('First message','t1');
  const first=thread.press();await thread.press();
  assert.equal(f.writes.length,1);assert.equal(thread.send.disabled,true);
  thread.type('Edited while pending','t2');
  f.writes[0].resolve();await first;
  assert.equal(thread.input.value,'Edited while pending');
  assert.equal(f.handlers.draft(f.handlers.key('owner-a','broadcasts',ID)).token,'t2');
  assert.equal(thread.send.disabled,false);
});

test('comment failure keeps the retryable draft, and matching success only clears its own collection', async () => {
  const f=fixture(), posts=f.card('posts'), broadcasts=f.card('broadcasts');
  posts.type('post text','p');broadcasts.type('broadcast text','b');
  const first=posts.press();f.writes[0].reject(Error('offline'));await first;
  assert.equal(f.toastMessages[0],'offline');assert.equal(posts.input.value,'post text');assert.equal(posts.send.disabled,false);
  const retry=posts.press();f.writes[1].resolve();await retry;
  assert.equal(posts.input.value,'');
  assert.equal(f.handlers.draft(f.handlers.key('owner-a','posts',ID)),null);
  assert.equal(f.handlers.draft(f.handlers.key('owner-a','broadcasts',ID)).text,'broadcast text');
  assert.equal(broadcasts.input.value,'broadcast text');
});

test('completion after switching accounts cannot clear or unlock a different account’s draft/send', async () => {
  const f=fixture(), old=f.card('posts');
  old.type('old account','old');const oldSend=old.press();
  f.switchUser('owner-b');const newer=f.card('posts');newer.type('different account','other');const newSend=newer.press();
  f.writes[0].resolve();await oldSend;
  assert.equal(newer.input.value,'different account');assert.equal(newer.send.disabled,true);
  assert.equal(f.handlers.draft(f.handlers.key('owner-b','posts',ID)).token,'other');
  f.writes[1].reject(Error('retry'));await newSend;
});
