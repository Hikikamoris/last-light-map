import * as T from '../vendor/three-0.180.0/three.module.min.js';
import {kit} from './finish.mjs';
import {facets} from './drape.mjs';
import {UNIT} from './projection.mjs';

const palette=new Map();
export function tint(hex,factor=1) {
  if(typeof hex!=='number') return hex;
  let c=palette.get(hex);
  if(!c) { c=new T.Color(hex);palette.set(hex,c); }
  return factor===1?c:{r:c.r*factor,g:c.g*factor,b:c.b*factor};
}

// One indexed batch per model cell. All dimensions below are in 1/8 DEI units.
export class Batch {
  constructor(ground) {
    this.ground=ground;
    this.pos=[];this.indices=[];this.uv=[];this.tiles=[];this.col=[];
    this.place(0,0);
  }
  height(x,z) { return this.ground.height(x/UNIT,z/UNIT)*UNIT; }
  place(x,z,rotation=0,y=this.height(x,z)) {
    this.x=x;this.z=z;this.y=y;this.cos=Math.cos(rotation);this.sin=Math.sin(rotation);
  }
  local(x,y,z) {return [this.x+this.cos*x-this.sin*z,this.y+y,this.z+this.sin*x+this.cos*z];}
  quad(a,b,c,d,cell,color,u=1,v=1,lower=1) {
    const k=this.tiles.length,t=tint(color);
    this.indices.push(k,k+1,k+2,k,k+2,k+3);
    for(const pt of [a,b,c,d]) {
      const [x,y,z]=pt;
      this.pos.push(this.x+this.cos*x-this.sin*z,this.y+y,this.z+this.sin*x+this.cos*z);
      this.tiles.push(cell);
    }
    const r=t.r,g=t.g,bl=t.b;
    this.col.push(r*lower,g*lower,bl*lower, r*lower,g*lower,bl*lower, r,g,bl, r,g,bl);
    this.uv.push(0,0,u,0,u,v,0,v);
  }
  drape(a,b,c,d,dy,cell,color,u=1,v=1) {
    const point=([x,z],su,sv)=>[this.x+this.cos*x-this.sin*z,this.z+this.sin*x+this.cos*z,su,sv];
    this.surface([point(a,0,0),point(b,u,0),point(c,u,v),point(d,0,v)],dy,cell,color);
  }
  surface(points,dy,cell,color) {
    const pieces=facets(points);
    const t=tint(color);
    for(const piece of pieces) {
      const k=this.tiles.length;
      for(let i=1;i<piece.length-1;i++)this.indices.push(k,k+i,k+i+1);
      for(const [x,z,tu,tv] of piece) {
        this.pos.push(x,this.height(x,z)+dy,z);
        this.uv.push(tu,tv);
        this.tiles.push(cell);
        this.col.push(t.r,t.g,t.b);
      }
    }
  }
  wall(x,z,x1,z1,y,h,cell,color,u=1,v=1,shade=.87) {
    this.quad([x,y,z],[x1,y,z1],[x1,y+h,z1],[x,y+h,z],cell,color,u,v,shade);
  }
  floor(x,y,z,w,d,cell,color,u=1,v=1) {
    const l=x-w*.5,r=l+w,n=z-d*.5,s=n+d;
    this.quad([l,y,s],[r,y,s],[r,y,n],[l,y,n],cell,color,u,v);
  }
  box(x,y,z,w,h,d,color,cell=kit.paint,cap=cell,cover=color,underside=false) {
    const l=x-w*.5,r=l+w,n=z-d*.5,s=n+d;
    this.wall(l,s,r,s,y,h,cell,color);this.wall(r,n,l,n,y,h,cell,color);
    this.wall(l,n,l,s,y,h,cell,color);this.wall(r,s,r,n,y,h,cell,color);
    this.floor(x,y+h,z,w,d,cap,cover);
    if(underside)this.floor(x,y,z,-w,d,cell,color);
  }
  // Square-section strut between two arbitrary 3D points.
  beam(a,b,w,color,cell=kit.paint) {
    let v=new T.Vector3().fromArray(b).sub(new T.Vector3().fromArray(a));
    const axis=Math.abs(v.y)>.9*v.length()?new T.Vector3(1,0,0):new T.Vector3(0,1,0);
    const i=v.clone().cross(axis).normalize().multiplyScalar(w/2);
    const j=i.clone().cross(v).normalize().multiplyScalar(w/2);
    const around=point=>[[1,1],[1,-1],[-1,-1],[-1,1]].map(([u,s])=>[
      point[0]+i.x*u+j.x*s,point[1]+i.y*u+j.y*s,point[2]+i.z*u+j.z*s]);
    const start=around(a),end=around(b);
    for(let k=0;k<4;k++){
      const n=(k+1)%4;
      this.quad(start[k],start[n],end[n],end[k],cell,color);
    }
  }
  cylinder(x,y,z,r,h,color,segments=12,r2=r,cell=kit.steel,top=color) {
    for(let i=0;i<segments;i++) {
      const a=i/segments*2*Math.PI,b=(i+1)/segments*2*Math.PI;
      const pt=(t,r,v)=>[x+Math.cos(t)*r,v,z+Math.sin(t)*r];
      const u=pt(a,r2,y+h),v=pt(b,r2,y+h);
      this.quad(pt(b,r,y),pt(a,r,y),u,v,cell,color,.35,1,.74);
      this.quad(v,u,[x,y+h,z],[x,y+h,z],kit.paint,top);
    }
  }
  build(material) {
    if(!this.pos.length)return null;
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(this.pos,3));
    geometry.setAttribute('color',new T.Float32BufferAttribute(this.col,3));
    geometry.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2));
    geometry.setAttribute('tile',new T.Uint8BufferAttribute(this.tiles,1));
    geometry.setIndex(this.indices);geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    const mesh=new T.Mesh(geometry,material);
    mesh.castShadow=mesh.receiveShadow=true;
    return mesh;
  }
}
