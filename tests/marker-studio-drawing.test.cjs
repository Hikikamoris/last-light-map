const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const src = fs.readFileSync(path.join(__dirname, '../rp-social.js'), 'utf8');
const clip = (a,b) => src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)+a.length));

const fixture = new Function(`
  ${clip('  function normalizeStudioShape','  function unpackStudioShapes')}
  ${clip('  function geometryPointsForStudioMove','  function markerDesignSvg')}
  ${clip('  function studioShapeMarkup','  function studioShapesSvgMarkup')}
  return {compactStudioStroke, studioMinShapeSize, parseStudioDesign, serializeStudioDesign, moveStudioShape, studioShapeMarkup, studioShapesMarkup};
`)();

test('lifetime v1 budget covers beginning and end of long brush and eraser strokes', () => {
  const points = Array.from({length:400}, (_,i)=>({x:i%100,y:Math.floor(i/4)}));
  for (const t of ['p','e']) {
    const drawing = {v:1,shapes:[{t,s:2,fill:false,points}]};
    const stored = JSON.parse(fixture.serializeStudioDesign(drawing.shapes));
    const [reopened] = fixture.parseStudioDesign(stored);
    assert.equal(stored.v,1);
    assert.equal(reopened.points.length,240);
    assert.deepEqual(reopened.points[0],points[0]);
    assert.deepEqual(reopened.points.at(-1),points.at(-1));
    assert.deepEqual(reopened.points,fixture.compactStudioStroke(points));
    assert.deepEqual(fixture.parseStudioDesign(drawing),stored.shapes);
    assert.equal(points.length,400);
  }
  const short=[{x:0,y:0},{x:1,y:1}];
  assert.deepEqual(fixture.parseStudioDesign({v:1,shapes:[{t:'e',s:1,points:short}]})[0].points,short);
});

test('each eraser masks all prior ink, without changing later ink or paint order', () => {
  function stroke(t,y){return {t,s:4,points:[{x:20,y},{x:80,y}]}}
  const html=fixture.studioShapesMarkup([stroke('p',25),stroke('e',28),stroke('p',45),stroke('e',50),stroke('p',75)],'#445566',-1);
  const groups=[...html.matchAll(/<mask[^>]*>(.*?)<\/mask><\/defs><g[^>]*>(.*?)<\/g>/g)];
  assert.equal(groups.length,2);
  assert.match(groups[0][1],/M20 28 L80 28/);
  assert.match(groups[0][1],/M20 50 L80 50/);
  assert.match(groups[0][2],/data-studio-shape="0"/);
  assert.doesNotMatch(groups[1][1],/M20 28 L80 28/);
  assert.match(groups[1][1],/M20 50 L80 50/);
  assert.match(groups[1][2],/data-studio-shape="2"/);
  assert.match(html.slice(html.lastIndexOf('</g>')),/data-studio-shape="4"/);
});

test('moving an edge-constrained line or brush preserves the original offsets', () => {
  const line={t:'L',x1:20,y1:30,x2:75,y2:45};
  fixture.moveStudioShape(line,60,-45);
  assert.deepEqual(line,{t:'L',x1:45,y1:0,x2:100,y2:15});
  fixture.moveStudioShape(line,-20,10);
  assert.deepEqual([line.x2-line.x1,line.y2-line.y1],[55,15]);
  const brush={t:'p',points:[{x:15,y:60},{x:30,y:100},{x:90,y:70}]};
  fixture.moveStudioShape(brush,30,30);
  assert.deepEqual(brush.points,[{x:25,y:60},{x:40,y:100},{x:100,y:70}]);
});

test('line widths 1–2 remain visibly thin even when selected, and figure sizes still start at 3', () => {
  for(const s of [1,2]){
    const line={t:'L',s,x1:10,y1:10,x2:20,y2:20};
    const brush={t:'p',s,points:[{x:10,y:15},{x:20,y:25}]};
    for(const shape of [line,brush]){
      assert.equal(fixture.studioMinShapeSize(shape),1);
      assert.match(fixture.studioShapeMarkup(shape,'#445566',0,true),new RegExp('stroke-width="'+s+'"'));
    }
  }
  assert.equal(fixture.studioMinShapeSize({t:'c'}),3);
});
