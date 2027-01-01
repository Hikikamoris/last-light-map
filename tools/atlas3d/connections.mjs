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
  const houses=[...blocks.values()].flatMap(b=>b.buildings).map(([x,z,w,d,,kind,cut=0,a=0])=>
    ({x,z,w,d,kind,cut,c:Math.cos(a*Math.PI/180),s:Math.sin(a*Math.PI/180)}));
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
  // Match the door bays used by building.mjs and rural.mjs. A connector
  // goes directly to a walk, or around a corner if the road is behind us.
  const unserved=[];
  for(const h of houses){
    if(!['P','B','H','A','V','L'].includes(h.kind))continue;
    const rural=['L','V'].includes(h.kind),w=Math.max(h.w,h.d),d=Math.min(h.w,h.d);
    const turn=(h.d>h.w?Math.PI/2:0)+(h.cut<0?Math.PI:0);
    const rot=Math.atan2(h.s,h.c)+turn,c=Math.cos(rot),s=Math.sin(rot);
    const point=(u,v)=>[h.x+c*u-s*v,h.z+s*u+c*v];
    const span=w*(1-Math.abs(h.cut));
    if(span<3)continue;
    const cols=Math.max(rural?1:2,Math.round(span/(rural?h.kind==='V'?6.55:8.2:5.25)));
    const candidates=[],starts=[],width=rural?1.82:2.27;
    for(const dir of rural?[1]:[-1,1])for(let i=0;i<cols;i++){
      if(rural?i!==Math.floor(cols/2):(i+3)%7!==0&&!(cols<5&&i===1))continue;
      const u=(span-w)/2+dir*span*((i+.5)/cols-.5),v=dir*(d/2+1);
      const start=point(u,v);starts.push(start);
      for(const mid of [start,point(-w/2-3,dir*(d/2+4)),point(w/2+3,dir*(d/2+4))]){
        const bend=mid===start?0:Math.hypot(start[0]-mid[0],start[1]-mid[1]);
        const limit=h.kind==='L'?36:rural?110:88;
        if(bend>=limit)continue;
        for(const goal of options(...mid,null,limit-bend).slice(0,8)){
          const {a,b,e}=goal;
          candidates.push({start,mid,end:[a,b],bend,score:bend+goal.d+(bend?7:0),close:goal.d<e.w/2+.24});
        }
      }
    }
    const served=candidates.sort((a,b)=>a.score-b.score).some(({start,mid,end,bend,close})=>{
      const n=links.length,m=edges.length;
      if(bend&&!link(width,...start,...mid))return false;
      if(close||link(width,...mid,...end))return true;
      links.length=n;edges.length=m;return false;
    });
    if(!served&&h.kind!=='L')unserved.push({h,starts});
  }
  // A second pass can join a neighbouring path that was missing when a
  // house was visited. Route around wings with a local visibility graph.
  function detour(h,starts){
    const corners=houses.filter(q=>Math.hypot(h.x-q.x,h.z-q.z)<95).flatMap(q=>
      [-1,1].flatMap(dir=>[[q.x+dir*(q.w/2+4),q.z],[q.x,q.z+dir*(q.d/2+4)]]));
    for(const o of houses){
      if(Math.hypot(h.x-o.x,h.z-o.z)>154)continue;
      for(const i of [-1,1])for(const j of [-1,1]){
        const u=(o.w/2+3)*i,v=(o.d/2+3)*j;
        corners.push([o.x+o.c*u-o.s*v,o.z+o.s*u+o.c*v]);
      }
    }
    const queue=starts.map(p=>({p,cost:0,path:[p]})),seen=new Set();
    function can(p,q){
      if(!link(1.7,...p,...q))return false;
      links.pop();edges.pop();return true;
    }
    let best=h.kind==='V'?245:168,route;
    while(queue.length){
      queue.sort((a,b)=>b.cost-a.cost);
      const {p,cost,path}=queue.pop();
      if(seen.has(p)||cost>=best)continue;
      seen.add(p);
      for(const t of options(...p,null,best-cost)){
        for(const q of [[t.a,t.b],[t.e.x,t.e.z],[t.e.x+t.e.dx,t.e.z+t.e.dz]]){
          const score=cost+Math.hypot(p[0]-q[0],p[1]-q[1]);
          if(score<best&&can(p,q)){
            best=score;route=[...path,q];
          }
        }
      }
      for(const q of corners){
        if(seen.has(q))continue;
        const next=cost+3+Math.hypot(q[0]-p[0],q[1]-p[1]);
        if(next<best&&can(p,q))queue.push({p:q,cost:next,path:[...path,q]});
      }
    }
    if(!route)return false;
    for(let i=1;i<route.length;i++)link(1.7,...route[i-1],...route[i]);
    return true;
  }
  const missing=unserved.filter(({h,starts})=>!detour(h,starts));
  console.log('Residential entrances without an approach',missing.map(({h})=>[h.kind,h.x,h.z]));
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
