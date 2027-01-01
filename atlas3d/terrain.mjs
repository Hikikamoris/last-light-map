import {excavate} from './openpit.mjs';
import * as T from '../vendor/three-0.180.0/three.module.min.js';
import {landscape} from './landscape.mjs?v=flow1';
import {cellX,cellZ,cols,rows,HEIGHT,WIDTH,UNIT} from './projection.mjs';

const levels=new Map([['map-base-overview',0],['map-base-full',1],['map-detail-tile',2],['map-zoom-public',3]]);
const publicPrefix=new URL('../assets/maps/',import.meta.url).href;

// Only a loaded public layer may activate the terrain. Private or decrypted
// images cannot enter the geometry, material or overview.
export function publicTile(layer) {
  const name=layer.options?.className?.split(' ').find(v=>levels.has(v));
  if(!name)return null;
  const image=layer.getElement(), b=layer.getBounds();
  if(!image?.complete || !image.naturalWidth || !image.src.startsWith(publicPrefix))return null;
  const x=b.getWest(), z=HEIGHT-b.getNorth(), width=b.getEast()-x, depth=b.getNorth()-b.getSouth();
  if(x < -.00001 || z < -.00001 || x+width > WIDTH+.00001 || z+depth > HEIGHT+.00001)return null;
  return {x,z,width,depth,image,level:levels.get(name)};
}

function surface(p) {
  const points=[],indices=[],s=cols+1;
  for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
    const k=j*s+i;
    points.push(i*cellX*UNIT,p.ground.samples[k]*UNIT,j*cellZ*UNIT);
    if(i<cols&&j<rows)indices.push(k,k+s,k+1,k+s,k+s+1,k+1);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(points,3));
  geo.setIndex(indices);geo.computeVertexNormals();
  return geo;
}

// Public imagery is an availability signal only. Draw one stable relief
// surface with the model's material maps. No photographic LOD or tile upload.
export function terrain(scene,p,renderer,phone,invalidate,standalone=false) {
  const ground=landscape(p,phone,invalidate);
  let mesh,indices,windowBounds,releasePit;
  // Retain the shared positions and normals. Pack only the visible rectangle
  // into one draw, reusing the range until the camera leaves its guard band.
  function clip(geo) {
    const {x0,x1,z0,z1}=p.box(2);
    const l=Math.max(0,Math.floor(x0/cellX)-1),r=Math.min(cols,Math.ceil(x1/cellX)+1);
    const t=Math.max(0,Math.floor(z0/cellZ)-1),b=Math.min(rows,Math.ceil(z1/cellZ)+1);
    if(l>=r||t>=b){geo.setDrawRange(0,0);windowBounds=null;return;}
    const old=windowBounds;
    if(old&&l>=old.l&&r<=old.r&&t>=old.t&&b<=old.b&&
      old.r-old.l<=(r-l)*2+8&&old.b-old.t<=(b-t)*2+8)return;
    const left=Math.max(0,l-3),right=Math.min(cols,r+3);
    const top=Math.max(0,t-3),bottom=Math.min(rows,b+3);
    windowBounds={l:left,r:right,t:top,b:bottom};
    let count=0;
    for(let row=top;row<bottom;row++){
      geo.index.array.set(indices.subarray((row*cols+left)*6,(row*cols+right)*6),count);
      count+=(right-left)*6;
    }
    geo.index.clearUpdateRanges();
    geo.index.addUpdateRange(0,count);
    geo.index.needsUpdate=true;
    geo.setDrawRange(0,count);
  }
  function show(layers,season) {
    let changed=ground.consume();
    if(!mesh){
      if(standalone?!p.publicFrame:![...layers].some(publicTile))return changed;
      const material=new T.MeshLambertMaterial();
      ground.bind(material);
      mesh=new T.Mesh(surface(p),material);
      releasePit=excavate(mesh,false,ground,null,(x,z)=>p.ground.height(x/8,z/8)*8,phone,p.ground);
      const index=mesh.geometry.index;
      indices=index.array.slice();
      index.setUsage(T.DynamicDrawUsage);
      mesh.receiveShadow=true;
      scene.add(mesh);
      changed=true;
    }
    clip(mesh.geometry);
    mesh.material.color.set(season==='winter'?0xe1e7ee:season==='autumn'?0xffe6ca:0xffffff);
    return changed;
  }
  function clear(){
    if(!mesh)return;
    releasePit();mesh.removeFromParent();mesh.geometry.dispose();mesh.material.dispose();mesh=null;indices=null;windowBounds=null;
  }
  return {show,clear,ground,count:()=>mesh?1:0,loading:()=>false};
}
