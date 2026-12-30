import {UNIT} from './projection.mjs';

// One contiguous run of indices per public footprint/track/prop. Measure
// after extrusion, including eaves, blades, wires and the edges of rubble.
export function span(batch,firstVertex,start) {
  const pos=batch.pos;
  if(pos.length===firstVertex)return null;
  let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity;
  for(let i=firstVertex;i<pos.length;i+=3) {
    x0=Math.min(x0,pos[i]);y0=Math.min(y0,pos[i+1]);z0=Math.min(z0,pos[i+2]);
    x1=Math.max(x1,pos[i]);y1=Math.max(y1,pos[i+1]);z1=Math.max(z1,pos[i+2]);
  }
  return [start,batch.indices.length,(x0+x1)/2,(y0+y1)/2,(z0+z1)/2,
    (x1-x0)/2,(y1-y0)/2,(z1-z0)/2];
}

export const sunVector=[-1.12,1.54,-.98];

// Bound the sweep of both an object and its cast shadow down to water level.
// This is a conservative box in screen space, independent of the depth order.
// Clipping only the ends keeps one draw and never rewrites an index buffer.
export function clippedRun(p,spans) {
  const c=Math.abs(p.c),s=Math.abs(p.s);
  const x=p.x*UNIT,y=p.level*UNIT,z=p.z*UNIT;
  const halfW=(p.w*.5+3)*UNIT/p.scale+1.6,halfH=(p.h*.5+3)*UNIT/p.scale+1.6;
  const [dx,dy,dz]=sunVector;
  const su=(p.s*dz-p.c*dx)/dy,sv=p.st-(p.s*dx+p.c*dz)*p.ct/dy;
  let start=0,end=0;
  for(const [a,b,mx,my,mz,w,h,d] of spans){
    const high=Math.max(0,my+h);
    const u=(mx-x)*p.c-(mz-z)*p.s;
    const rx=halfW+w*c+d*s;
    if(u+Math.min(0,su*high)>rx||u+Math.max(0,su*high)<-rx)continue;
    const v=((mx-x)*p.s+(mz-z)*p.c)*p.ct-(my-y)*p.st;
    const ry=halfH+(w*s+d*c)*p.ct+h*p.st;
    if(v+Math.min(0,sv*high)>ry||v+Math.max(0,sv*high)<-ry)continue;
    if(!end)start=a;
    end=b;
  }
  return [start,end-start];
}
