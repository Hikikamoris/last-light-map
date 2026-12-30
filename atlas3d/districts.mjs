import * as T from '../vendor/three-0.180.0/three.module.min.js';
import {woodland} from './woodland.mjs';
import {surfaces} from './finish.mjs';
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
  return [...cells.values()];
}
export function districts(scene,p,dirty,phone,ground) {
  const requests=new Map(),residents=new Map(),built=new Map(),errors=new Map(),live=new Map();
  let index=null,busy=false,worker=null,material=null,closed=false,changed=false;
  let counters={};
  const trees=woodland(scene,p,phone);
  function showError(id,e) {
    if(closed||e.name==='AbortError')return;
    errors.set(id,Date.now()+10000);
    console.warn('3D public block unavailable',id,e.message);
  }
  async function load(id) {
    const controller=new AbortController();
    requests.set(id,controller);
    try {
      const result=await fetch(new URL(id+'.json',root),{signal:controller.signal});
      if(!result.ok)throw Error('HTTP '+result.status);
      const data=await result.json();
      if(closed||controller.signal.aborted)return;
      if(id==='index')index=new Map(data.map(([key,n])=>[key,n]));
      else residents.set(id,{cells:partition(data),last:performance.now()});
      errors.delete(id);
    } catch(e) {showError(id,e);}
    finally {
      if(requests.get(id)===controller)requests.delete(id);
      if(!closed)dirty();
    }
  }
  function forget(item) {
    if(item.mesh){item.mesh.removeFromParent();item.mesh.geometry.dispose();}
    built.delete(item.id);changed=true;
  }
  function receive({data}) {
    busy=false;
    const {id,level,error}=data;
    if(closed)return;
    if(error)showError(id,Error(error));
    else if(live.get(id)?.level===level) {
      const old=built.get(id);
      if(old)forget(old);
      let mesh=null;
      if(!data.empty){
        const geo=new T.BufferGeometry();
        for(const [key,[arr,size]] of Object.entries(data.attrs))geo.setAttribute(key,new T.BufferAttribute(arr,size));
        geo.setIndex(new T.BufferAttribute(data.index,1));
        geo.computeBoundingSphere();
        mesh=new T.Mesh(geo,material);
        mesh.castShadow=mesh.receiveShadow=true;
        mesh.name='DEI / '+id;
        scene.add(mesh);
      }
      built.set(id,{id,mesh,level,count:data.count||0});
      changed=true;
    }
    run();dirty();
  }
  function run() {
    if(closed||busy)return;
    const task=[...live.values()].find(c=>built.get(c.id)?.level!==c.level&&!errors.has(c.id));
    if(!task)return;
    if(!worker){
      worker=new Worker(new URL('./geometry-worker.mjs',import.meta.url),{type:'module'});
      worker.onmessage=receive;
      worker.onerror=e=>{
        busy=false;
        for(const id of live.keys())errors.set(id,Infinity);
        console.warn('3D mesh worker',e.message);dirty();
      };
      worker.postMessage({samples:p.ground.samples});
    }
    if(!material)material=surfaces();
    const {id,buildings,details,streets,level}=task;
    busy=true;
    worker.postMessage({id,buildings,details,streets,level});
  }
  function update(season) {
    live.clear();
    const stamp=performance.now(),now=Date.now();
    const pending=[],needed=new Set(),cells=[];
    let missing=false;
    for(const [key,t] of errors)if(t<now)errors.delete(key);
    const visible=p.box();
    if(p.zoom>=2.35 && visible.x0<1280 && visible.z0<715 && visible.x1>0 && visible.z1>0) {
      if(!index){
        needed.add('index');
        if(!requests.has('index')&&!errors.has('index'))load('index');
        missing=errors.has('index');
      }else{
        const b=p.box(18),margin=15;
        const loX=Math.max(0,Math.floor((b.x0-margin)/80)),hiX=Math.min(15,Math.floor((b.x1+margin)/80));
        const loZ=Math.max(0,Math.floor((b.z0-margin)/71.5)),hiZ=Math.min(9,Math.floor((b.z1+margin)/71.5));
        for(let j=loZ;j<=hiZ;j++)for(let i=loX;i<=hiX;i++) {
          const key=j+'-'+i;
          if(!index.has(key)||(!index.get(key)&&p.zoom<3.65))continue;
          needed.add(key);
          if(errors.has(key)){missing=true;continue;}
          const piece=residents.get(key);
          if(!piece) {
            if(!requests.has(key))pending.push([key,((i+.5)*80-p.x)**2+((j+.5)*71.5-p.z)**2]);
            continue;
          }
          piece.last=stamp;
          for(const cell of piece.cells) {
            const [u,v]=p.project(cell.x/UNIT,cell.z/UNIT);
            const dx=Math.abs(u-p.w*.5)/p.scale,dz=Math.abs(v-p.h*.5)/p.scale;
            const radius=27;
            if(dx>p.w/2/p.scale+radius||dz>p.h/2/p.scale+radius*p.ct+7)continue;
            cell.distance=dx*dx+dz*dz;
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
    for(const cell of cells)if(cell.buildings.length||cell.streets.length||cell.details.length)live.set(cell.id,cell);
    for(const item of built.values())if(!live.has(item.id))forget(item);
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
    changed=false;return state;
  }
  function sleep() {
    live.clear();
    for(const r of requests.values())r.abort();
    for(const item of built.values())forget(item);
    residents.clear(); trees.clear();
  }
  function destroy() {
    closed=true;sleep();
    trees.destroy();worker?.terminate();material?.map.dispose();material?.dispose();
  }
  return {show,sleep,destroy,stats:()=>counters};
}
