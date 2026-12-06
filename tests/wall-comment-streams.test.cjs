const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const src = fs.readFileSync(path.join(__dirname, '..', 'rp-social.js'), 'utf8');
const code = src.slice(src.indexOf('  var commentStreams'), src.indexOf('  window.playerWallEntryVisible'));

function fixture() {
  let uid = 'a', master = false, changeHash, buttons = [], opened = new Set();
  const window = { addEventListener(event, fn) { if (event === 'hashchange') changeHash = fn; } };
  const location = {hash:'#wall'};
  const document = {createElement:()=>({dataset:{}})};
  const calls = [], details = [];
  const api = {
    watchComments(id, collection, next, error) {
      const row = { id, collection, next, error, stopped:false };
      calls.push(row);
      return () => { row.stopped = true; };
    }
  };
  const key = (uid, collection, id) => JSON.stringify([uid,collection,id]);
  const actions = new Function(
    'window','document','location','authApi','wallCommentUid','isMasterNow','wallCommentCollection','wallCommentKey',
    'openWallCommentKeys','wallCommentTarget','openWallComment','paintWallCommentRows','esc',
    code+'\nreturn {watchVisibleComments,syncWallCommentScope};'
  )(window,document,location,()=>api,()=>uid,()=>master,(s)=>s,key,()=>opened,
    (button)=>button.thread,
    (button)=>{button.thread.dataset.open='true';button.thread.dataset.commentOwner=uid;},
    (target,id,collection,key,uid,rows)=>details.push({target,id,collection,uid,rows}),
    (value)=>String(value)
  );
  function card(collection, id) {
    const thread={dataset:{}}, post={querySelector(){return this.preview;}};
    const toggle={isConnected:true,thread,dataset:{cloudComments:id,collection},setAttribute(){},
      closest(sel){return sel==='.post'?post:{after(el){post.preview=el;}};}};
    return toggle;
  }
  function render(rows) {
    buttons.forEach(b=>b.isConnected=false);
    buttons=rows;
    actions.watchVisibleComments({querySelectorAll:()=>buttons});
  }
  return {calls,details,card,render,key,
    open(collection,id){opened.add(key(uid,collection,id));},
    setUser(newUid,newMaster){uid=newUid;master=newMaster;actions.syncWallCommentScope();},
    leave(){location.hash='#map';changeHash();}
  };
}

test('rebuilding Wall rebinds its cards without restarting unchanged subscriptions', () => {
  const h=fixture();
  h.render([h.card('posts','same'),h.card('broadcasts','same')]);
  h.calls[0].next([{text:'post'}]);h.calls[1].next([{text:'broadcast'},{text:'other'}]);
  const post=h.card('posts','same'),broadcast=h.card('broadcasts','same');
  h.render([post,broadcast]);
  assert.equal(h.calls.length,2);
  assert.equal(post.textContent,'Комментарий · 1');
  assert.equal(broadcast.textContent,'Комментарий · 2');
  h.calls[1].next([{text:'new'}]);
  assert.equal(broadcast.textContent,'Комментарий · 1');
});

test('removed cards and a closed Wall stop their streams; later callbacks do not render', () => {
  const h=fixture(), post=h.card('posts','one'),news=h.card('broadcasts','two');
  h.open('posts','one');
  h.render([post,news]);
  h.calls[0].next([{text:'visible'}]);
  assert.equal(h.details.length,1);
  h.render([h.card('broadcasts','two')]);
  assert.ok(h.calls[0].stopped);assert.equal(h.calls[1].stopped,false);
  h.calls[0].next([{text:'late'}]);assert.equal(h.details.length,1);
  h.leave();assert.ok(h.calls.every(x=>x.stopped));
});

test('account or role changes discard old comment data and ignore late callbacks', () => {
  const h=fixture();
  h.render([h.card('posts','one')]);
  h.calls[0].next([{text:'old'}]);
  h.setUser('b',false);
  const post=h.card('posts','one');
  h.render([post]);
  assert.ok(h.calls[0].stopped);assert.equal(h.calls.length,2);
  h.calls[0].next([{text:'old'}, {text:'late'}]);
  assert.equal(post.textContent,'Комментарий');
  h.calls[1].next([{text:'current'}]);
  assert.equal(post.textContent,'Комментарий · 1');
  h.setUser('b',true);
  assert.ok(h.calls[1].stopped);
});
