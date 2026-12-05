const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const code = fs.readFileSync(path.join(__dirname, '..', 'squad-dossier.js'), 'utf8');
const field = code.slice(code.indexOf(' function field('), code.indexOf(' function numberFields('));
const stockList = code.split('\n').find(line => line.trimStart().startsWith('var STOCK='));
const stockFields = code.match(/kind==='stock'\)\{content=(STOCK\.map\(.*?\)\.join\(''\));/)[1];
const get = (obj, dotted) => dotted.split('.').reduce((value, key) => value?.[key], obj);
const check = new Function('editor','get','e',field+stockList+
  'return {stock:'+stockFields+', overview:field("Мораль","mor","number",null,true)};');

test('warehouse inputs accept decimal values without relaxing unrelated integer controls', () => {
  const form = check({entity:{r:{food:19.5,water:17.123456789},dossier:{stock:{fuel:1.25}},mor:75}}, get,
    value => value == null ? '' : String(value));
  const fields = [...form.stock.matchAll(/<input[^>]*>/g)].map(match => match[0]);
  assert.equal(fields.length,7);
  assert.ok(fields.every(input => input.includes('step="any"') && input.includes('min="-100000000"') && input.includes('max="100000000"')));
  assert.match(fields[0],/value="19\.5"/);
  assert.match(fields[1],/value="17\.123456789"/);
  assert.match(fields[5],/value="1\.25"/);
  assert.match(form.overview,/step="1"/);
});
