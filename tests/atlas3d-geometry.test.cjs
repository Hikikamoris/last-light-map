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
      if(x<0||x>=WIDTH||z<0||z>=HEIGHT){
        if(x>=WIDTH&&x<=WIDTH+65&&z>=268&&z<=353)assert(g.height(x,z)<=0&&g.height(x,z)>=-4);
        else assert.equal(g.height(x,z),0);
      }
      assert(x<=box.x1&&x>=box.x0&&z<=box.z1&&z>=box.z0);
      if(j%9===1) {
        const [a,b]=p.offset(x,z,p.w/2-u,p.h/2-v);
        assert(Math.hypot(a-p.x,b-p.z)<1e-5);
      }
    }
  }
  assert(error<.00001,'screen error '+error);
});

// Reviewed setbacks from the traced roof centres. Keep exact checks on
// every other coordinate, facade, rotation and original door count.
const setbacks=[
  [741,235,747,242],[1017,478,1018,482],[6664,71.5,6668,74],
  [6808.5,246,6814,246],[6837,223.5,6840,224],[6861,208,6863,211],
  [779.5,1444,785,1447],[715,1539.5,720,1541],[9335,1594.5,9335,1600],
  [1468.5,1401,1463,1404],[3412,1502,3434,1508,57,15],[3222,1538.5,3219,1538],
  [8524.5,1984,8522,1986],[9868,2202,9864,2206],[2376.5,1823,2375,1827],
  [2457,1803,2458,1803,57,30],[3145.5,2070,3142,2074],[3023.5,2244,3025,2246],
  [3976,2208,3976,2212],[4064,2233.5,4066,2230],[2125,2406.5,2129,2410],
  [2563.5,2414,2559,2417],[3085.5,2726,3088,2726],[3290,2382,3292,2382],
  [3419,2376,3418,2380],[3589.5,2762,3584,2783],[3961,2335,3959,2335],
  [2345,3092,2344,3095],[2369,3112,2368,3114],[2880.5,3317,2882,3317,39,17],
  [4607.5,3587,4605,3589],[5132.5,3598,5150,3626],[9270,4931.5,9272,4935],[5328.5,5226,5333,5233]
];
test('DEI / roads clear buildings and detached shelters',async()=>{
  const {box,overlaps}=await import('../tools/atlas3d/lots.mjs');
  const lanes=roads.map(([w,x,z,u,v])=>box((x+u)/2,(z+v)/2,Math.hypot(u-x,v-z),w,Math.atan2(v-z,u-x)));
  for(const [x,z,w,d,,,,a=0] of houses){
    const b=box(x,z,w,d,a*Math.PI/180);
    assert(!lanes.some(l=>l.d>=1.75&&overlaps(l,b)),[x,z].join());
  }
  for(const [k,x,z,w,d,a=0] of details)if(['crate','tent','ward','canvas'].includes(k)){
    const b=box(x,z,w,d,a*Math.PI/180);
    assert(!lanes.some(l=>overlaps(l,b)),[k,x,z].join());
  }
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
  const surveyed=o=>JSON.stringify([...o.slice(0,6),o[6]||0,o[7]||0]);
  const footprints=new Set(houses.map(surveyed));
  assert.equal(footprints.size,houses.length);
  let count=0;
  for(const t of survey) {
    assert.match(t.image,/^r[0-4]c[0-7]$/);
    const x0=Number(t.image[3])*1280,z0=Number(t.image[1])*1144;
    for(const [a,b,c,d,...spec] of t.buildings||[]) {
      const row=[(a+c)/2+Math.max(0,x0-1),(b+d)/2+Math.max(0,z0-1),c-a,d-b,...spec];
      const shift=setbacks.find(([x,z])=>row[0]===x&&row[1]===z);
      if(shift)row.splice(0,shift.length-2,...shift.slice(2));
      assert(footprints.delete(surveyed(row)),t.image+' '+row);
      count++;
    }
  }
  assert.equal(count,houses.length);
});


// Build a graph from the shipped, rounded coordinates, independently of
// the authoring code. Include joins in the middle of a segment (switches).
const tracks=details.filter(d=>d[0]==='rail').map(([,x,z,len,angle])=>{
  const u=Math.cos(angle)*len/2,v=Math.sin(angle)*len/2;
  return [3,x-u,z-v,x+u,z+v];
});
function meet([,x,z,u,v],[,a,b,c,d]){
  const dx=u-x,dz=v-z,ex=c-a,ez=d-b,k=dx*ez-dz*ex;
  if(!k)return;
  const t=((a-x)*ez-(b-z)*ex)/k,s=((a-x)*dz-(b-z)*dx)/k;
  if(t>=0&&t<=1&&s>=0&&s<=1)return [x+dx*t,z+dz*t];
}
function distance([,x,z,u,v],a,b){
  const dx=u-x,dz=v-z;
  const t=Math.max(0,Math.min(1,((a-x)*dx+(b-z)*dz)/(dx*dx+dz*dz)));
  return Math.hypot(x+t*dx-a,z+t*dz-b);
}
test('DEI / rail joins span streamed blocks and sidings have stops',()=>{
  const stops=details.filter(d=>d[0]==='buffer');
  const groups=tracks.map((_,i)=>i);
  const root=i=>groups[i]===i?i:(groups[i]=root(groups[i]));
  for(const [i,t] of tracks.entries()){
    for(const [x,z] of [t.slice(1,3),t.slice(3,5)]){
      let joined=false;
      for(const [j,r] of tracks.entries()){
        if(i===j)continue;
        const d=distance(r,x,z);
        if(d<2.01)joined=true;
        if(d<.35||meet(t,r))groups[root(i)]=root(j);
      }
      if(!joined&&Math.min(x,z,10240-x,5720-z)>2)
        assert(stops.some(([,a,b])=>Math.hypot(a-x,b-z)<.1),'open track '+[x,z]);
    }
  }
  assert.equal(new Set(groups.map((_,i)=>root(i))).size,1);
});
test('DEI / every road and foot crossing has a fitted deck and no phantom decks',()=>{
  const decks=details.filter(d=>d[0]==='crossing'),used=new Set();
  for(const r of roads)for(const t of tracks){
    const hit=meet(r,t);
    if(!hit)continue;
    const [x,z]=hit;
    const deck=decks.find(([,a,b])=>Math.hypot(a-x,b-z)<.2);
    assert(deck,'unprotected crossing '+hit);
    assert.equal(deck[3],r[0]);
    assert(Math.abs(Math.sin(deck[4]-deck[5]))>.35);
    used.add(deck);
  }
  assert(used.size>0);
  assert.equal(used.size,decks.length);
});

test('DEI / close-range surfaces span the road network including bridges and tile boundaries',()=>{
  const surfaces=new Map(),bridges=[];
  for(const [kind,x,z,len,angle,width]of details){
    if(kind==='paving')surfaces.set(Math.floor(x/160)+64*Math.floor(z/143),len[2]);
    if(kind==='beam'){
      const u=Math.cos(angle)*len/2,v=Math.sin(angle)*len/2;
      bridges.push([width,x-u,z-v,x+u,z+v]);
    }
  }
  function contains(x,z){
    const patch=surfaces.get(Math.floor(x/160)+64*Math.floor(z/143));
    if(!patch)return false;
    const [v,f]=patch;
    function area(i,j){return (v[i*2]-x)*(v[j*2+1]-z)-(v[j*2]-x)*(v[i*2+1]-z);}
    for(let i=0;i<f.length;i+=3){
      const a=area(f[i],f[i+1]),b=area(f[i+1],f[i+2]),c=area(f[i+2],f[i]);
      if(Math.max(a,b,c)<=.001||Math.min(a,b,c)>=-.001)return true;
    }
    return false;
  }
  for(const [w,x,z,a,b,,,,,dirt]of roads){
    if(w<=5||dirt)continue;
    const n=Math.ceil(Math.hypot(x-a,z-b)/3);
    for(let i=0;i<n;i++){
      const u=x+(a-x)*(i+.5)/n,v=z+(b-z)*(i+.5)/n;
      if(u<0||u>=10240||v<0||v>=5720)continue;
      assert(contains(u,v)||bridges.some(t=>distance(t,u,v)<t[0]/2+2.6),'no surface at '+[u,v]);
    }
  }
});
test('DEI / quarry floor, shared rim, frontmost click and revocation at both mesh densities',async()=>{
  const {excavate}=await import('../atlas3d/openpit.mjs');
  const {Ground,Projection}=await import('../atlas3d/projection.mjs');
  const {localGround}=await import('../atlas3d/perimeter.mjs');
  for(const mobile of [false,true]){
    const ground=localGround({},new Ground(()=>false));
    const build=east=>{
      const parent={geometry:{index:{array:new Uint32Array(256*160*6)}},add(){}};
      return excavate(parent,east,{bind(){}},null,()=>0,mobile,ground);
    };
    const left=build(false),right=build(true);
    for(let z=286;z<335;z+=.25)assert(Math.abs(ground.pit.get(false)(1280,z)-ground.pit.get(true)(1280,z))<1e-5);
    assert(ground.surfaceHeight(1284,307)<-12);
    for(const angle of [0,45,165,270]){
      const p=new Projection(ground).set(1280,308,4,angle,46,1240,880);
      for(const pixel of [[612,450],[839,469],[435,578],[560,369]]){
        const hit=p.pick(...pixel),actual=p.project(...hit);
        assert(Math.hypot(actual[0]-pixel[0],actual[1]-pixel[1])<.001);
      }
    }
    right();assert.equal(ground.pit.size,1);
    left();assert.equal(ground.pit.size,0);
  }
});

test('DEI / authored survey matches the pit edge, rejects a misplaced sheet and has no legacy trace',async()=>{
  const {decode,elevation}=await import('../atlas3d/survey.mjs?v=pit4');
  const {Ground}=await import('../atlas3d/projection.mjs');
  const meta={x:10240,z:2288,roads:[],buildings:[],trees:[],details:[]};
  const source=Buffer.concat([Buffer.from('DEI3'),Buffer.alloc(320*286*2),Buffer.from(JSON.stringify(meta))]);
  const tile=await decode(source,{west:1280,top:286},false,()=>true);
  assert(!tile.mask.some((v,i)=>i%4===3&&v));
  const g=new Ground(()=>false);
  assert(g.height(1280,310)<-3);
  for(let z=2288;z<=3432;z+=.75){
    assert(Math.abs(elevation(tile,10240,z)-8*g.height(1280,z/8))<1e-5);
  }
  await assert.rejects(decode(source,{west:0,top:286},true,()=>true),/outside sector/);
  assert.equal(await decode(source,{},false,()=>false),undefined);
});

test('DEI / all 30 recon grids meet the datum and never share grants across views',async()=>{
  const {classify,install,sectors}=await import('../atlas3d/survey.mjs?v=pit4');
  const {localGround}=await import('../atlas3d/perimeter.mjs');
  const pixels=new Uint8Array(160*143*4).fill(90);
  const a={fire(){}},b={fire(){}},ground=localGround(a,{height:()=>0});
  let count=0;
  for(let col=-1;col<=8;col++)for(let row=-1;row<=5;row++){
    if(col>=0&&col<8&&row>=0&&row<5)continue;
    const x=160*col,z=143*row,id='r'+row+'c'+col;
    const tile=classify(pixels,160,143,8*x,8*z);
    const remove=install(a,id,tile);
    assert(ground.height(x+80,z+70)>0);
    assert.equal(ground.height(x,z+30),0);
    assert.equal(ground.height(x+80,z+143),0);
    assert.equal(sectors(b).size,0);
    const replace=install(a,id,{...tile});
    remove();
    assert.equal(sectors(a).size,1);
    replace();
    assert.equal(ground.height(x+80,z+70),0);
    count++;
  }
  assert.equal(count,30);
});
test('DEI / all public exits feed the authorised approach with matching width and bearing',async()=>{
  const {exits}=await import('../atlas3d/exits.mjs');
  const compiler=await import('../tools/atlas3d/exits.mjs');
  assert.equal(compiler.exits(blocks),fs.readFileSync(path.join(root,'exits.mjs'),'utf8').replaceAll('\r',''));
  const {connections}=await import('../atlas3d/continuity.mjs');
  const {approach}=await import('../atlas3d/perimeter.mjs');
  const {Batch}=await import('../atlas3d/batch.mjs');
  for(const w of [160,640]){
    const h=w*143/160,mask=new Uint8Array(w*h*4);
    const all=[];
    for(let i=-1;i<=8;i++)for(let j=-1;j<=5;j++){
      if(i>=0&&i<8&&j>=0&&j<5)continue;
      all.push(...connections({x:i*1280,z:j*1144,w,h,mask,buildings:[]}));
    }
    assert.equal(all.length,exits.length);
    for(const [x,z,u,v,width,dirt] of exits){
      const road=all.find(({points:[[a,b]]})=>x===a&&z===b);
      assert(road&&road.width===width&&road.dirt===dirt);
      const [a,b]=road.points[1];
      assert(Math.abs((a-x)*v-(b-z)*u)<1e-6);
      const batch=new Batch({height:()=>0});approach(batch,road,2);
      assert(batch.pos.length&&batch.pos.every(Number.isFinite));
    }
  }
});
test('DEI / shade fragments are dry and contiguous water survives both survey levels',async()=>{
  const {water}=await import('../atlas3d/continuity.mjs');
  for(const w of [160,640]){
    const h=w*143/160,mask=new Uint8Array(w*h*4);
    for(let i=0;i<w*h;i++)if(i%w<w/5||i%3===0)mask[i*4+1]=255;
    water(mask,w,h);
    for(let i=0;i<w*h;i++){
      if(i%w<w/6)assert.equal(mask[i*4+1],255);
      if(i%w>w/3)assert.equal(mask[i*4+1],0);
    }
  }
});
test('DEI / industrial canal follows the quay on both sides of each bridge',async()=>{
  const {waterways}=await import('../tools/atlas3d/hydrology.mjs');
  const shore=waterways({info:{width:1,height:1},data:[0]});
  for(let x=3636;x<4296;x+=2)assert(shore.at(x,2918),'canal x='+x);
  for(let z=2920;z<3440;z+=2)assert(shore.at(4192,z),'canal z='+z);
  for(const x of [3637,3702,3770])assert(shore.at(x,2918));
  for(const [x,z]of [[3900,2949],[4230,3125],[4160,3125],[3930,2892]])assert(!shore.at(x,z));
});
test('DEI / dock clearance covers the hull, excludes trees and restores the former pond to land',async()=>{
  const {waterways}=await import('../tools/atlas3d/hydrology.mjs');
  const shore=waterways({info:{width:1,height:1},data:[0]});
  const old=waterways({info:{width:1,height:1},data:[255]});
  for(let z=3005;z<=3350;z+=2)assert(!old.at(4319,z));
  for(const block of blocks)for(const [x,z] of block.trees)assert(!shore.at(x,z),'wet tree '+[x,z]);
  const [,,start,,width]=details.find(d=>d[0]==='barge'&&d[1]===4734);
  const clearance=Math.ceil(width/2*Math.hypot(1,166/385));
  for(let x=4734;x<=5560;x+=2){
    const z=x<=5119?start+(x-4734)*166/385:3894+.41*(x-5119);
    for(let dz=-clearance;dz<=clearance;dz+=2)assert(shore.at(x,z+dz),'shoal '+[x,z+dz]);
    if(x>5119)assert(!roads.some(r=>distance(r,x,z)<clearance+r[0]/2),'road in channel '+x);
  }
  const {Batch}=await import('../atlas3d/batch.mjs');
  const {Ground}=await import('../atlas3d/projection.mjs');
  const {bascule}=await import('../atlas3d/bridge.mjs');
  const bridge=details.find(d=>d[0]==='bascule'),mesh=new Batch(new Ground());
  const [,x,z,,,degrees]=bridge,angle=degrees*Math.PI/180;
  bascule(mesh,bridge,2);
  assert(mesh.pos.length);
  for(let i=0;i<mesh.pos.length;i+=3){
    const lateral=-(mesh.pos[i]-x)*Math.sin(angle)+(mesh.pos[i+2]-z)*Math.cos(angle);
    assert(Math.abs(lateral)>clearance,'obstruction at '+lateral);
  }
});
test('DEI / side ramps meet quay paving along the whole width of each entrance',()=>{
  const quays=details.filter(d=>d[0]==='quay');
  let count=0;
  for(const [kind,x,z,len,angle,,,,ramps]of details){
    if(kind!=='beam'||!ramps)continue;
    for(const [at,dir,reach] of ramps){
      count++;
      for(const delta of [-1.55,0,1.55]){
        const u=at-len/2+delta,v=dir*reach;
        const px=x+Math.cos(angle)*u-Math.sin(angle)*v,pz=z+Math.sin(angle)*u+Math.cos(angle)*v;
        assert(quays.some(([,cx,cz,w,a,d])=>{
          const dx=px-cx,dz=pz-cz;
          return Math.abs(dx*Math.cos(a)+dz*Math.sin(a))<=w/2+.04&&
            Math.abs(dz*Math.cos(a)-dx*Math.sin(a))<=(d||3.1)/2+.04;
        }),'missing quay at '+[px,pz]);
      }
    }
  }
  assert.equal(count,10);
});
test('DEI / exported stair coordinates match the doors actually drawn by both mesh builders',async()=>{
  const {Batch}=await import('../atlas3d/batch.mjs');
  const {building}=await import('../atlas3d/building.mjs');
  const {entrances}=await import('../atlas3d/entrances.mjs');
  const {kit}=await import('../atlas3d/finish.mjs');
  class Probe extends Batch {
    wall(x,z,u,v,y,h,cell){
      if(cell===kit.door||cell===kit.garage){
        const [a,,b]=this.local((x+u)/2,0,1);
        this.drawn.push([a,b]);
      }
    }
  }
  for(const h of houses){
    if(['M','F'].includes(h[5]))continue;
    const mesh=new Probe({height:()=>0});
    mesh.drawn=[];
    building(mesh,h,2);
    const expected=entrances(h);
    assert.equal(mesh.drawn.length,expected.length,h.join());
    for(const [x,z] of mesh.drawn){
      assert(expected.some(o=>{
        const [a,b]=o.at(1);
        return Math.hypot(x-a,z-b)<.001;
      }),'incorrect landing at '+[x,z]);
    }
  }
});

test('DEI / every entrance keeps a stair-to-street connection in exported geometry',async()=>{
  const {entrances}=await import('../atlas3d/entrances.mjs');
  // Independent of construction order. Join endpoints and tees in the
  // rounded data, including at a bend shortened by the curve fitter.
  const groups=roads.map((_,i)=>i);
  const root=i=>groups[i]===i?i:(groups[i]=root(groups[i]));
  for(let i=0;i<roads.length;i++){
    const a=roads[i];
    for(let j=0;j<i;j++){
      const b=roads[j];
      if(Math.abs(a[1]-b[1])>250||Math.abs(a[2]-b[2])>250)continue;
      if(meet(a,b)||distance(a,b[1],b[2])<.24||distance(a,b[3],b[4])<.24||
        distance(b,a[1],a[2])<.24||distance(b,a[3],a[4])<.24)groups[root(i)]=root(j);
    }
  }
  const access=new Set(roads.map((a,i)=>a[0]>=3.5?root(i):-1));
  let n=0;
  const missing=[];
  for(const h of houses){
    const doors=entrances(h);
    const original=h.slice(0,8);
    const resize=setbacks.find(([, ,x,z,w])=>w&&x===h[0]&&z===h[1]);
    if(resize)original.splice(2,2,...({3434:[62,16],2458:[68,36],2882:[51,22]})[h[0]]);
    assert.equal(new Set(doors.map(o=>o.code)).size,entrances(original).length,'lost entrance '+h);
    for(const door of doors){
      const [x,z]=door.at(1),[a,b]=door.at(2);
      const i=roads.findIndex(t=>t[0]<=2.3&&Math.hypot(x-t[1],z-t[2])<.02&&distance(t,a,b)<.02);
      if(i<0||!access.has(root(i)))missing.push([h[0],h[1],door.code]);
      n++;
    }
  }
  assert.deepEqual(missing,[]);
  assert(n>=1321);
});

test('DEI / flower beds flank steps and play spaces are inside residential yards',async()=>{
  const {entrances}=await import('../atlas3d/entrances.mjs');
  const homes=houses.filter(h=>['B','P','A','V','H'].includes(h[5]));
  const steps=homes.flatMap(h=>entrances(h).map(o=>o.at(1)));
  const traffic=roads.filter(t=>t[0]>=3.5||t[9]);
  for(const [kind,x,z,w,d,a] of details){
    if(kind==='garden'){
      assert(steps.some(([u,v])=>Math.hypot(x-u,z-v)<9.2),'distant garden '+[x,z]);
      assert(homes.some(h=>Math.abs(inside(h,x,z)+3.55)<.03),'garden away from wall '+[x,z]);
    }
    if(kind!=='play')continue;
    const near=homes.filter(([u,v])=>Math.hypot(u-x,v-z)<112&&!traffic.some(t=>meet(t,[0,x,z,u,v])));
    assert(near.some(([u,v])=>near.some(([i,j])=>(u-x)*(i-x)+(v-z)*(j-z)<0)),'open fringe '+[x,z]);
    assert(!traffic.some(t=>distance(t,x,z)<t[0]*.5+26.9),'roadside play '+[x,z]);
    assert(roads.some(t=>t[0]<=2.3&&distance(t,x-13*Math.sin(a),z+13*Math.cos(a))<.02));
  }
});

test('DEI / decorative parcels have appropriate access and no centreline through the lot',()=>{
  const kinds=new Set(['market','kiosk','garages','play','bins','garden']);
  const stock=new Set();
  for(const [kind,x,z,w,d,a,i]of details){
    if(!kinds.has(kind))continue;
    stock.add(kind+i);
    const u=x-Math.sin(a)*d/2,v=z+Math.cos(a)*d/2;
    if(kind!=='garden')assert(roads.some(t=>distance(t,u,v)<t[0]*.51+3.3),kind+' approach '+[x,z]);
    assert(!roads.some(t=>distance(t,x,z)<Math.min(w,d)*.49),kind+' across street '+[x,z]);
  }
  for(const kind of kinds)for(const i of [0,1])assert(stock.has(kind+i));
});

function inside(h,x,z) {
  const [a,b,w,d,,,,rotation]=h,r=(rotation||0)*Math.PI/180,u=x-a,v=z-b;
  return Math.min(w/2-Math.abs(u*Math.cos(r)+v*Math.sin(r)),d/2-Math.abs(-u*Math.sin(r)+v*Math.cos(r)));
}
test('DEI / road centrelines, neighbouring roof centres and vehicles do not cut through surveyed footprints',()=>{
  const avoid=new Set(['rail','plane','shell','wreck','wagon','engine','car','bus','tank','fountain','tent','barge','ward','canvas','haul','excavator','mast','dish','crane','switchyard']);
  for(const h of houses) {
    const [a,b,w,d]=h;
    for(const [,x,z,x1,z1] of roads.concat(tracks)) {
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

test('DEI / both edges of traced bends and curbs meet after sheet splits',()=>{
  const ends=new Map();
  for(const row of roads){
    const [w,x,z]=row,key=[w,x,z].join('/');
    if(!ends.has(key))ends.set(key,[]);
    ends.get(key).push(row);
  }
  let joins=0;
  for(const [w,x,z,u,v,,skew] of roads) {
    if(!skew)continue;
    const next=ends.get([w,u,v].join('/'))||[];
    const angle=Math.atan2(v-z,u-x);
    const match=next.find(([,a,b,c,d,start])=>{
      const bend=Math.tan((Math.atan2(d-b,c-a)-angle)/2);
      return Math.abs(bend-start)<.013 && Math.abs(start+skew)<.015;
    });
    assert(match,'No continuation at '+[u,v,skew]);
    const theta=Math.atan2(match[4]-v,match[3]-u),half=w*.51+2.35;
    for(const dir of [-1,1]){
      const corner=(r,k)=>[u+half*dir*(k*Math.cos(r)-Math.sin(r)),v+half*dir*(k*Math.sin(r)+Math.cos(r))];
      const [a,b]=corner(angle,skew),[c,d]=corner(theta,match[5]);
      assert(Math.hypot(a-c,b-d)<.16,[a,b,c,d]);
    }
    joins++;
  }
  assert(joins>1250,'No matching street joins: '+joins);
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
          if(level===2&&items!==roads&&row[0]!=='yard'&&b.pos.length===before)assert.fail('no geometry '+row);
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

test('DEI / close-range mesh culling preserves every visible vertex and its shadow across camera angles',async()=>{
  const {clippedRun,span,sunVector}=await import('../atlas3d/ranges.mjs');
  const {Projection,Ground,UNIT}=await import('../atlas3d/projection.mjs');
  const {random}=await import('../atlas3d/finish.mjs');
  const p=new Projection(new Ground()),rng=random(302);
  let kept=0,skipped=0;
  for(let i=0;i<320;i++) {
    p.set(409,399,4+3.25*rng(),i*7,61*rng(),i%2?375:1600,i%2?733:870);
    const batch={pos:[],indices:[]},spans=[];
    const scale=UNIT/p.scale;
    for(let j=0;j<32;j++) {
      const first=batch.pos.length,start=batch.indices.length;
      const offset=scale*p.w*(j/32-.5)*5;
      const a=p.x*UNIT+offset*p.c,c=p.z*UNIT-offset*p.s;
      const w=2+rng()*38,d=6+rng()*13,h=3+rng()*80;
      for(const x of [a-w,a+w])for(const z of [c-d,c+d])for(const y of [0,h])batch.pos.push(x,y,z);
      batch.indices.length+=36;
      spans.push(span(batch,first,start));
    }
    const [start,count]=clippedRun(p,spans);
    for(let j=0;j<32;j++) {
      const visible=j*36>=start&&j*36<start+count;
      if(visible){kept++;continue;}
      skipped++;
      for(let k=j*24;k<(j+1)*24;k+=3) {
        const [x,y,z]=batch.pos.slice(k,k+3);
        for(const t of [0,.5,1]){
          const [sx,sy,sz]=sunVector;
          const [u,v]=p.project((x-sx*y/sy*t)/UNIT,(z-sz*y/sy*t)/UNIT,y*(1-t)/UNIT);
          if(u>=0&&u<=p.w&&v>=0&&v<=p.h)assert.fail('Visible object was culled');
        }
      }
    }
  }
  assert(kept>0&&skipped>kept);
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

test('DEI / rotated lines follow the same triangles as markers and editing adds only the intended point',async()=>{
  const {Projection,Ground}=await import('../atlas3d/projection.mjs');
  const {section,nearestEdge}=await import('../atlas3d/paths.mjs');
  const {random}=await import('../atlas3d/finish.mjs');
  const rng=random(2499),ground=new Ground((x,z)=>Math.sin(x*.06)+Math.cos(z*.085)>.62);
  const p=new Projection(ground);
  let samples=0;
  for(let i=0;i<420;i++){
    const [x,z,u,v]=i===0?[-100,-143,1440,858]:i===1?[100,0,100,715]:i===2?[0,35,1280,35]:
      [rng()*1600-160,rng()*1001-143,rng()*1600-160,rng()*1001-143];
    const parts=section(ground,x,z,u,v);
    p.set(x,z,rng()*8-1,rng()*720-360,i%2?61:31,412,786);
    for(let j=1;j<parts.length;j++){
      const a=parts[j-1],b=parts[j],f=.24;
      const A=p.project(...a),B=p.project(...b),px=a[0]+f*(b[0]-a[0]),pz=a[1]+f*(b[1]-a[1]);
      const direct=p.project(px,pz);
      assert(Math.abs(direct[1]-A[1]-f*(B[1]-A[1]))<1e-5);
      assert(a[3]<b[3]);
      samples++;
    }
    const f=rng();
    const hit=nearestEdge(p,x+f*(u-x),z+f*(v-z),[[x,z],[u,v]],false);
    assert.equal(hit.index,0);assert(hit.distance<1e-5&&Math.abs(hit.t-f)<1e-6);
  }
  assert(samples>28000);
  assert.deepEqual(nearestEdge(p,1,1,[[1,1]],true),{index:0,t:0,distance:0});
  assert.equal(nearestEdge(p,1,1,[],false).index,-1);
});

test('West airfield / continuous runway clear of roads and trees, two apron links',()=>{
  const strips=details.filter(d=>d[0]==='runway').sort((a,b)=>a[1]-b[1]);
  assert.equal(strips.length,17);
  for(const [i,[,x,z,w,d]] of strips.entries()){
    assert.deepEqual([x,z,w,d],[208+96*i,3151,96,72]);
    for(const [width,a,b,c,e] of roads){
      const r=width/2+2;
      assert(Math.max(a,c)+r<x-w/2||Math.min(a,c)-r>x+w/2||
        Math.max(b,e)+r<z-d/2||Math.min(b,e)-r>z+d/2);
    }
  }
  for(const block of blocks)for(const [x,z] of block.trees)
    assert(x<150||x>1802||Math.abs(z-3151)>46);
  const links=details.filter(d=>d[0]==='taxi');
  assert.equal(links.length,2);
  for(const [,x,z,w,d] of links){
    assert.equal(z+d/2,3115);
    assert(details.some(([k,a,b])=>k==='plane'&&a===x&&b<z));
  }
});
test('Northern service road / detached cottage and workshop have separate footprints',()=>{
  const pair=houses.filter(([x,z])=>Math.abs(x-3350)<30&&Math.abs(z-2070)<20);
  assert.equal(pair.length,2);
  const [a,b]=pair;
  assert(Math.abs(a[0]-b[0])>(a[2]+b[2])/2+5);
});
