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

function makeTile(p,t,limit,anisotropy) {
  // Avoid allocating a 5K texture on low-memory devices at regional scales.
  // High zoom keeps the full 24 px/unit public tiles including their gutters.
  let image=t.image;
  if (t.image.naturalWidth>limit) {
    image=document.createElement('canvas');
    image.width=limit;image.height=Math.round(limit*t.image.naturalHeight/t.image.naturalWidth);
    const ctx=image.getContext('2d',{alpha:false});
    ctx.imageSmoothingQuality='high';ctx.drawImage(t.image,0,0,image.width,image.height);
  }
  const texture=new T.Texture(image);
  texture.colorSpace=T.SRGBColorSpace;
  texture.anisotropy=anisotropy;
  texture.needsUpdate=true;
  const material=new T.MeshLambertMaterial({map:texture,polygonOffset:true,polygonOffsetFactor:0,
    polygonOffsetUnits:(3-t.level)*3});
  const mesh=new T.Mesh(surface(p,t),material);
  mesh.receiveShadow=true;
  mesh.renderOrder=t.level;
  mesh.userData.level=t.level;
  return mesh;
}
function dispose(mesh) {
  mesh.removeFromParent();mesh.geometry.dispose();
  mesh.material.map.dispose();mesh.material.dispose();
}
export function terrain(scene,p,renderer,phone) {
  const meshes=new Map(), caps=renderer.capabilities, ground=landscape(p,phone);
  const anisotropy=Math.min(phone?2:4,caps.getMaxAnisotropy());
  let age=0,active=0;
  function show(layers,season) {
    age++;
    const b=p.box(2);
    const candidates=[];
    for(const layer of layers){
      const t=publicTile(layer);
      if(!t||t.x>b.x1||t.z>b.z1||t.x+t.width<b.x0||t.z+t.depth<b.z0)continue;
      candidates.push(t);
    }
    // Assign each visible quarter to its finest currently ready source.
    // Avoid uploading a whole overview when zoomed into one street.
    const chosen=new Set();
    candidates.sort((a,b)=>b.level-a.level);
    const r0=clamp(Math.floor(b.z0/71.5),0,rows/16),r1=clamp(Math.ceil(b.z1/71.5),0,rows/16);
    const c0=clamp(Math.floor(b.x0/80),0,cols/16),c1=clamp(Math.ceil(b.x1/80),0,cols/16);
    for(let i=c0;i<c1;i++)for(let j=r0;j<r1;j++) {
      const x=(i+.5)*80,z=(j+.5)*71.5;
      const tile=candidates.find(t=>t.x<x && x<t.x+t.width && t.z<z && z<t.z+t.depth);
      if(tile)chosen.add(tile);
    }
    active=chosen.size;
    const sizeBudget=phone?14e6:33e6;
    const cap=Math.sqrt(sizeBudget/Math.max(1,chosen.size));
    for (const t of chosen) {
      let mesh=meshes.get(t.image);
      const full=t.image.naturalWidth;
      const max= Math.min(caps.maxTextureSize, t.level===1&&phone?2880:full);
      const limit=Math.min(max,cap>=max||p.zoom>=4.5?max:Math.max(512,Math.ceil(cap/256)*256));
      if (mesh && limit>mesh.userData.limit && p.zoom>=4.5) {dispose(mesh);mesh=null;}
      if(!mesh){
        mesh=makeTile(p,t,limit,anisotropy);
        ground.bind(mesh.material,t);
        mesh.userData.limit=limit;
        meshes.set(t.image,mesh);scene.add(mesh);
      }
      mesh.material.color.set(season==='winter'?0xe1e7ee:season==='autumn'?0xffe6ca:0xffffff);
      mesh.visible=true;mesh.userData.age=age;
    }
    // Keep at most one (two on desktop) recently crossed high zoom
    // tiles resident. Only public imagery, never blobs or reconnaissance.
    let keep=phone?4.1e6:8.2e6;
    const inactive=[...meshes].filter(([,m])=>m.userData.age!==age)
      .sort((a,b)=>b[1].userData.age-a[1].userData.age);
    for(const [image,mesh] of inactive) {
      mesh.visible=false;
      const pixels=mesh.userData.limit**2;
      if(p.zoom>=3.65&&mesh.userData.level>=2&&pixels<=keep&&age-mesh.userData.age<120){
        keep-=pixels;
      }else{
        dispose(mesh);meshes.delete(image);
      }
    }
  }
  function clear(){meshes.forEach(dispose);meshes.clear();active=0;}
  return {show,clear,ground,count:()=>active};
}
