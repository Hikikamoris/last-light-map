import {damApproach} from './landmarks.mjs?v=flow1';
import {excavate} from './openpit.mjs';
import * as T from '../vendor/three-0.180.0/three.module.min.js';
import {sectors,elevation} from './survey.mjs?v=pit4';
import {woodland} from './woodland.mjs';
import {Batch} from './batch.mjs';
import {building} from './building.mjs';

import {kit} from './finish.mjs';
import {street,prop} from './streets.mjs?v=flow1';

// Cut the first cross-section on the sheet edge and miter subsequent bends.
// Use the atlas pavement palette and UV phase even on diagonal hand-offs.
export function approach(batch,{points,width,dirt,bridge},level){
  const angles=points.slice(1).map(([x,z],i)=>Math.atan2(z-points[i][1],x-points[i][0]));
  let phase=0;
  for(let i=0;i<angles.length;i++){
    const [x,z]=points[i],[u,v]=points[i+1],angle=angles[i];
    const c=Math.cos(angle),s=Math.sin(angle),length=Math.hypot(u-x,v-z);
    if(i===0&&x===1933&&z===0&&v<0){
      damApproach(batch,-1,u,v,width);
      phase+=length;continue;
    }
    if(i===bridge){phase+=length;continue;}
    const cut=(a,b)=>a%1280===0&&Math.abs(c)>.25?s/c:b%1144===0&&Math.abs(s)>.25?-c/s:0;
    const miter=delta=>Math.min(2,Math.max(-2,Math.tan(delta/2)));
    const start=i?miter(angle-angles[i-1]):cut(x,z);
    const end=i===angles.length-1?cut(u,v):miter(angle-angles[i+1]);
    const half=width*.51;
    if(level>0&&!dirt){
      function band(a,b,dy,id,color,scale){
        const p=(X,Z,k,r)=>{
          const A=X+r*(k*c-s),B=Z+r*(k*s+c);
          return [A,B,A/scale,B/scale];
        };
        batch.surface([p(x,z,start,b),p(u,v,end,b),p(u,v,end,a),p(x,z,start,a)],dy,id,color);
      }
      if(width>5){
        band(-half,half,.13,kit.road,0x777574,9);
        for(const sign of [-1,1]){
          const pair=(a,b)=>sign<0?[-b,-a]:[a,b];
          band(...pair(half,half+.29),.19,kit.stone,0xbfb5a4,3.8);
          band(...pair(half+.29,half+2.52),.15,kit.slab,0xaaa090,4.7);
        }
      }else band(-half,half,.103,kit.slab,0xa19887,3.45);
    }
    street(batch,[width,x,z,u,v,start,end,[],phase,dirt],Math.min(level,1));
    phase+=length;
  }
}

export function localGround(map,base){
  const ground=Object.create(base),live=sectors(map);
  ground.height=(x,z)=>{
    if(x>=0&&z>=0&&x<=1280&&z<=715)return base.height(x,z);
    const tile=live.get('r'+Math.floor(z/143)+'c'+Math.floor(x/160));
    return tile?elevation(tile,x*8,z*8)/8:base.height(x,z);
  };
  ground.pit=new Map();
  ground.surfaceHeight=(x,z)=>ground.pit.get(x>1280)?.(x,z)??ground.height(x,z);
  return ground;
}
function relief(t,land,phone,ground){
  const geo=new T.PlaneGeometry(1280,1144,32,32);
  geo.rotateX(-Math.PI/2);
  geo.translate(t.x+640,0,t.z+572);
  const pos=geo.attributes.position;
  for(let i=0;i<pos.count;i++)pos.setY(i,t.heights[i]);
  geo.computeVertexNormals();
  const field=new T.DataTexture(t.mask,t.w,t.h);
  field.magFilter=field.minFilter=T.LinearFilter;
  field.needsUpdate=true;
  const mat=new T.MeshLambertMaterial();
  const overview=new T.DataTexture(t.overview,320,286);
  overview.generateMipmaps=true;overview.minFilter=T.LinearMipmapLinearFilter;overview.magFilter=T.LinearFilter;
  overview.needsUpdate=true;
  const survey={field,overview,origin:new T.Vector2(t.x,t.z)};
  land.bind(mat,survey);
  const mesh=new T.Mesh(geo,mat);
  mesh.receiveShadow=true;
  const releasePit=t.x===10240&&t.z===2288?excavate(mesh,true,land,survey,(x,z)=>elevation(t,x,z),phone,ground):null;
  return {mesh,field,overview,releasePit,models:null,lod:''};
}
export function perimeter(map,scene,p,phone,land,city){
  const live=sectors(map),drawn=new Map(),woods=woodland(scene,p,phone);
  let count=0;
  function discard(id){
    const piece=drawn.get(id);
    if(!piece)return;
    const {mesh,field,models}=piece;
    piece.releasePit?.();mesh.removeFromParent();mesh.geometry.dispose();mesh.material.dispose();field.dispose();piece.overview.dispose();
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
        part=relief(t,land,phone,p.ground);drawn.set(id,part);scene.add(part.mesh);changed=true;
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
      if(!t.buildings.length&&!t.roads.length&&!t.details.length)continue;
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
      if(visible.length||level>=0&&(t.roads.length||t.details.length)){
        const batch=new Batch(p.ground);
        for(const road of t.roads)approach(batch,road,level);
        for(const row of t.details)prop(batch,row,level);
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
