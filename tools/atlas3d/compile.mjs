// Optional authoring tool. Runtime needs no Node, package manager or native dependencies.
// node tools/atlas3d/compile.mjs (authoring dependencies: sharp and clipper-lib).
import {createRequire} from 'node:module';
import {writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {waterways} from './hydrology.mjs';
import {paving} from './paving.mjs';
import {lots,clearRoads} from './lots.mjs';
import {exits} from './exits.mjs';
import {cover,overview} from './cover.mjs';
import {connect} from './connections.mjs';
import {survey} from './survey.mjs';
const sharp=createRequire(import.meta.url)('sharp');
const out=new URL('../../atlas3d/blocks/',import.meta.url);
await mkdir(out,{recursive:true});
const blocks=new Map(),count={buildings:0,streets:0,details:0,trees:0};
let seed=487;
const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
function add(type,x,z,value) {
  if(!(x>=0&&x<10240&&z>=0&&z<5720))throw Error('Outside the public map '+JSON.stringify([type,x,z,value]));
  const id=Math.floor(z/572)+'-'+Math.floor(x/640);
  if(!blocks.has(id))blocks.set(id,{id,buildings:[],streets:[],details:[],trees:[]});
  blocks.get(id)[type].push(value);count[type]++;
}
// Long physical structures are segmented before partitioning. The cell of
// the midpoint owns each segment, avoiding double objects at streaming seams.
const spans=[];
const lines=new Set(['pipe','wall','quay','wire','rail','fence','beam','jetty','conduit','levee']);
function features(details,ox,oz) {
  for(const [kind,x,z,...args] of details) {
    if(kind==='yard'&&(args[0]>108||args[1]>108)) {
      const nx=Math.ceil(args[0]/108),nz=Math.ceil(args[1]/108),w=args[0]/nx,d=args[1]/nz;
      for(let j=0;j<nz;j++)for(let i=0;i<nx;i++) {
        const a=x+ox+(i+.5-nx*.5)*w,b=z+oz+(j+.5-nz*.5)*d;
        add('details',a,b,[kind,a,b,w,d]);
      }
      continue;
    }
    if(!lines.has(kind)) {
      add('details',x+ox,z+oz,[kind,x+ox,z+oz,...args]);
      continue;
    }
    const [ex,ez,width,landings]=args,dx=ex-x,dz=ez-z;
    if(kind==='rail')tracks.push([width||2.6,x+ox,z+oz,ex+ox,ez+oz]);
    const length=Math.hypot(dx,dz),n=Math.ceil(length/93);
    const match=(px,pz)=>details.some(t=>t[0]===kind&&t[5]===width&&
      (t[1]===px&&t[2]===pz&&px===ex&&pz===ez||t[3]===px&&t[4]===pz&&px===x&&pz===z));
    if(kind==='beam')spans.push({x:x+ox,z:z+oz,dx,dz,length,width});
    for(let i=0;i<n;i++) {
      const px=ox+x+dx*(i+.5)/n,pz=oz+z+dz*(i+.5)/n;
      const round=v=>Math.round(v*1000)/1000;
      add('details',px,pz,[kind,round(px),round(pz),round(length/n),kind==='quay'?Math.atan2(dz,dx):round(Math.atan2(dz,dx)),width||0,...(kind==='beam'?[i===0&&!match(x,z),i===n-1&&!match(ex,ez),...(landings?[landings]:[])]:[])]);
    }
  }
}
// Both pieces of a coping meet on a shared angle bisector, even across
// source sheets. Positive offsets extend the local +Z edge along +X.
function joinQuays(blocks){
  const ends=new Map();
  for(const block of blocks.values())for(const row of block.details){
    if(row[0]!=='quay')continue;
    const [,x,z,len,a,w]=row;
    for(const dir of [-1,1]){
      const key=[Math.round((x+dir*Math.cos(a)*len/2)*10),Math.round((z+dir*Math.sin(a)*len/2)*10)].join();
      if(!ends.has(key))ends.set(key,[]);
      ends.get(key).push({row,a,dir,w:w||3.1});
    }
    row.push(0,0);
  }
  for(const pair of ends.values()){
    if(pair.length!==2)continue;
    for(const p of pair){
      const other=pair.find(o=>o!==p);
      if(other.w!==p.w)continue;
      const turn=other.a-p.a+(other.dir===p.dir?Math.PI:0);
      const shift=-Math.tan(turn/2)*p.w/2;
      if(Math.abs(shift)<Math.min(p.row[3],other.row[3])*.48)p.row[p.dir===1?7:6]=shift;
    }
  }
}
function avoid(details) {
  const pads=[];
  for(const [kind,x,y,w,d] of details) {
    if(lines.has(kind))continue;
    const [a,b]=['yard','pool','court','track','tent','ward','canvas','runway','glasshouse','logs','beds','switchyard','dam'].includes(kind)?[w*.5,d*.5]:
      ['tank','fountain','impact','tower'].includes(kind)?[w,w]:
        kind==='plane'?[32,32]:kind==='wreck'?[50,36]:[4,4];
    pads.push([x-a,y-b,x+a,y+b]);
  }
  return pads;
}
function blocked(x,z,list,roads) {
  for(const [a,b,c,d,levels,kit,cut,rotation] of list) {
    const u=x-(a+c)/2,v=z-(b+d)/2;
    if(Math.abs(u)+Math.abs(v)>c-a+d-b+12)continue;
    const r=(rotation||0)*Math.PI/180;
    if(Math.abs(u*Math.cos(r)+v*Math.sin(r))<(c-a)/2+5 &&
       Math.abs(v*Math.cos(r)-u*Math.sin(r))<(d-b)/2+5)return true;
  }
  for(const [w,...points] of roads)for(let i=2;i<points.length;i+=2){
    const u=x-points[i-2],v=z-points[i-1];
    const a=points[i]-points[i-2],b=points[i+1]-points[i-1];
    const t=Math.max(0,Math.min(1,(a*u+b*v)/(a*a+b*b)));
    if((u-t*a)**2+(v-t*b)**2<(w*.5+3)**2)return true;
  }
  return false;
}
// Miter each bend and trim pavements at actual intersections. A long street
// can be streamed in pieces without resetting its lane markings in every piece.
// Preserve street axes. Only trim the tips of walking-path bends, never
// displace the first or last point (front door or street connection).
function roundWalk(line,joins){
  if(line[0]>5||line.length<7)return line;
  const path=line.slice(0,3);
  for(let i=3;i<line.length-2;i+=2){
    const x=line[i],z=line[i+1],u=line[i-2]-x,v=line[i-1]-z,a=line[i+2]-x,b=line[i+3]-z;
    const l=Math.hypot(u,v),r=Math.hypot(a,b),cos=(u*a+v*b)/(l*r);
    const radius=Math.min(.29*l,.29*r,line[0]*.85);
    if(joins.some(([i,j])=>Math.abs(i-x)<=radius+.25&&Math.abs(j-z)<=radius+.25)||cos<-.93||cos>.14||radius<line[0]*.55){path.push(x,z);continue;}
    for(const t of [0,.5,1]){
      const f=radius*(1-t)**2/l,g=radius*t*t/r;
      path.push(x+f*u+g*a,z+f*v+g*b);
    }
  }
  path.push(...line.slice(-2));path.dirt=line.dirt;
  return path;
}
function section(lines) {
  const edges=[];
  for(const line of lines) {
    const [w,...points]=line;
    let path=0;
    for(let i=2;i<points.length;i+=2) {
      const x=points[i-2],z=points[i-1],dx=points[i]-x,dz=points[i+1]-z;
      const len=Math.hypot(dx,dz);
      if(!len)throw Error('Zero-length street');
      const axis=Math.atan2(dz,dx);
      const turn=a=>Math.round(Math.tan(a/2)*1000)/1000;
      const start=i===2?0:turn(axis-Math.atan2(z-points[i-3],x-points[i-4]));
      // Adjacent segments share the same mitre. The outgoing axis
      // is measured in reverse at the far end of the current segment.
      const end=i===points.length-2?0:turn(axis-Math.atan2(points[i+3]-points[i+1],points[i+2]-points[i]));
      const radius=w*.51+(w>5?2.78:.6);
      if(!Number.isFinite(start+end)||Math.abs(end-start)*radius>=len)throw Error('Overlapping street mitres at '+[x,z]);
      edges.push({w,x,z,dx,dz,len,path,start,end,points,dirt:line.dirt});
      path+=len;
    }
  }
  for(const edge of edges) {
    const {w,x,z,dx,dz,len,path,start,end,points}=edge,gaps=[];
    for(const o of edges) {
      if(o.points===points||w>5&&o.w<=5)continue;
      const det=dx*o.dz-dz*o.dx;
      if(Math.abs(det)<len*o.len*.115)continue;
      const u=((o.x-x)*o.dz-(o.z-z)*o.dx)*len/det;
      const v=((o.x-x)*dz-(o.z-z)*dx)*o.len/det;
      if(u<-o.w||u>len+o.w||v<-w*.68||v>o.len+w*.68)continue;
      const space=(o.w*.54+1.55)/Math.max(.69,Math.abs(det)/(len*o.len));
      gaps.push([u-space,u+space]);
    }
    for(const c of crossings){
      const u=((c.x-x)*dx+(c.z-z)*dz)/len;
      const side=Math.abs((c.x-x)*dz-(c.z-z)*dx)/len;
      const half=(4+Math.abs(Math.cos(c.rail-c.angle))*(w*.5+2.6))/Math.abs(Math.sin(c.rail-c.angle))+2;
      if(side<3&&u>=-half&&u<=len+half)gaps.push([u-half,u+half]);
    }
    // Keep poles and zebras off the structure and its ramp transitions.
    for(const t of spans){
      const offset=((t.x-x)*dx+(t.z-z)*dz)/len;
      const side=Math.abs((t.x-x)*dz-(t.z-z)*dx)/len;
      const cos=(t.dx*dx+t.dz*dz)/(len*t.length);
      if(side<t.width/2+3&&Math.abs(cos)>.95)
        gaps.push([Math.min(offset,offset+cos*t.length)-6,Math.max(offset,offset+cos*t.length)+6]);
    }
    // A sliver of kerb between two junctions is not a pedestrian island.
    gaps.sort((a,b)=>a[0]-b[0]);
    for(let i=1;i<gaps.length;i++){
      if(gaps[i][0]-gaps[i-1][1]>=4)continue;
      gaps[i-1][1]=Math.max(gaps[i-1][1],gaps[i][1]);
      gaps.splice(i--,1);
    }
    const count=Math.ceil(len/122);
    const round=n=>Math.round(n*100)/100;
    for(let j=0;j<count;j++){
      const lo=j*len/count,hi=(j+1)*len/count;
      const holes=gaps.filter(([a,b])=>b>lo-4&&a<hi+4).map(([a,b])=>[round(a-lo),round(b-lo)]).sort((a,b)=>a[0]-b[0]);
      const a=round(x+j*dx/count),b=round(z+j*dz/count),c=round(x+(j+1)*dx/count),d=round(z+(j+1)*dz/count);
      add('streets',(a+c)/2,(b+d)/2,[w,a,b,c,d,j===0?start:0,j+1===count?end:0,holes,round(path+lo),...(edge.dirt?[edge.dirt]:[])]);
    }
  }
}
const network=[],tracks=[],samples=Buffer.alloc(1280*715);
for(let row=0; row<5;row++)for(let col=0;col<8;col++) {
  const name='r'+row+'c'+col;
  const tile=survey.find(v=>v.image===name)||{};
  // Editing one neighbourhood cannot reshuffle distant forests.
  seed=487+row*16381+col*7919;
  const ox=col*1280-(col?1:0),oz=row*1144-(row?1:0);
  const {buildings=[],streets=[],details=[]}=tile;
  for(const [x,z,b,d,...options] of buildings) {
    if(b<=x||d<=z)throw Error('Invalid footprint '+name+': '+x+','+z);
    const cx=ox+(x+b)/2,cz=oz+(z+d)/2;
    add('buildings',cx,cz,[cx,cz,b-x,d-z,...options]);
  }
  features(details,ox,oz);
  const obstacles=[...buildings,...avoid(details)];
  const clearances=[...streets,...(tile.clear||[]),...details.filter(a=>lines.has(a[0])).map(([,x,z,u,v,w])=>[w||3,x,z,u,v])];
  for(const [w,...coords] of streets) {
    const line=[w,...coords.map((v,i)=>v+(i%2?oz:ox))];
    line.dirt=tile.unsealed?.(w,coords)?2:tile.dirt||w===3.5?1:0;
    network.push(line);
  }
  const src=new URL('../../assets/maps/detail/'+name+'.webp',import.meta.url);
  const {data,info}=await sharp(fileURLToPath(src)).removeAlpha().raw().toBuffer({resolveWithObject:true});
  for(let y=0;y<143;y++)for(let x=0;x<160;x++){
    let vegetation=0;
    for(let j=0;j<8;j+=2)for(let i=0;i<8;i+=2){
      const k=((y*8+j+(row?1:0))*info.width+x*8+i+(col?1:0))*3;
      vegetation+=Math.min(1,Math.max(0,(data[k+1]-data[k+2]+.83*(data[k+1]-data[k])-3)/15));
    }
    samples[(row*143+y)*1280+col*160+x]=Math.round(255*vegetation/16);
  }
  // Fill the sampling gutter with a separate seed. Sampling the nearest
  // interior tree patch keeps a continuous canopy without reshuffling it.
  function gutter(x,z){
    const u=Math.max(4,Math.min(info.width-5,x)),v=Math.max(4,Math.min(info.height-5,z));
    let lo=255,hi=0,s=0;
    for(let i=-4;i<=4;i+=2)for(let j=-4;j<=4;j+=2){
      const o=((v+j)*info.width+u+i)*3,g=data[o+1];
      lo=Math.min(lo,g);hi=Math.max(hi,g);s+=g-data[o+2];
    }
    if(s<212||hi-lo<21||lo>54||blocked(x,z,obstacles,clearances))return;
    add('trees',x+ox,z+oz,[x+ox,z+oz,9+((x*13+z*11)%13)]);
  }
  for(let i=6;i<1279;i+=14){
    gutter(i,2+i%4);gutter(i,1134+i%9);
  }
  for(let j=7;j<1140;j+=14){
    gutter(2+j%4,j);gutter(1270+j%9,j);
  }
  // A sparse canopy model, not an inventory of individual trees. Use green chroma,
  // local contrast and a dark neighbour to exclude asphalt, open fields and water.
  const step = buildings.length>40?10:14;
  for(let j=6;j<1140-step;j+=step)for(let i=6;i<1276-step;i+=step){
    const x=i+Math.floor(rand()*step),z=j+Math.floor(rand()*step);
    let r=0,g=0,b=0,lo=255,hi=0;
    for(let v=-4;v<=4;v+=2)for(let u=-4;u<=4;u+=2) {
      const o=((z+v)*info.width+x+u)*3;
      r+=data[o];g+=data[o+1];b+=data[o+2];lo=Math.min(lo,data[o+1]);hi=Math.max(hi,data[o+1]);
    }
    r/=25;g/=25;b/=25;
    if(g<16||g>93||r>g+3.8||g-b<8||hi-lo<21||lo>54||blocked(x,z,obstacles,clearances))continue;
    const mature=(g-b>=14||lo<29) && hi-lo>30;
    const h=mature? 12+Math.floor(rand()*12) : 5+Math.floor(rand()*8);
    add('trees',x+ox,z+oz,[x+ox,z+oz,h]);
  }
}
// The remaining three inland spurs serve logging clearings. Leave the
// shoreline paths at their waterfront destinations.
features([
  ['logs',589,2141,23,11,-22],['logs',583,2123,18,8,-22],
  ['logs',6356,749,22,10,75],['logs',6334,750,13,9,75],
  ['logs',7585,2033,26,10,69],['logs',7609,2028,17,9,69]
],0,0);
const mask=await sharp(fileURLToPath(new URL('../../assets/atmosphere/shoreline.png',import.meta.url)))
  .extractChannel('alpha').raw().toBuffer({resolveWithObject:true});
const shore=waterways(mask),wet=shore.at;
joinQuays(blocks);
// Modelled channels supersede the tree candidates from the original atlas.
for(const block of blocks.values()){
  block.trees=block.trees.filter(([x,z])=>{
    for(const dx of [-4,0,4])for(const dz of [-4,0,4])if(wet(x+dx,z+dz))return false;
    // Clear the runway shoulders, both approach fans and the apron.
    if(x<1820&&Math.abs(z-3151)<58+Math.max(0,160-x)*.16)return false;
    if(x>1080&&x<1660&&z>2970&&z<3110)return false;
    if([[585,2132],[6345,750],[7598,2030]].some(([u,v])=>Math.hypot(x-u,z-v)<25))return false;
    if(Math.hypot((x-10240)/392,(z-2480)/235)<1.08)return false;
    return true;
  });
}
// Close the surveyed woodland tracks, island bridge approach and village
// streets before clipping pavement, assigning crossings or serving entrances.
for(const line of [
  [3.5,7680,311,7718,299,7787,215,7835,194],
  [6,5345,3640,5404,3659,5480,3671,5550,3694,5634,3761],
  [5.7,8536,2828,8538,2869,8552,2892,8575,2893,8592,2869],
  [4,8263,2898,8270,2938,8275,2994,8299,3054],
  [3.5,7183,1143,7181,1074,7208,1020,7337,932],
  [7,1354,1143,1371,1118,1420,1108,1501,1143],
  [4,1996,3811,2118,3782,2281,3758],
  [4,1682,4881,1602,4955,1477,4998,1281,5101],
  [4,2162,4972,2155,5022],
  [4,4502,4087,4416,4029],
  [4,1281,4079,1364,4015,1384,3867],
  [4,5409,4972,5370,5099],
  [4,3498,1426,3392,1420],
  [4,7093,427,7134,362],
  [4,1282,1606,1213,1708],
  [4,2061,1733,1942,1817],
  [4,5179,3432,5199,3360],
  [4,6297,5349,6205,5646],
  [4,2749,828,2745,661],
  [4,2017,1440,2191,1591],
  [4,2560,3896,2450,3704],
  [3.5,7603,1145,7645,1208,7656,1355,7642,1568,7583,1789,7556,1914],
  [4,1670,1003,1693,971],
  [6,9260,1500,9241,1487,9208,1485,9161,1505],
  [8,1279,2075,1251,2071,1218,2061],
  [4,5541,1974,5447,1998],
  [5,6399,2464,6365,2452,6347,2464],
  [4,6489,2440,6539,2401,6614,2388,6657,2405],
  [3.5,6794,2676,6812,2706,6809,2733,6793,2756],
  [3.5,8496,4063,8447,3986,8440,3908,8516,3771,8610,3700],
  [4,8945,5179,8933,5210,8894,5230,8858,5227],
  [3.5,9337,4688,9258,4657,9116,4670,9051,4726],
  [4,2279,5073,2306,5096,2316,5158,2311,5240],
  [4,1184,5463,1233,5425,1294,5287,1281,5101],
  [4,9401,3068,9430,3136,9530,3200,9662,3224,9722,3336]
]){
  line.dirt=line[0]<=4?1:0;
  network.push(line);
}
clearRoads(blocks,network,wet,false);
const crossings=connect(network,tracks,blocks,wet,add);
// Preserve tees when rounding bends and use the exact same axes for
// the clipped surface, street graph and overview raster.
const joins=network.flatMap(line=>[line.slice(1,3),line.slice(-2)]);
for(const [i,line] of network.entries())network[i]=roundWalk(line,joins);
section(network);
clearRoads(blocks,network,wet,true);
lots(blocks,wet,add);
count.trees=[...blocks.values()].reduce((s,b)=>s+b.trees.length,0);
await cover(sharp,blocks,shore,samples,fileURLToPath(new URL('../cover.png',out)));
await overview(sharp,blocks,fileURLToPath(new URL('../overview.png',out)));
paving(network,tracks,spans,add);
await writeFile(new URL('../exits.mjs',out),exits(blocks.values()));
const index=[];
for(const [id,block] of [...blocks].sort(([a],[b])=>a.localeCompare(b))) {
  index.push([id,block.buildings.length+block.streets.length+block.details.length,block.trees.length]);
  await writeFile(new URL(id+'.json',out),JSON.stringify(block)+'\n');
}
await writeFile(new URL('index.json',out),JSON.stringify(index)+'\n');
console.log(count,blocks.size);
