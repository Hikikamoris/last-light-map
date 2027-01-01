import * as T from '../vendor/three-0.180.0/three.module.min.js';
import {landscape} from './landscape.mjs';
import {cellX,cellZ,cols,rows,HEIGHT,WIDTH,UNIT,clamp} from './projection.mjs';

const levels=new Map([['map-base-overview',0],['map-base-full',1],['map-detail-tile',2],['map-zoom-public',3]]);
const publicPrefix=new URL('../assets/maps/',import.meta.url).href;

// Only approved public layers may ever become GPU textures. In particular,
// blob URLs and privately decrypted tiles never enter any mesh, worker or cache.
export function publicTile(layer) {
  const name=layer.options?.className?.split(' ').find(v=>levels.has(v));
  if(!name)return null;
  const image=layer.getElement(), b=layer.getBounds();
  if(!image?.complete || !image.naturalWidth || !image.src.startsWith(publicPrefix))return null;
  const x=b.getWest(), z=HEIGHT-b.getNorth(), width=b.getEast()-x, depth=b.getNorth()-b.getSouth();
  if(x < -.00001 || z < -.00001 || x+width > WIDTH+.00001 || z+depth > HEIGHT+.00001)return null;
  return {x,z,width,depth,image,level:levels.get(name)};
}

function surface(p,t) {
  const x0=Math.round(t.x/cellX),z0=Math.round(t.z/cellZ);
  const x1=Math.round((t.x+t.width)/cellX),z1=Math.round((t.z+t.depth)/cellZ);
  const points=[],indices=[],uv=[],s=x1-x0+1;
  for(let j=z0;j<=z1;j++) for(let i=x0;i<=x1;i++){
    const x=i*cellX, z=j*cellZ;
    const k=points.length/3;
    points.push(x*UNIT,p.ground.samples[j*(cols+1)+i]*UNIT,z*UNIT);
    uv.push((x-t.x)/t.width,1-(z-t.z)/t.depth);
    if(i<x1&&j<z1)indices.push(k,k+s,k+1,k+s,k+s+1,k+1);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(points,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.setIndex(indices);geo.computeVertexNormals();
  return geo;
}

function makeTile(p,t,limit,anisotropy,bitmap) {
  // Avoid allocating a 5K texture on low-memory devices at regional scales.
  // High zoom keeps the full 24 px/unit public tiles including their gutters.
  let image=bitmap||t.image;
  if (!bitmap&&t.image.naturalWidth>limit) {
    image=document.createElement('canvas');
    image.width=limit;image.height=Math.round(limit*t.image.naturalHeight/t.image.naturalWidth);
    const ctx=image.getContext('2d',{alpha:false});
    ctx.imageSmoothingQuality='high';ctx.drawImage(t.image,0,0,image.width,image.height);
  }
  const texture=new T.Texture(image);
  if(bitmap){
    texture.flipY=false;
    texture.onUpdate=()=>{bitmap.close();texture.onUpdate=null;};
  }
  texture.colorSpace=T.SRGBColorSpace;
  texture.anisotropy=anisotropy;
  texture.needsUpdate=true;
  const material=new T.MeshLambertMaterial({map:texture,polygonOffset:true,polygonOffsetFactor:0,
    polygonOffsetUnits:(3-t.level)*3});
  const mesh=new T.Mesh(surface(p,t),material);
  mesh.receiveShadow=true;
  mesh.renderOrder=t.level;
  mesh.userData.level=t.level;
  mesh.userData.pixels=image.width*image.height;
  return mesh;
}
function dispose(mesh) {
  mesh.removeFromParent();mesh.geometry.dispose();
  mesh.material.map.image?.close?.();
  mesh.material.map.dispose();mesh.material.dispose();
}
export function terrain(scene,p,renderer,phone,invalidate) {
  const preparing=new Map();
  function discard(image,task){
    task.request.abort();
    if(task.bitmap)task.bitmap.close();
    preparing.delete(image);
  }
  function prepare(image,limit){
    let task=preparing.get(image);
    if(task&&task.limit>=limit)return task;
    if(task)discard(image,task);
    if(typeof createImageBitmap!=='function')return {ready:true,limit};
    if([...preparing.values()].filter(item=>!item.ready).length>=(phone?2:3))return {ready:false};
    task={limit,ready:false,request:new AbortController()};preparing.set(image,task);
    const options={imageOrientation:'flipY',premultiplyAlpha:'none'};
    if(limit<image.naturalWidth)Object.assign(options,{resizeWidth:limit,
      resizeHeight:Math.round(limit*image.naturalHeight/image.naturalWidth),resizeQuality:'high'});
    (async()=>{
      try{
        // Chrome can synchronously re-decode a hidden <img> (including
        // the 5K base) during a WebGL upload. Decode the cached public
        // file as a Blob off the rendering thread instead.
        const response=await fetch(image.src,{mode:'same-origin',cache:'force-cache',signal:task.request.signal});
        if(!response.ok)throw Error('Public texture unavailable');
        const source=await response.blob();
        if(preparing.get(image)!==task)return;
        task.bitmap=await createImageBitmap(source,options);
      }catch{ /* Fall back to the original HTML image on older engines. */ }
      if(preparing.get(image)!==task){task.bitmap?.close();return;}
      task.ready=true;invalidate();
    })();
    return task;
  }
  const meshes=new Map(), caps=renderer.capabilities, ground=landscape(p,phone,invalidate);
  const anisotropy=Math.min(phone?2:4,caps.getMaxAnisotropy());
  let age=0,active=0;
  function show(layers,season) {
    age++;
    const b=p.box(2);
    const candidates=[];
    // Keep the last public base while Leaflet hands over to a larger image.
    const backup=[...meshes.values()].find(m=>m.userData.level===0)?.userData.tile;
    for(const layer of layers){
      const t=publicTile(layer);
      if(!t||t.x>b.x1||t.z>b.z1||t.x+t.width<b.x0||t.z+t.depth<b.z0)continue;
      candidates.push(t);
    }
    // Assign each visible quarter to its finest currently ready source.
    // Avoid uploading a whole overview when zoomed into one street.
    const chosen=new Set(),areas=[];
    candidates.sort((a,b)=>b.level-a.level);
    const r0=clamp(Math.floor(b.z0/71.5),0,rows/16),r1=clamp(Math.ceil(b.z1/71.5),0,rows/16);
    const c0=clamp(Math.floor(b.x0/80),0,cols/16),c1=clamp(Math.ceil(b.x1/80),0,cols/16);
    for(let i=c0;i<c1;i++)for(let j=r0;j<r1;j++) {
      const x=(i+.5)*80,z=(j+.5)*71.5;
      // A rotated viewport's bounding box can contain several 12 MB
      // image tiles completely outside the frame. Test the other two axes.
      const [u,v]=p.project(x,z,2.1);
      const dx=40*Math.abs(p.c)+35.75*Math.abs(p.s);
      const dy=(40*Math.abs(p.s)+35.75*Math.abs(p.c))*p.ct+2.1*p.st;
      if(u < -2-dx*p.scale || u>p.w+2+dx*p.scale || v < -2-dy*p.scale || v>p.h+2+dy*p.scale)continue;
      const area=candidates.filter(t=>t.x<x && x<t.x+t.width && t.z<z && z<t.z+t.depth);
      if(area.length){areas.push(area);chosen.add(area[0]);}
    }
    let changed=ground.consume();
    const sizeBudget=phone?14e6:33e6;
    const cap=Math.sqrt(sizeBudget/Math.max(1,chosen.size));
    const wanted=new Set(),paint=new Set();
    function ready(t){
      const mesh=meshes.get(t.image);
      const full=t.image.naturalWidth;
      const max= Math.min(caps.maxTextureSize, t.level===1&&phone?2880:full);
      const limit=Math.min(max,cap>=max||p.zoom>=4.5?max:Math.max(512,Math.ceil(cap/256)*256));
      if(mesh&&(limit<=mesh.userData.limit||p.zoom<4.5))return true;
      wanted.add(t.image);
      t.task=prepare(t.image,limit);
      return !!mesh||t.task.ready;
    }
    for(const area of areas){
      const t=area.find(ready)||backup;
      if(t)paint.add(t);
    }
    for(const [image,task] of preparing)if(!wanted.has(image)){
      discard(image,task);
      // A cancelled request frees a slot for a different visible tile.
      if(!task.ready)invalidate();
    }
    changed=changed||active!==paint.size;active=paint.size;
    for(const t of paint){
      let mesh=meshes.get(t.image);
      if(t.task?.ready){
        if(mesh)dispose(mesh);
        mesh=makeTile(p,t,t.task.limit,anisotropy,t.task.bitmap);
        preparing.delete(t.image);
        ground.bind(mesh.material,t);
        mesh.userData.limit=t.task.limit;
        delete t.task;
        mesh.userData.tile=t;
        meshes.set(t.image,mesh);scene.add(mesh);
        changed=true;
      }
      if(!mesh.visible)changed=true;
      mesh.material.color.set(season==='winter'?0xe1e7ee:season==='autumn'?0xffe6ca:0xffffff);
      mesh.visible=true;mesh.userData.age=age;
    }
    // Bounded LRU by original pixel count, even after the upload bitmap
    // closes. Only public imagery, never decrypted reconnaissance.
    let keep=phone?5e6:15e6;
    const inactive=[...meshes].filter(([,m])=>m.userData.age!==age)
      .sort((a,b)=>b[1].userData.age-a[1].userData.age);
    for(const [image,mesh] of inactive) {
      mesh.visible=false;
      const pixels=mesh.userData.pixels;
      if(pixels<=keep&&age-mesh.userData.age<180){
        keep-=pixels;
      }else{
        dispose(mesh);meshes.delete(image);
      }
    }
    return changed;
  }
  function clear(){for(const [image,task] of preparing)discard(image,task);meshes.forEach(dispose);meshes.clear();active=0;}
  return {show,clear,ground,count:()=>active,loading:()=>preparing.size>0};
}
