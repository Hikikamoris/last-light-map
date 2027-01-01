import * as T from '../vendor/three-0.180.0/three.module.min.js';
import {random} from './finish.mjs';
import {sunVector} from './ranges.mjs';
import {UNIT} from './projection.mjs';

function clusters() {
  const size=256,n=size/2, canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const g=canvas.getContext('2d'),rng=random(14);
  for(let i=0;i<70;i++){
    const a=2*Math.PI*rng(),r=Math.sqrt(rng())*90;
    const x=n+r*Math.cos(a),y=n+r*Math.sin(a),s=8+rng()*22;
    const base=156+Math.floor(rng()*65);
    g.strokeStyle='#514530';g.lineWidth=1.5;g.beginPath();g.moveTo(n,n);g.lineTo(x,y);g.stroke();
    for(let j=0;j<90;j++){
      const b=rng()*Math.PI*2,t=Math.sqrt(rng())*s;
      const u=x+t*Math.sin(b),v=y+t*Math.cos(b);
      const shade=Math.round(base*(.7+.51*rng())*(.88+(1-v/size)*.28));
      g.fillStyle='rgb('+shade+','+shade+','+(shade*.91)+')';
      g.beginPath();g.ellipse(u,v,1+rng()*4,2+rng()*7,b,0,Math.PI*2);g.fill();
    }
  }
  // The trunk samples one neutral texel. Keep the opaque patch outside
  // the leaf UVs, even at their second mip, to avoid bright square flecks.
  g.fillStyle='white';g.fillRect(0,0,7,7);
  const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;
  return texture;
}
function makeTree(type,style) {
  const pos=[],norm=[],uv=[],colors=[],index=[],rng=random(345+type*631);
  const vec=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
  function face(a,b,c,d,normal,color,leaf) {
    const k=pos.length/3;
    index.push(k,k+1,k+2,k,k+2,k+3);
    const tint=new T.Color(color);
    for(const v of [a,b,c,d]) {
      pos.push(...v.toArray());
      colors.push(tint.r,tint.g,tint.b);
      norm.push(...normal.toArray());
    }
    if(leaf)uv.push(.052,.052,.948,.052,.948,.948,.052,.948);
    else for(let j=0;j<4;j++)uv.push(.012,.988);
  }
  function trunk(a,b,base,end,count) {
    const up=b.clone().sub(a).normalize(),u=vec(1,0,0).cross(up).normalize(),v=up.clone().cross(u);
    const around=i=>u.clone().multiplyScalar(Math.cos(i/count*Math.PI*2)).addScaledVector(v,Math.sin(i/count*Math.PI*2));
    for(let i=0;i<count;i++){
      const n0=around(i),n1=around(i+1);
      face(a.clone().addScaledVector(n0,base),a.clone().addScaledVector(n1,base),
        b.clone().addScaledVector(n1,end),b.clone().addScaledVector(n0,end),around(i+.5),i%2?0x695541:0x594638,false);
    }
  }
  const conifer=type===2,shrub=type===3;
  const spread=conifer?.28:shrub?.65:type===0?.37:.43;
  const tones=[0x777d58,0x606d4e,0x485e4e,0x7d794f];
  const height=conifer?.91:shrub?.75:.85;
  trunk(vec(0,-.045,0),vec(0,height,0),shrub?.042:.021,.009,style?6:4);
  const count=style?(conifer?36:34):13;
  for(let i=0;i<count;i++){
    const f=i/count,a=i*2.39996+rng()*.55;
    const y=conifer?.24+f*.72:shrub?.19+f*.7:.42+.45*f;
    const radius=spread*(conifer?.74*(1-f)+.07:Math.sin(.4+f*2.48)*.79)*(.78+.46*rng());
    const center=vec(radius*Math.cos(a),y+.08*(rng()-.5),radius*Math.sin(a));
    const col=new T.Color(tones[type]).multiplyScalar((.43+f*.9)*(.69+rng()*.65));
    if(i%4===0&&style)trunk(vec(0,Math.max(.15,y-.31),0),center,.009,.002,3);
    const normal=vec(Math.cos(a),rng()*.6+f*.6+.12,Math.sin(a)).normalize();
    const u=vec(-Math.sin(a),0,Math.cos(a));
    const v=normal.clone().cross(u);
    const size=spread*(conifer?.21+.49*(1-f):.54)*(.76+.58*rng())*(style?1:1.28);
    function spray(u,v,n,k,color){
      face(center.clone().addScaledVector(u,-k).addScaledVector(v,-k),
        center.clone().addScaledVector(u,k).addScaledVector(v,-k),
        center.clone().addScaledVector(u,k).addScaledVector(v,k),
        center.clone().addScaledVector(u,-k).addScaledVector(v,k),n,color,true);
    }
    spray(u,v,normal,size,col);
    if(style||i%3===0) {
      const n2=vec(.25*Math.cos(a),1,.25*Math.sin(a)).normalize();
      spray(u,n2.clone().cross(u),n2,size*(style?.94:.85),col.clone().multiplyScalar(1.05));
    }
  }
  const geo=new T.BufferGeometry();
  for(const [key,data,size] of [['position',pos,3],['normal',norm,3],['color',colors,3],['uv',uv,2]])
    geo.setAttribute(key,new T.Float32BufferAttribute(data,size));
  geo.setIndex(index);geo.computeBoundingSphere();
  return geo;
}
export function woodland(scene,p,phone) {
  let signature='',material,texture,number=0,anchorX,anchorZ;
  const shapes=new Map(),groups=new Map();
  function buffer(k,key,n) {
    // Update instance attributes in place instead of destroying four GPU
    // buffers every time a tree crosses the padded view.
    let mesh=groups.get(k);
    if(mesh && (mesh.geometry!==shapes.get(key)||mesh.instanceMatrix.count<n||mesh.instanceMatrix.count>Math.max(128,n*4))){
      mesh.removeFromParent();mesh.dispose();mesh=null;
    }
    if(!mesh){
      const size=Math.max(32,Math.ceil(n*1.25/32)*32);
      mesh=new T.InstancedMesh(shapes.get(key),material,size);
      mesh.name='DEI / canopy '+k;
      mesh.userData.slots=[];
      // Screen-space culling above is tighter than one sphere for a whole
      // forest. Visible groups must upload every edited range in this frame.
      mesh.frustumCulled=false;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(size*3),3).setUsage(T.DynamicDrawUsage);
      mesh.castShadow=mesh.receiveShadow=true;
      groups.set(k,mesh);scene.add(mesh);
    }
    mesh.visible=true;mesh.count=n;
    return mesh;
  }
  const tmp=new T.Object3D(),color=new T.Color();
  // Only visited cells own cached altitudes and species. Releasing the
  // public block also releases its cache. A frame tag replaces two large
  // membership sets per species on every turn.
  const groves=new WeakMap(),sets=[[],[],[],[]];
  let frame=0;
  function grove(cell){
    let entries=groves.get(cell);
    if(!entries){
      entries=cell.trees.map(([x,z,height])=>{
        const variety=random(x*19037+z*81)();
        const type=height<10?3:variety<.4?0:variety<.82?1:2;
        return {x,z,height,type,y:p.ground.height(x/UNIT,z/UNIT)*UNIT,seen:0,used:0};
      });
      groves.set(cell,entries);
    }
    return entries;
  }
  function clear(){
    signature='';number=0;
    for(const entries of sets)entries.length=0;
    for(const g of groups.values()) {g.removeFromParent();g.dispose();}
    groups.clear();
  }
  function show(cells,season){
    const far=p.zoom<3.65,style=p.zoom>=(phone?4.95:4.55)?1:0;
    if(far||!cells.length){if(!groups.size)return false;clear();return true;}
    const live=cells.filter(c=>c.trees.length);
    const trace=[p.zoom,p.yaw,p.tilt,p.w,p.h];
    const next=season+'|'+style+'|'+trace+'|'+live.map(v=>v.id).sort().join('/');
    // Camera motion is allowed inside the extra ring. The ring also includes
    // the crown and shadows cast into view by trees outside the screen.
    if(next===signature&&Math.hypot(anchorX-p.x,anchorZ-p.z)<1.12)return false;
    let changed=false;
    number=0;signature=next;anchorX=p.x;anchorZ=p.z;
    if(!material) {
      texture=clusters();
      material=new T.MeshLambertMaterial({map:texture,alphaTest:.49,vertexColors:true,
        side:T.DoubleSide,alphaToCoverage:true});
    }
    frame++;
    for(const entries of sets)entries.length=0;
    const cx=p.x*UNIT,cz=p.z*UNIT,cy=p.level*UNIT;
    const pr=p.scale/UNIT;
    const su=(p.s*sunVector[2]-p.c*sunVector[0])/sunVector[1];
    const sv=-(p.s*sunVector[0]+p.c*sunVector[2])*p.ct/sunVector[1];
    for(const c of live)for(const tree of grove(c)){
      const dx=tree.x-cx,dz=tree.z-cz;
      const u=p.w*.5+(p.c*dx-p.s*dz)*pr;
      const h=tree.height*1.18*pr,buffer=1.46*p.scale+h*.63;
      if(u < -buffer-Math.max(0,su*h) || u>p.w+buffer-Math.min(0,su*h))continue;
      const v=p.h*.5+((p.s*dx+p.c*dz)*p.ct-(tree.y-cy)*p.st)*pr;
      if(v < -buffer-Math.max(0,sv*h) || v>p.h+buffer+Math.max(p.st,-sv)*h)continue;
      tree.seen=frame;
      sets[tree.type].push(tree);
    }
    for(let k=0;k<4;k++){
      const entries=sets[k];
      const prev=groups.get(k);
      if(!entries.length){
        if(prev?.visible){prev.visible=false;changed=true;}
        continue;
      }
      const key=k+style*4;
      if(!shapes.has(key))shapes.set(key,makeTree(k,style));
      if(!prev?.visible)changed=true;
      const mesh=buffer(k,key,entries.length);
      const slots=mesh.userData.slots;
      const count=entries.length;
      number+=count;
      // Preserve slots of unchanged trees. A horizontal drag across two
      // adjacent cells should only stream the narrow strip that just entered.
      const recolor=mesh.userData.season!==season;
      mesh.userData.season=season;
      let modified=slots.length!==count||recolor;
      slots.length=count;
      for(const tree of slots)if(tree?.seen===frame)tree.used=frame;
      let low=count,high=-1,head=0;
      for(let i=0;i<count;i++) {
        if(slots[i]?.seen===frame){
          if(!recolor)continue;
        }else{
          while(entries[head].used===frame)head++;
          slots[i]=entries[head++];
        }
        const {x,y,z,height}=slots[i];
        const rng=random(x*3729+z*263);
        tmp.position.set(x,y,z);
        tmp.rotation.y=rng()*Math.PI*2;
        const width=height*(.46+rng()*.38);
        tmp.scale.set(width,height*(.68+rng()*.39),width*(.72+.43*rng()));
        tmp.updateMatrix();mesh.setMatrixAt(i,tmp.matrix);
        color.setRGB(.83+.38*rng(),.79+.31*rng(),.68+.46*rng());
        if(season==='autumn'&&k!==2)color.multiply(new T.Color().setRGB(1.52,.62,.44));
        if(season==='winter')color.multiply(new T.Color().setRGB(.72,.72,1.15));
        mesh.setColorAt(i,color);
        low=Math.min(low,i);high=i;
        modified=true;
      }
      if(!modified)continue;
      if(high>=low)for(const attr of [mesh.instanceMatrix,mesh.instanceColor]){
        attr.clearUpdateRanges();
        attr.addUpdateRange(low*attr.itemSize,(high-low+1)*attr.itemSize);
        attr.needsUpdate=true;
      }
      changed=true;
    }
    return changed;
  }
  function destroy(){
    clear();for(const shape of shapes.values())shape.dispose();
    texture?.dispose();material?.dispose();
  }
  return {show,clear,destroy,count:()=>number};
}
