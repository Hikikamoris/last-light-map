import {WIDTH,HEIGHT,cellX,cellZ,cols,rows,clamp} from './projection.mjs';

// Each source edge crosses a sequence of planar terrain triangles. Its
// projection changes slope on grid lines or on a cell's NW-facing diagonal.
// The samples are strictly render-only, never inserted into game geometry.
export function section(ground,x,z,u,v) {
  const dx=u-x,dz=v-z,stops=[0,1];
  function cross(a,b,max) {
    if(Math.abs(b-a)<1e-10)return;
    const start=Math.max(-64,Math.floor(Math.min(a,b))+1);
    const end=Math.min(max+64,Math.ceil(Math.max(a,b))-1);
    for(let i=start;i<=end;i++){
      const t=(i-a)/(b-a),cx=x+dx*t,cz=z+dz*t;
      if(cx>=-160&&cx<=WIDTH+160&&cz>=-143&&cz<=HEIGHT+143)stops.push(t);
    }
  }
  cross(x/cellX,u/cellX,cols);
  cross(z/cellZ,v/cellZ,rows);
  cross(x/cellX+z/cellZ,u/cellX+v/cellZ,cols+rows);
  if(ground.pit?.size&&Math.max(x,u)>=1230&&Math.min(x,u)<=1330&&Math.max(z,v)>=286&&Math.min(z,v)<=336){
    // Refine only the portion crossing the excavation.
    const n=Math.ceil(Math.max(Math.abs(dx),Math.abs(dz))*4);
    for(let i=1;i<n;i++){
      const t=i/n;
      if(Math.abs(x+dx*t-1280)<51&&Math.abs(z+dz*t-311)<26)stops.push(t);
    }
  }
  const out=[];
  for(const t of stops.sort((a,b)=>a-b)) {
    const prev=out.at(-1);
    if(prev&&t-prev[3]<1e-10&&t<1)continue;
    const px=x+dx*t,pz=z+dz*t;
    const point=[px,pz,ground.surfaceHeight?.(px,pz)??ground.height(px,pz),t];
    if(out.length>=2) {
      const first=out.at(-2);
      const h=first[2]+(point[2]-first[2])*(prev[3]-first[3])/(t-first[3]);
      if(Math.abs(prev[2]-h)<1e-9)out.pop();
    }
    out.push(point);
  }
  return out;
}

// Also return the parent edge and an interpolant in its original coordinates.
// The existing add-vertex tool can then insert just one real vertex.
export function nearestEdge(p,x,z,points,closed) {
  const [px,py]=p.project(x,z);
  const hit={index:-1,t:0,distance:Infinity};
  const n=points.length;
  for(let i=0;i<(closed?n:Math.max(1,n-1))&&i<n;i++){
    const [a,b]=points[i], [u,v]=points[(i+1)%n];
    const parts=section(p.ground,+a,+b,+u,+v);
    let [ax,ay]=p.project(+a,+b);
    for(let j=1;j<parts.length;j++) {
      const [tx,ty,h,f]=parts[j],prev=parts[j-1][3];
      const [bx,by]=p.project(tx,ty,h);
      const dx=bx-ax,dy=by-ay,d=dx*dx+dy*dy;
      const t=d?clamp(((px-ax)*dx+(py-ay)*dy)/d,0,1):0;
      const distance=Math.hypot(ax+t*dx-px,ay+t*dy-py);
      if(distance<hit.distance)Object.assign(hit,{index:i,t:prev+t*(f-prev),distance});
      ax=bx;ay=by;
    }
  }
  return hit;
}

// Project Leaflet's own polylines. Leave the fog's rectangles on their flat
// mask plane. Keep references local to this one live view and release on leave.
export function paths(p) {
  const saved=new Map(),cache=new WeakMap();
  function profile(points,closed) {
    const old=cache.get(points);
    if(old&&old.version===p.ground.revision&&old.source.length===points.length&&points.every((ll,i)=>
      ll.lng===old.source[i][0]&&HEIGHT-ll.lat===old.source[i][1]))return old.vertices;
    const source=points.map(ll=>[ll.lng,HEIGHT-ll.lat]);
    const vertices=[],n=source.length;
    for(let i=0;i<n;i++) {
      const [x,z]=source[i], [u,v]=source[(i+1)%n];
      if(!closed&&i===n-1){vertices.push([x,z,p.ground.surfaceHeight?.(x,z)??p.ground.height(x,z)]);break;}
      const stops=section(p.ground,x,z,u,v);
      for(let j=0;j<stops.length-1;j++)vertices.push(stops[j]);
    }
    cache.set(points,{source,vertices,version:p.ground.revision});
    return vertices;
  }
  function attach(layer) {
    if(!(layer instanceof L.Polyline)||!['mapFeatures','editorFeatures'].includes(layer.options.pane)
      ||saved.has(layer))return;
    saved.set(layer,Object.getOwnPropertyDescriptor(layer,'_projectLatlngs'));
    const original=layer._projectLatlngs;
    layer._projectLatlngs=function(points,result,bounds){
      if(!p.st||!points.length||Array.isArray(points[0]))return original.call(this,points,result,bounds);
      const ring=[];
      for(const [x,z,h] of profile(points,this instanceof L.Polygon)) {
        const point=L.point(...p.project(x,z,h));
        bounds.extend(point);ring.push(point);
      }
      result.push(ring);
    };
    layer.redraw();
  }
  function detach(layer){
    if(!saved.has(layer))return;
    const prior=saved.get(layer);
    if(prior)Object.defineProperty(layer,'_projectLatlngs',prior);
    else delete layer._projectLatlngs;
    saved.delete(layer);
  }
  return {attach,detach,destroy(){for(const layer of saved.keys())detach(layer);}};
}
