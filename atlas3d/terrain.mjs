import * as T from '../vendor/three-0.180.0/three.module.min.js';
import {landscape} from './landscape.mjs';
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
export function terrain(scene,p,renderer,phone,invalidate) {
  const ground=landscape(p,phone,invalidate);
  let mesh;
  function show(layers,season) {
    let changed=ground.consume();
    if(!mesh){
      if(![...layers].some(publicTile))return changed;
      const material=new T.MeshLambertMaterial();
      ground.bind(material);
      mesh=new T.Mesh(surface(p),material);
      mesh.receiveShadow=true;
      scene.add(mesh);
      changed=true;
    }
    // Render only visible rows, retaining shared border normals and
    // a single draw call during phone pans and changes in azimuth.
    const {z0,z1}=p.box(2);
    const lo=Math.max(0,Math.floor(z0/cellZ)-1),hi=Math.min(rows,Math.ceil(z1/cellZ)+1);
    mesh.geometry.setDrawRange(lo*cols*6,Math.max(0,hi-lo)*cols*6);
    mesh.material.color.set(season==='winter'?0xe1e7ee:season==='autumn'?0xffe6ca:0xffffff);
    return changed;
  }
  function clear(){
    if(!mesh)return;
    mesh.removeFromParent();mesh.geometry.dispose();mesh.material.dispose();mesh=null;
  }
  return {show,clear,ground,count:()=>mesh?1:0,loading:()=>false};
}
