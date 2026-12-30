import {UNIT,cellX,cellZ} from './projection.mjs';

// A flat road quad across two terrain faces would dip under one of them.
// Clip it on the three families of edges of the terrain grid, carrying the
// source UVs through each cut. No extra lift or arbitrary depth bias.
const dx=UNIT*cellX,dz=UNIT*cellZ;
const axes=[p=>p[0]/dx,p=>p[1]/dz,p=>p[0]/dx+p[1]/dz];
const eps=1e-8;

function bisect(part,axis,at,out) {
  const pos=[],neg=[];
  let a=part[part.length-1],s=axis(a)-at;
  for(const b of part) {
    const t=axis(b)-at;
    if((s<-eps && t>eps)||(s>eps && t<-eps)) {
      const k=s/(s-t);
      const cut=[a[0]+k*(b[0]-a[0]),a[1]+k*(b[1]-a[1]),
        a[2]+k*(b[2]-a[2]),a[3]+k*(b[3]-a[3])];
      pos.push(cut);neg.push(cut);
    }
    if(t>=-eps)pos.push(b);
    if(t<=eps)neg.push(b);
    a=b;s=t;
  }
  if(pos.length>=3)out.push(pos);
  if(neg.length>=3)out.push(neg);
}
export function facets(points) {
  let polygons=[points];
  for(const axis of axes) {
    const values=points.map(axis);
    const lo=Math.floor(Math.min(...values)+eps)+1, hi=Math.max(...values)-eps;
    for(let k=lo;k<hi;k++) {
      const next=[];
      for(const polygon of polygons)bisect(polygon,axis,k,next);
      polygons=next;
    }
  }
  return polygons;
}
