'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {pathToFileURL}=require('node:url');
const root=path.join(__dirname,'..','atlas3d');
const read=id=>JSON.parse(fs.readFileSync(path.join(root,'blocks',id+'.json')));
const index=read('index');
const blocks=index.map(([id])=>read(id));
const houses=blocks.flatMap(o=>o.buildings);
const roads=blocks.flatMap(o=>o.streets);
const details=blocks.flatMap(o=>o.details);

test('DEI / saved ground points and dragging are invertible, including wet cells and the public boundary',async()=>{
  const {Projection,Ground,WIDTH,HEIGHT}=await import('../atlas3d/projection.mjs');
  const {random}=await import('../atlas3d/finish.mjs');
  const g=new Ground((x,z)=>Math.sin(x*.072)+Math.cos(z*.13)<-.15);
  const p=new Projection(g),rand=random(628);
  let error=0;
  for(let i=0;i<120;i++) {
    p.set(rand()*1600-160,rand()*1001-143,rand()*10-2.75,rand()*1440-720,
      [0,37,51,60,61][i%5],i%2?375:1600,i%2?617:910);
    const box=p.box();
    assert.deepEqual(p.project(p.x,p.z),[p.w*.5,p.h*.5]);
    for(let j=0;j<90;j++){
      const u=rand()*p.w,v=rand()*p.h;
      const [x,z]=p.unproject(u,v);
      const screen=p.project(x,z);
      error=Math.max(error,Math.hypot(u-screen[0],v-screen[1]));
      if(x<0||x>=WIDTH||z<0||z>=HEIGHT)assert.equal(g.height(x,z),0);
      assert(x<=box.x1&&x>=box.x0&&z<=box.z1&&z>=box.z0);
      if(j%9===1) {
        const [a,b]=p.offset(x,z,p.w/2-u,p.h/2-v);
        assert(Math.hypot(a-p.x,b-p.z)<1e-5);
      }
    }
  }
  assert(error<.00001,'screen error '+error);
});

test('DEI / every file has a single public owner and matches the measured survey, including split wings',async()=>{
  const {survey}=await import('../tools/atlas3d/survey.mjs');
  assert.equal(survey.length,5*8);
  assert.equal(new Set(survey.map(t=>t.image)).size,survey.length);
  assert.equal(new Set(index.map(r=>r[0])).size,index.length);
  for(const [i,[id,built,plants]] of index.entries()){
    const s=blocks[i];
    assert.match(id,/^[0-9]-(?:[0-9]|1[0-5])$/);
    assert.equal(s.id,id);
    assert.equal(s.buildings.length+s.streets.length+s.details.length,built);
    assert.equal(s.trees.length,plants);
    for(const key of ['buildings','streets','details','trees'])for(const o of s[key]) {
      const [x,z]=key==='details'?o.slice(1,3):key==='streets'?[(o[1]+o[3])*.5,(o[2]+o[4])*.5]:o;
      if(!(x>=0&&x<10240&&z>=0&&z<5720)||Math.floor(z/572)+'-'+Math.floor(x/640)!==id)assert.fail(id+' '+o);
    }
  }
  const footprints=new Set(houses.map(o=>JSON.stringify(o)));
  assert.equal(footprints.size,houses.length);
  let count=0;
  for(const t of survey) {
    assert.match(t.image,/^r[0-4]c[0-7]$/);
    const x0=Number(t.image[3])*1280,z0=Number(t.image[1])*1144;
    for(const [a,b,c,d,...spec] of t.buildings||[]) {
      const row=[(a+c)/2+Math.max(0,x0-1),(b+d)/2+Math.max(0,z0-1),c-a,d-b,...spec];
      assert(footprints.has(JSON.stringify(row)),t.image+' '+row);
      count++;
    }
  }
  assert.equal(count,houses.length);
});

function inside(h,x,z) {
  const [a,b,w,d,,,,rotation]=h,r=(rotation||0)*Math.PI/180,u=x-a,v=z-b;
  return Math.min(w/2-Math.abs(u*Math.cos(r)+v*Math.sin(r)),d/2-Math.abs(-u*Math.sin(r)+v*Math.cos(r)));
}
test('DEI / road centrelines, neighbouring roof centres and vehicles do not cut through surveyed footprints',()=>{
  const avoid=new Set(['rail','plane','wreck','wagon','engine','car','bus','tank','fountain','tent','barge','ward','canvas','haul','excavator','mast','dish','crane','switchyard']);
  for(const h of houses) {
    const [a,b,w,d]=h;
    for(const [,x,z,x1,z1] of roads) {
      if(Math.abs(x-a)+Math.abs(z-b)>Math.max(w,d)+200)continue;
      const n=Math.ceil(Math.hypot(x1-x,z1-z));
      for(let i=0;i<=n;i++) {
        const delta=inside(h,x+(x1-x)*i/n,z+(z1-z)*i/n);
        if(delta>.1)assert.fail('street through '+h+' at '+[x,z]);
      }
    }
    for (const o of houses)if(h!==o&&inside(h,o[0],o[1])>1.3)assert.fail('roof '+h+' '+o);
    for(const [kind,x,z] of details)if(avoid.has(kind)&&inside(h,x,z)>-.5)assert.fail('overlap '+kind+' '+h);
  }
});

test('DEI / road triangles follow the same terrain as the camera, with no gaps or duplicate area',async()=>{
  const {Batch}=await import('../atlas3d/batch.mjs');
  const {Ground}=await import('../atlas3d/projection.mjs');
  const {random}=await import('../atlas3d/finish.mjs');
  const rand=random(44),ground=new Ground((x,z)=>Math.cos(x*.057+z*.13)>.04);
  for(let i=0;i<190;i++) {
    const b=new Batch(ground);
    b.place(rand()*10240,rand()*5720,rand()*6.28);
    const w=2+rand()*133,d=.2+rand()*30,h=.117;
    b.drape([0,d],[w,d],[w,0],[0,0],h,5,0xffffff);
    let area=0;
    for(let j=0;j<b.indices.length;j+=3) {
      const [[a,u,c],[e,v,f],[x,k,z]]=b.indices.slice(j,j+3).map(n=>b.pos.slice(3*n,3*n+3));
      const actual=(u+v+k)/3-h,expected=b.height((a+e+x)/3,(c+f+z)/3);
      assert(Math.abs(actual-expected)<1e-5);
      area+=Math.abs((e-a)*(z-c)-(x-a)*(f-c))*.5;
    }
    assert(Math.abs(area-w*d)<1e-4);
  }
});

test('DEI / generate all three levels of each structure without non-finite vertices or broken indices',async()=>{
  const {Batch}=await import('../atlas3d/batch.mjs');
  const {Ground}=await import('../atlas3d/projection.mjs');
  const {building}=await import('../atlas3d/building.mjs');
  const {street,prop}=await import('../atlas3d/streets.mjs');
  const ground=new Ground(),totals=[];
  for(const level of [0,1,2]){
    let triangles=0;
    for(const [items,generate] of [[houses,building],[roads,street],[details,prop]]) {
      for(let i=0;i<items.length;i+=18) {
        const b=new Batch(ground);
        for(const row of items.slice(i,i+18)){
          const before=b.pos.length;
          generate(b,row,level);
          if(level===2&&row[0]!=='yard'&&b.pos.length===before)assert.fail('no geometry '+row);
        }
        if(!b.pos.length)continue;
        const mesh=b.build();
        const {attributes:a,index}=mesh.geometry;
        for(const attr of Object.values(a)) {
          assert.equal(attr.count,a.position.count);
          const data=attr.array;
          for(let j=0;j<data.length;j++)if(!Number.isFinite(data[j]))assert.fail('bad geometry at '+items[i]);
        }
        const idx=index.array;
        for(let j=0;j<idx.length;j++)if(idx[j]>=a.position.count)assert.fail('index outside geometry');
        triangles+=idx.length/3;
        mesh.geometry.dispose();mesh.material.dispose();
      }
    }
    totals.push(triangles);
  }
  assert(totals[2]>totals[1]&&totals[1]>totals[0]&&totals[0]>0,totals.join(','));
});

test('DEI / only a ready public DEI raster inside the public extent can become a terrain texture',async()=>{
  const {publicTile}=await import('../atlas3d/terrain.mjs');
  const image={src:pathToFileURL(path.resolve(root,'../assets/maps/detail/r2c2.webp')).href,complete:true,naturalWidth:1282};
  let x=320,y=286;
  const layer={options:{className:'map-detail-tile'},getElement:()=>image,getBounds:()=>({
    getWest:()=>x,getEast:()=>x+160,getNorth:()=>715-y,getSouth:()=>715-y-143
  })};
  assert.equal(publicTile(layer)?.level,2);
  for(const cls of ['recon-terrain','map-zoom-private','leaflet-image-layer']){
    layer.options.className=cls;assert.equal(publicTile(layer),null);
  }
  layer.options.className='map-zoom-public';
  x=-1;assert.equal(publicTile(layer),null);
  x=999;y=590;assert.equal(publicTile(layer),null);
  x=0;y=0;
  image.src='blob:http://127.0.0.1:3100/sample';assert.equal(publicTile(layer),null);
});
