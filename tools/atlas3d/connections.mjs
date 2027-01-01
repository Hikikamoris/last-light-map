// Public model coordinates only. Compile across sheet boundaries before
// streaming, so a neighbour arriving later cannot change a junction.
function segments(lines) {
  const edges=[];
  for(const line of lines){
    for(let i=1;i<line.length-2;i+=2){
      const x=line[i],z=line[i+1],dx=line[i+2]-x,dz=line[i+3]-z;
      edges.push({x,z,dx,dz,len:Math.hypot(dx,dz),w:line[0],line});
    }
  }
  return edges;
}
function nearest(x,z,e){
  const u=Math.max(0,Math.min(1,((x-e.x)*e.dx+(z-e.z)*e.dz)/e.len**2));
  const a=e.x+u*e.dx,b=e.z+u*e.dz;
  return {a,b,d:Math.hypot(a-x,b-z),e};
}
export function intersect(r,t){
  const k=r.dx*t.dz-r.dz*t.dx;
  if(Math.abs(k)<1e-6)return;
  const u=((t.x-r.x)*t.dz-(t.z-r.z)*t.dx)/k;
  const v=((t.x-r.x)*r.dz-(t.z-r.z)*r.dx)/k;
  if(Math.min(u,v)<-1e-6||Math.max(u,v)>1.000001)return;
  return {x:r.x+r.dx*u,z:r.z+r.dz*u,sin:Math.abs(k)/(r.len*t.len)};
}
export function connect(network,tracks,blocks,wet,add){
  const rails=segments(tracks),edges=segments(network);
  const houses=[...blocks.values()].flatMap(b=>b.buildings).map(([x,z,w,d,,kind,,a=0])=>
    ({x,z,w,d,kind,c:Math.cos(a*Math.PI/180),s:Math.sin(a*Math.PI/180)}));
  const edge=(x,z)=>Math.min(x,z,10240-x,5720-z)<2;
  const links=[];
  function link(w,x,z,a,b,dirt=0){
    const len=Math.hypot(x-a,z-b);
    if(len<.2||edge(x,z)||Math.min(a,b,10240-a,5720-b)<0)return false;
    const r={x,z,dx:a-x,dz:b-z,len};
    for(const t of rails)if(intersect(r,t))return false;
    // Clip against expanded oriented footprints, even oblique narrow wings.
    for(const h of houses){
      if(Math.hypot(x-h.x,z-h.z)>len+h.w+h.d+w)continue;
      let lo=0,hi=1;
      for(const [c,s,size] of [[h.c,h.s,h.w],[-h.s,h.c,h.d]]){
        const p=(x-h.x)*c+(z-h.z)*s,q=r.dx*c+r.dz*s,k=size*.5+w*.35;
        if(Math.abs(q)<.0001){if(Math.abs(p)>k)hi=-1;continue;}
        const i=(-k-p)/q,j=(k-p)/q;
        lo=Math.max(lo,Math.min(i,j));hi=Math.min(hi,Math.max(i,j));
      }
      if(lo<=hi)return false;
    }
    for(let i=0;i<len;i+=2)if(wet(x+r.dx*i/len,z+r.dz*i/len))return false;
    const line=Object.assign([w,x,z,a,b],{dirt});
    links.push(line);edges.push(...segments([line]));return true;
  }
  const options=(x,z,skip,limit)=>edges.filter(e=>e.line!==skip&&Math.abs(e.x-x)<=limit+e.len&&Math.abs(e.z-z)<=limit+e.len)
    .map(e=>nearest(x,z,e)).filter(t=>t.d<=limit).sort((a,b)=>a.d-b.d);
  // Surveyed breaks between separate runs. Use world coordinates because
  // several joins cross a sheet edge. Fit both ends to the modelled axes.
  for(const [w,x,z,a,b,dirt,...via] of [
    [6,9655,2780,9618,2804],[5,8295,3075,8253,3104,1],
    [4,9702,711,9720,747],[4,8871,1063,8878,1088,1],
    [6,9866,2464,9880,2507,2],[5,10212,2609,10208,2623,2],
    [2.4,2984,3129,3047,3130],[4,8384,3431,8375,3431,1],
    [4,1813,4884,1805,4915,1],[4,1684,1030,1713,1018,1],
    [4,8861,5054,8879,5002,1,8874,5044],[6,1324,715,1337,649],
    [4,3119,1755,3088,1741],[4,9500,5234,9511,5172,1,9517,5212],
    [4,8545,1933,8615,1921,1],[4,5370,5099,5312,5082],
    [4,9424,1600,9386,1619],[4,2958,1800,3054,1819,0,2987,1813],
    [3,3561,3695,3495,3788,0,3521,3718]
  ]){
    const from=options(x,z,null,1)[0],to=options(a,b,null,1)[0];
    if(!from||!to)throw Error('Missing approach at '+[x,z]);
    const path=[from.a,from.b,...via,to.a,to.b];
    for(let i=0;i<path.length-2;i+=2)
      if(!link(w,...path.slice(i,i+4),dirt))throw Error('Obstructed link at '+[x,z]);
  }
  for(const line of network){
    const w=line[0],foot=w<=5;
    for(const [i,j] of [[1,3],[line.length-2,line.length-4]]){
      const x=line[i],z=line[i+1],dx=x-line[j],dz=z-line[j+1];
      if(edge(x,z))continue;
      const limit=foot?23:Math.min(44,w*3.5);
      const near=options(x,z,line,limit).filter(t=>foot||t.e.w>=5);
      if(near.some(t=>t.d<.4))continue;
      for(const {a,b,d,e}of near){
        const forward=((a-x)*dx+(b-z)*dz)/(d*Math.hypot(dx,dz));
        if(forward<-.16||d>8&&forward<.54)continue;
        if(link(Math.min(w,e.w),x,z,a,b,line.dirt))break;
      }
    }
  }
  // Short walks from the accessible frontage to the nearest street.
  // Never send a pedestrian connector over water, through a house or over rail.
  for(const h of houses){
    if(!['P','B','H','A','L'].includes(h.kind))continue;
    const radius=34+Math.hypot(h.w,h.d)/2;
    const near=options(h.x,h.z,null,radius).filter(t=>t.e.w>=5&&!t.e.line.dirt);
    for(const {a,b}of near){
      const x=a-h.x,z=b-h.z,u=x*h.c+z*h.s,v=-x*h.s+z*h.c;
      const clamp=(n,m)=>Math.max(-m,Math.min(m,n));
      const i=clamp(u,h.w/2+1),j=clamp(v,h.d/2+1);
      const sx=h.x+i*h.c-j*h.s,sz=h.z+i*h.s+j*h.c;
      const length=Math.hypot(a-sx,b-sz);
      if(length<4)break;
      if(length>34||options(sx,sz,null,4).some(t=>t.e.w<5))continue;
      if(link(2.1,sx,sz,a,b))break;
    }
  }
  network.push(...links);
  // Remove only modelled vegetation in the newly surveyed rights of way.
  for(const block of blocks.values()){
    const paths=edges.concat(rails).filter(e=>Math.hypot(e.x-block.id.split('-')[1]*640-320,e.z-block.id.split('-')[0]*572-286)<e.len+451);
    block.trees=block.trees.filter(([x,z])=>!paths.some(e=>Math.abs(x-e.x)<e.len+13&&Math.abs(z-e.z)<e.len+13&&nearest(x,z,e).d<e.w*.5+(e.w>5?3:1.55)));
  }
  const crossings=[];
  for(const e of edges)for(const rail of rails){
    const hit=intersect(e,rail);
    if(!hit)continue;
    const {x,z,sin}=hit;
    if(sin<.36)throw Error('Shallow crossing at '+[x,z]);
    if(crossings.some(t=>Math.hypot(x-t.x,z-t.z)<.1))continue;
    crossings.push({x,z,angle:Math.atan2(e.dz,e.dx),rail:Math.atan2(rail.dz,rail.dx),w:e.w});
  }
  for(const c of crossings){
    const {x,z,angle,rail,w}=c;
    // Multiple tracks share an approach sign and a stop line on each side.
    const approaches=[-1,1].filter(dir=>!crossings.some(t=>{
      const dx=t.x-x,dz=t.z-z;
      return Math.hypot(dx,dz)<24&&dir*(dx*Math.cos(angle)+dz*Math.sin(angle))>.2&&Math.abs(dx*Math.sin(angle)-dz*Math.cos(angle))<3;
    }));
    add('details',x,z,['crossing',x,z,w,angle,rail,approaches]);
  }
  let stops=0;
  for(const t of rails)for(const dir of [-1,1]){
    const x=t.x+(dir>0?t.dx:0),z=t.z+(dir>0?t.dz:0);
    if(edge(x,z)||rails.some(e=>t!==e&&nearest(x,z,e).d<2))continue;
    add('details',x,z,['buffer',x,z,Math.atan2(dir*t.dz,dir*t.dx)]);stops++;
  }
  console.log({links:links.length,crossings:crossings.length,stops});
  return crossings;
}
