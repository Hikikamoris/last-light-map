import * as T from '../vendor/three-0.180.0/three.module.min.js';
import {sectors,elevation} from './survey.mjs';
import {woodland} from './woodland.mjs';
import {Batch} from './batch.mjs';
import {building} from './building.mjs';

export function localGround(map,base){
  const ground=Object.create(base),live=sectors(map);
  ground.height=(x,z)=>{
    if(x>=0&&z>=0&&x<=1280&&z<=715)return base.height(x,z);
    const tile=live.get('r'+Math.floor(z/143)+'c'+Math.floor(x/160));
    return tile?elevation(tile,x*8,z*8)/8:0;
  };
  return ground;
}
function relief(t,land){
  const geo=new T.PlaneGeometry(1280,1144,40,32);
  geo.rotateX(-Math.PI/2);
  geo.translate(t.x+640,0,t.z+572);
  const pos=geo.attributes.position;
  for(let i=0;i<pos.count;i++)pos.setY(i,t.heights[i]);
  geo.computeVertexNormals();
  const field=new T.DataTexture(t.mask,t.w,t.h);
  field.magFilter=field.minFilter=T.LinearFilter;
  field.needsUpdate=true;
  const mat=new T.MeshLambertMaterial();
  land.bind(mat,{field,origin:new T.Vector2(t.x,t.z)});
  const mesh=new T.Mesh(geo,mat);
  mesh.receiveShadow=true;
  return {mesh,field,models:null,lod:''};
}
export function perimeter(map,scene,p,phone,land,city){
  const live=sectors(map),drawn=new Map(),woods=woodland(scene,p,phone);
  let count=0;
  function discard(id){
    const piece=drawn.get(id);
    if(!piece)return;
    const {mesh,field,models}=piece;
    mesh.removeFromParent();mesh.geometry.dispose();mesh.material.dispose();field.dispose();
    if(models){models.removeFromParent();models.geometry.dispose();}
    drawn.delete(id);
  }
  function reset(id){
    if(id)discard(id);
    else for(const key of drawn.keys())discard(key);
    woods.clear();count=0;
  }
  function show(season){
    const bounds=p.box(8),cells=[];
    let changed=false;
    count=0;
    for(const [id,t] of live){
      const inFrame=t.x/8<=bounds.x1+4&&t.z/8<=bounds.z1+4&&
        t.x/8+160>=bounds.x0-4&&t.z/8+143>=bounds.z0-4;
      if(!inFrame){if(drawn.has(id)){discard(id);changed=true;}continue;}
      let part=drawn.get(id);
      if(!part){
        part=relief(t,land);drawn.set(id,part);scene.add(part.mesh);changed=true;
      }
      part.mesh.material.color.set(season==='winter'?0xe1e7ee:season==='autumn'?0xffe6ca:0xffffff);
      if(p.zoom>=3.65){
        if(!t.cells){
          const grid=new Map();
          for(const tree of t.trees){
            const x=Math.floor(tree[0]/160),z=Math.floor(tree[1]/143),key=x+'/'+z;
            if(!grid.has(key))grid.set(key,{x:x*20,z:z*17.875,id:key,trees:[]});
            grid.get(key).trees.push(tree);
          }
          t.cells=[...grid.values()];
        }
        for(const c of t.cells)if(c.x<=bounds.x1+6&&c.z<=bounds.z1+6&&c.x+26>=bounds.x0&&c.z+24>=bounds.z0)cells.push(c);
      }
      if(!t.buildings.length)continue;
      const level=p.zoom<2.35?-1:p.zoom<3.28?0:p.zoom<4.65?1:2;
      const visible=level<0?[]:t.buildings.filter(([x,z,w,d])=>{
        const r=Math.max(w,d)/16+4;
        return x/8+r>=bounds.x0&&x/8-r<=bounds.x1&&z/8+r>=bounds.z0&&z/8-r<=bounds.z1;
      });
      count+=visible.length;
      const lod=level+'/'+visible.map(b=>b[0]+':'+b[1]).join('/');
      if(part.lod===lod)continue;
      part.lod=lod;changed=true;
      if(part.models){part.models.removeFromParent();part.models.geometry.dispose();part.models=null;}
      if(visible.length){
        const batch=new Batch(p.ground);
        for(const row of visible)building(batch,row,level);
        part.models=batch.build(city.surface());
        if(part.models)scene.add(part.models);
      }
    }
    return woods.show(cells,season)||changed;
  }
  return {show,reset,destroy(){reset();woods.destroy();},
    stats:()=>({surveyTiles:drawn.size,surveyTrees:woods.count(),surveyBuildings:count})};
}
