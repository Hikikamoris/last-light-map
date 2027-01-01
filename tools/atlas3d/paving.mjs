// Build the continuous pavement in public world space, not per street.
// Crop only after offsetting so block borders cannot create false end caps.
import {createRequire} from 'node:module';
import {ShapeUtils,Vector2} from '../../vendor/three-0.180.0/three.module.min.js';
const C=createRequire(import.meta.url)('clipper-lib');
const S=100,pt=(x,y)=>({X:Math.round(x*S),Y:Math.round(y*S)});
function stroke(points,w){
  const co=new C.ClipperOffset(2,10),out=[];
  co.AddPath(points,C.JoinType.jtRound,C.EndType.etOpenRound);
  co.Execute(out,w*S);
  return out;
}
function offset(paths,w){
  const co=new C.ClipperOffset(2,10),out=[];
  co.AddPaths(paths,C.JoinType.jtRound,C.EndType.etClosedPolygon);
  co.Execute(out,w*S);
  return out;
}
function op(a,b,type,tree=false){
  const c=new C.Clipper(),out=tree?new C.PolyTree():[];
  c.AddPaths(a,C.PolyType.ptSubject,true);
  c.AddPaths(b,C.PolyType.ptClip,true);
  c.Execute(type,out,C.PolyFillType.pftNonZero,C.PolyFillType.pftNonZero);
  return out;
}
export function paving(lines,tracks,spans,add){
  const cells=new Map();
  function insert(path,mask){
    const x=path.map(p=>p.X/S),y=path.map(p=>p.Y/S);
    for(let i=Math.max(0,Math.floor((Math.min(...x)-10)/160));i<=Math.min(63,Math.floor((Math.max(...x)+10)/160));i++)
    for(let j=Math.max(0,Math.floor((Math.min(...y)-10)/143));j<=Math.min(39,Math.floor((Math.max(...y)+10)/143));j++){
      const id=j*64+i;
      if(!cells.has(id))cells.set(id,[[],[]]);
      cells.get(id)[mask].push(path);
    }
  }
  for(const group of [lines,tracks])for(const line of group){
    const rail=group===tracks,w=line[0];
    if(!rail&&w<=5&&!line.dirt)continue;
    const points=[];
    for(let i=1;i<line.length;i+=2)points.push(pt(line[i],line[i+1]));
    for(const p of stroke(points,rail?3.63:w*.51))insert(p,rail||line.dirt?1:0);
  }
  const decks=spans.map(({x,z,dx,dz,length,width})=>{
    const point=(u,v)=>pt(x+(u*dx-v*dz)/length,z+(u*dz+v*dx)/length);
    const r=width*.51+2.55;
    return [point(1,-r),point(length-1,-r),point(length-1,r),point(1,r)];
  });
  for(const [id,[paths,cuts]] of cells){
    if(!paths.length)continue;
    const x=id%64*160,z=Math.floor(id/64)*143;
    const clip=[[pt(x,z),pt(x+160,z),pt(x+160,z+143),pt(x,z+143)]];
    const union=op(paths,[],C.ClipType.ctUnion);
    // Fillet the inside angles before making the parallel kerb.
    const road=offset(offset(union,3.35),-3.35);
    const layers=[offset(road,2.52),offset(road,.29),road];
    const pieces=[];
    for(let i=0;i<3;i++){
      const shape=i<2?op(op(layers[i],layers[i+1],C.ClipType.ctDifference),cuts,C.ClipType.ctDifference):road;
      const tree=op(op(shape,decks,C.ClipType.ctDifference),clip,C.ClipType.ctIntersection,true);
      const vertices=[],faces=[];
      for(let node=tree.GetFirst();node;node=node.GetNext()){
        if(node.IsHole())continue;
        const ring=n=>n.Contour().map(p=>new Vector2(p.X/S,p.Y/S));
        const outer=ring(node),holes=node.Childs().map(ring);
        const triangles=ShapeUtils.triangulateShape(outer,holes);
        const k=vertices.length/2;
        for(const v of outer.concat(...holes))vertices.push(v.x,v.y);
        for(const [a,b,c]of triangles)faces.push(k+a,k+c,k+b);
      }
      pieces.push([vertices,faces]);
    }
    if(pieces.some(p=>p[1].length))add('details',x+80,z+71.5,['paving',x+80,z+71.5,pieces]);
  }
}
