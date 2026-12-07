const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const read = file => readFileSync(join(__dirname, '..', file), 'utf8');
const id = 'rulemedia' + 'a'.repeat(20);
const makeFile = (size = 600001) => Object.assign(new Blob([Buffer.alloc(size, 89)], {type:'image/png'}), {name:'карта.png'});

function fixture(failId) {
  const full = read('firebase-auth.js');
  const source = full.slice(full.indexOf('let initializeApp'), full.indexOf('const config = window.'));
  return new Function('window', 'createReconStore', 'failId', source + `
    db={};state.user={uid:'a'};state.profile={role:'owner'};
    const documents = new Map(), writes = [];
    collection = (_, name) => name;
    doc = (_, ...parts) => parts.length ? parts.at(-1) : {id:'a'.repeat(20)};
    setDoc = async (id, value) => {
      writes.push(id); documents.set(id,value);
      if (id === failId) throw new Error('test network response lost');
    };
    deleteDoc = async id => { documents.delete(id); };
    getDoc = async id => ({exists:()=>documents.has(id),data:()=>documents.get(id)});
    return {api,state,documents,writes};
  `)({}, () => ({api:{}}), failId);
}

test('failed rule media uploads clean up their own incomplete chunks, including an unacknowledged write', async () => {
  for (const failId of [id+'chunk1', id]) {
    const {api,documents} = fixture(failId);
    documents.set('unrelated', true);
    await assert.rejects(api.uploadRuleMedia(makeFile()), /test network response lost/);
    assert.deepEqual([...documents.keys()], ['unrelated']);
  }
});

test('rule media round trips through the existing format and keeps the image name for the editor', async () => {
  const {api,documents} = fixture();
  const file = makeFile();
  const media = await api.uploadRuleMedia(file);
  assert.deepEqual(media, {id, mime:'image/png', name:'карта.png'});
  assert.equal(documents.get(id).count, 3);
  const loaded = await api.readArticleMedia(id);
  assert.equal(loaded.type,'image/png');
  assert.deepEqual(Buffer.from(await loaded.arrayBuffer()), Buffer.from(await file.arrayBuffer()));
});

test('missing rule media parts and invalid counts report a readable attachment error', async () => {
  const {api,documents,writes} = fixture();
  await api.uploadRuleMedia(makeFile());
  documents.delete(id+'chunk1');
  await assert.rejects(api.readArticleMedia(id), /Не удалось прочитать часть вложения/);
  documents.get(id).count = 1.5;
  await assert.rejects(api.readArticleMedia(id), /Повреждённое вложение/);
  assert.equal(writes.length, 4);
});

test('rule attachment upload stops if another master signs in while the file is opening', async () => {
  const {api,state,writes} = fixture();
  const file = makeFile(1);
  const upload = api.uploadRuleMedia(file);
  state.user = {uid:'b'};
  await assert.rejects(upload, /Сеанс мастера изменился/);
  assert.deepEqual(writes, []);
});
