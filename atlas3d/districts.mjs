import * as T from '../vendor/three-0.180.0/three.module.min.js';
import {woodland} from './woodland.mjs';
import {surfaces} from './finish.mjs';
import {clippedRun} from './ranges.mjs';
import {UNIT} from './projection.mjs';

const root=new URL('blocks/',import.meta.url),sx=160,sz=143;
// Spatially split one downloaded quarter into at most sixteen units of work.
function partition(block) {
  const cells=new Map();
  for(const key of ['buildings','streets','details','trees']){
    for(const entry of block[key]) {
      const [x,z]=key==='details'?entry.slice(1,3):key==='streets'?[(entry[1]+entry[3])/2,(entry[2]+entry[4])/2]:entry;
      if(!(x>=0&&x<10240&&z>=0&&z<5720))throw Error('Not public');
      const i=Math.floor(x/sx),j=Math.floor(z/sz),id=i+'_'+j;
      if(!cells.has(id))cells.set(id,{id,x:(i+.5)*sx,z:(j+.5)*sz,buildings:[],streets:[],details:[],trees:[]});
      cells.get(id)[key].push(entry);
    }
  }
  for(const cell of cells.values()) {
    // Measured envelopes include long angled buildings, damaged ends and
    // structures crossing a cell's edge. A cell is owned only by its centre.
    let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity,high=0;
    const include=(x,z,w,d,h)=>{
      x0=Math.min(x0,x-w);x1=Math.max(x1,x+w);
      z0=Math.min(z0,z-d);z1=Math.max(z1,z+d);high=Math.max(high,h);
    };
    for(const [x,z,w,d,n,kind,cut,angle] of cell.buildings) {
      const t=(angle||0)*Math.PI/180,c=Math.abs(Math.cos(t)),s=Math.abs(Math.sin(t));
      const pad=cut?18:5;
      include(x,z,(w*c+d*s)*.5+pad,(d*c+w*s)*.5+pad,n*(kind==='F'||kind==='M'?7.2:5.9)+11);
    }
    for(const [w,x,z,a,b] of cell.streets) {
      include(x,z,w+2,w+2,11);include(a,b,w+2,w+2,11);
    }
    for(const [kind,x,z,len,angle] of cell.details) {
      if(['market','garages','kiosk','garden','bins','play'].includes(kind))include(x,z,30,30,13);
      else if(kind==='atc')include(x,z,15,15,62);
      else if(kind==='bascule')include(x,z,29,44,36);
      else if(kind==='paving')include(x,z,81,73,1);
      else if(kind==='crossing')include(x,z,36,36,11);
      else if(['pipe','wall','quay','wire','rail','fence','beam','jetty','conduit','levee'].includes(kind)) {
        include(x,z,Math.abs(Math.cos(angle))*len*.5+7,Math.abs(Math.sin(angle))*len*.5+7,11);
      }else if(['pool','court','track','tent','ward','canvas','runway','taxi','yard','beds','glasshouse','crusher','logs','switchyard','rubble','shell'].includes(kind)){
        if(kind==='switchyard')include(x,z,Math.hypot(len,angle)*.5+1,Math.hypot(len,angle)*.5+1,16);
        else include(x,z,len*.5+5,angle*.5+5,10);
      }else{
        const r=['crane','tower','plane','wreck','barge','ship','mast','dam','excavator','haul'].includes(kind)?85:Math.max(14,kind==='tank'?len+4:0);
        include(x,z,r,r,kind==='mast'?120:kind==='aerial'?55:r);
      }
    }
    if(x1>=x0)cell.extent=[(x0+x1)/(2*UNIT),(z0+z1)/(2*UNIT),(x1-x0)/(2*UNIT),(z1-z0)/(2*UNIT),high/UNIT];
  }
  return [...cells.values()];
}

// The footprint may be below the viewport while its roof or cast shadow
// is still visible. Project the entire prism before rejecting a chunk.
function inView(p,[x,z,w,d,h],margin) {
  const c=Math.abs(p.c),s=Math.abs(p.s);
  const u=(x-p.x)*p.c-(z-p.z)*p.s;
  if(Math.abs(u)>p.w*.5/p.scale+w*c+d*s+margin)return false;
  const v=((x-p.x)*p.s+(z-p.z)*p.c)*p.ct+p.level*p.st;
  const band=p.h*.5/p.scale+(w*s+d*c)*p.ct+margin;
  return v>=-band&&v<=band+(h+4.2)*p.st;
}
export function districts(scene,p,dirty,phone,ground,fail) {
  const requests=new Map(),residents=new Map(),built=new Map(),errors=new Map(),live=new Map();
  let index=null,busy=false,worker=null,material=null,closed=false,changed=false;
  let counters={},batch=0,lastPaint=0;
  // A short reverse swipe reuses the already uploaded buffers. Cap both
  // count and bytes, including geometries temporarily outside the frustum.
  const spares=new Map();
  function retire(item) {
    built.delete(item.id);
    if(item.mesh)item.mesh.visible=false;
    spares.set(item.id,item);
    changed=true;
  }
  function recycle(cell) {
    const item=spares.get(cell.id);
    if(!item)return;
    spares.delete(cell.id);
    if(item.level!==cell.level){forget(item);return;}
    built.set(cell.id,item);
    if(item.mesh)item.mesh.visible=true;
    changed=true;
  }
  function trim() {
    let n=0,bytes=0;
    for(const item of [...spares.values()].reverse()) {
      if(++n>(phone?10:19)||(bytes+=item.bytes)>(phone?5e6:12e6)) {
        spares.delete(item.id);forget(item);
      }
    }
  }
  const trees=woodland(scene,p,phone);
  let deadline=0;
  const retried=new Set();
  function clearError(id) {
    clearTimeout(errors.get(id));errors.delete(id);retried.delete(id);
  }
  function retry() {
    // Publish the queued retry before the next animation frame. A stale
    // idle snapshot must not report the failed block as already reloaded.
    if(errors.size)counters={...counters,loading:true};
    for(const id of errors.keys())clearError(id);
    dirty();
  }
  function showError(id,e) {
    if(closed)return;
    // One automatic retry per visit. Failed assets must not spin an animation
    // loop, starve the queue, or affect the original Leaflet layers.
    const timer=retried.has(id)?0:setTimeout(()=>{
      if(errors.get(id)!==timer)return;
      errors.delete(id);retried.add(id);dirty();
    },1800);
    errors.set(id,timer);
    console.warn('3D public block unavailable',id,e.message);
  }
  async function load(id) {
    const controller=new AbortController();
    requests.set(id,controller);
    let expired=false;
    const timeout=setTimeout(()=>{expired=true;controller.abort();},12000);
    try {
      const result=await fetch(new URL(id+'.json?v=flow1',root),{signal:controller.signal});
      if(!result.ok)throw Error('HTTP '+result.status);
      const data=await result.json();
      if(closed||controller.signal.aborted)return;
      if(id==='index'){
        const manifest=new Map();
        for(const [key,n,trees] of data) {
          if(!/^[0-9]-(?:[0-9]|1[0-5])$/.test(key)||manifest.has(key)
            ||![n,trees].every(i=>Number.isSafeInteger(i)&&i>=0))throw Error('Invalid public manifest');
          manifest.set(key,[n,trees]);
        }
        if(!manifest.size)throw Error('Empty manifest');
        index=manifest;
      }else{
        const [n,trees]=index.get(id);
        if(data.id!==id||data.buildings.length+data.streets.length+data.details.length!==n
          ||data.trees.length!==trees)throw Error('Mismatched public block');
        const cells=partition(data);
        if(cells.some(c=>Math.floor(c.z/572)+'-'+Math.floor(c.x/640)!==id))throw Error('Wrong public cell');
        residents.set(id,{cells,last:performance.now()});
      }
      clearError(id);
    } catch(e) {
      if(requests.get(id)===controller&&(expired||!controller.signal.aborted))showError(id,e);
    } finally {
      clearTimeout(timeout);
      if(requests.get(id)===controller)requests.delete(id);
      if(!closed)dirty();
    }
  }
  function releaseWorker() {
    clearTimeout(deadline);
    worker?.terminate();worker=null;busy=false;
  }
  function forget(item) {
    if(item.mesh){item.mesh.removeFromParent();item.mesh.geometry.dispose();}
    built.delete(item.id);changed=true;
  }
  function receive({data}) {
    if(closed)return;
    if(data.pixels){material??=surfaces(data.pixels);return;}
    clearTimeout(deadline);
    busy=false;
    const {id,level,error}=data;
    if(!error)clearError(id);
    if(error)showError(id,Error(error));
    else if(live.get(id)?.level===level) {
      const old=built.get(id);
      if(old)forget(old);
      let mesh=null;
      if(!data.empty){
        const geo=new T.BufferGeometry();
        for(const [key,[arr,size]] of Object.entries(data.attrs))geo.setAttribute(key,new T.BufferAttribute(arr,size));
        geo.setIndex(new T.BufferAttribute(data.index,1));
        // Batch.build already measured the bounds in the worker.
        geo.boundingSphere=new T.Sphere(new T.Vector3().fromArray(data.sphere),data.sphere[3]);
        material??=surfaces();
        mesh=new T.Mesh(geo,material);
        mesh.castShadow=mesh.receiveShadow=true;
        mesh.name='DEI / '+id;
        scene.add(mesh);
      }
      const bytes=mesh?data.index.byteLength+Object.values(data.attrs).reduce((n,[v])=>n+v.byteLength,0):0;
      built.set(id,{id,mesh,level,bytes,spans:data.spans,count:data.count||0});
      batch++;
      changed=true;
    }
    run();
    // Coalesce multiple worker replies before uploading the next batch
    // and refreshing the shadow map. Always paint the last reply.
    if(!busy || batch>=12 || performance.now()-lastPaint>95)dirty();
  }
  function run() {
    if(closed||busy)return;
    const task=[...live.values()].find(c=>built.get(c.id)?.level!==c.level&&!errors.has(c.id));
    if(!task)return;
    if(!worker){
      const target=new Worker(new URL('./geometry-worker.mjs?v=flow1',import.meta.url),{type:'module'});
      worker=target;
      target.onmessage=e=>{
        if(target!==worker||closed)return;
        try {receive(e);} catch(error) {fail(error);}
      };
      target.onerror=target.onmessageerror=e=>{
        e.preventDefault();
        if(target===worker&&!closed)fail(Error('Mesh worker unavailable'));
      };
      worker.postMessage({samples:p.ground.samples,textures:!material});
    }
    const {id,buildings,details,streets,level}=task;
    busy=true;
    deadline=setTimeout(()=>{if(!closed&&busy)fail(Error('Mesh worker timeout'));},18000);
    worker.postMessage({id,buildings,details,streets,level});
  }
  function update(season) {
    live.clear();
    const stamp=performance.now();
    const pending=[],needed=new Set(),cells=[];
    let missing=false;
    const visible=p.box();
    if(p.publicFrame && p.zoom>=2.35 && visible.x0<1280 && visible.z0<715 && visible.x1>0 && visible.z1>0) {
      if(!index){
        needed.add('index');
        if(!requests.has('index')&&!errors.has('index'))load('index');
        missing=errors.has('index');
      }else{
        const b=p.box(16),margin=17+Math.min(18,9*p.st/p.ct);
        const loX=Math.max(0,Math.floor((b.x0-margin)/80)),hiX=Math.min(15,Math.floor((b.x1+margin)/80));
        const loZ=Math.max(0,Math.floor((b.z0-margin)/71.5)),hiZ=Math.min(9,Math.floor((b.z1+margin)/71.5));
        for(let j=loZ;j<=hiZ;j++)for(let i=loX;i<=hiX;i++) {
          const key=j+'-'+i;
          if(!index.has(key)||(!index.get(key)[0]&&p.zoom<3.65))continue;
          needed.add(key);
          if(errors.has(key)){missing=true;continue;}
          const piece=residents.get(key);
          if(!piece) {
            if(!requests.has(key))pending.push([key,((i+.5)*80-p.x)**2+((j+.5)*71.5-p.z)**2]);
            continue;
          }
          piece.last=stamp;
          for(const cell of piece.cells) {
            const treeArea=p.zoom>=3.65&&cell.trees.length&&inView(p,[cell.x/UNIT,cell.z/UNIT,sx/(2*UNIT),sz/(2*UNIT),3.7],6);
            const structures=cell.extent&&inView(p,cell.extent,2+cell.extent[4]*.78);
            if(!treeArea&&!structures)continue;
            cell.inFrame=structures;
            const [u,v]=p.project(cell.x/UNIT,cell.z/UNIT);
            cell.distance=(u-p.w*.5)**2+(v-p.h*.5)**2;
            cell.level=p.zoom>=4.65?2:p.zoom>=3.28?1:0;
            cells.push(cell);
          }
        }
      }
    }
    for(const [key,r] of requests)if(!needed.has(key))r.abort();
    pending.sort((a,b)=>a[1]-b[1]);
    for(const [key] of pending){
      if(requests.size>=(phone?2:4))break;
      load(key);
    }
    const extra=[...residents.entries()].filter(([id])=>!needed.has(id)).sort((a,b)=>b[1].last-a[1].last);
    for(const [id] of extra.slice(phone?3:7))residents.delete(id);
    cells.sort((a,b)=>a.distance-b.distance);
    for(const cell of cells)if(cell.inFrame){live.set(cell.id,cell);recycle(cell);}
    for(const item of built.values())if(!live.has(item.id))retire(item);
    for(const id of errors.keys())if(!needed.has(id)&&!live.has(id))clearError(id);
    for(const id of retried)if(!needed.has(id)&&!live.has(id))retried.delete(id);
    trim();
    for(const {mesh,spans} of built.values()) {
      if(!mesh)continue;
      const [start,count]=clippedRun(p,spans),g=mesh.geometry;
      if(g.drawRange.start!==start||g.drawRange.count!==count){
        g.setDrawRange(start,count);changed=true;
      }
      mesh.visible=count>0;
    }
    run();
    if(trees.show(cells,season))changed=true;
    ground.update(cells);
    counters={trees:trees.count(),detailed:built.size>0,blocks:residents.size,cells:built.size,missing:missing||[...live.keys()].some(id=>errors.has(id)),
      loading:!!(requests.size||pending.length||busy),level:p.zoom<2.35?-1:cells[0]?.level??0,
      buildings:[...built.values()].reduce((sum,o)=>sum+o.count,0)};
  }
  function show(time,animate,season) {
    update(season);
    const state={changed,repeat:0};
    changed=false;batch=0;lastPaint=performance.now();return state;
  }
  function sleep() {
    live.clear();releaseWorker();
    for(const id of errors.keys())clearError(id);
    retried.clear();
    for(const r of requests.values())r.abort();
    requests.clear();
    for(const item of built.values())forget(item);
    for(const item of spares.values())forget(item);
    spares.clear();residents.clear();trees.clear();
  }
  function destroy() {
    closed=true;sleep();
    trees.destroy();material?.map.dispose();material?.dispose();
  }
  return {show,sleep,destroy,retry,surface:()=>material??=surfaces(),stats:()=>counters};
}
