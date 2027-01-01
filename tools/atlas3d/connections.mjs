import {entrances} from '../../atlas3d/entrances.mjs';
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
  const rows=[...blocks.values()].flatMap(b=>b.buildings);
  const houses=rows.map(([x,z,w,d,,kind,cut=0,a=0],i)=>
    ({row:rows[i],x,z,w,d,kind,cut,c:Math.cos(a*Math.PI/180),s:Math.sin(a*Math.PI/180)}));
  const edge=(x,z)=>Math.min(x,z,10240-x,5720-z)<2;
  const links=[];
  function link(w,x,z,a,b,dirt=0){
    const len=Math.hypot(x-a,z-b);
    if(len<.2||edge(x,z)||Math.min(a,b,10240-a,5720-b)<0)return false;
    const r={x,z,dx:a-x,dz:b-z,len};
    for(const t of rails)if(intersect(r,t))return false;
    // Clip against expanded oriented footprints, even oblique narrow wings.
    for(const h of houses){
      if(Math.abs(x-h.x)>len+h.w+h.d+w||Math.abs(z-h.z)>len+h.w+h.d+w)continue;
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
      // Search across sheet seams as well as within a single surveyed run.
      // Keep genuine service stops beside buildings, avoid parallel roads.
      const stop=houses.some(h=>Math.hypot(h.x-x,h.z-z)<Math.max(h.w,h.d)/2+28);
      const limit=stop?(foot?23:Math.min(44,w*3.5)):(foot?112:149);
      const near=options(x,z,line,limit).filter(t=>foot||t.e.w>=5);
      if(near.some(t=>t.d<.4))continue;
      for(const {a,b,d,e}of near){
        const forward=((a-x)*dx+(b-z)*dz)/(d*Math.hypot(dx,dz));
        if(forward<-.16||d>8&&forward<.54||d>40&&forward<.74)continue;
        if(d>35&&Math.abs((e.dx*dx+e.dz*dz)/(e.len*Math.hypot(dx,dz)))>.86&&forward<.91)continue;
        if(link(Math.min(w,e.w),x,z,a,b,line.dirt))break;
      }
    }
  }
  // Build outwards from actual stair landings. An entire front walk is
  // committed only after one exit to the existing network has succeeded.
  const unserved=[],width=2.16;
  function clear(p,q,w=width){
    if(!link(w,...p,...q))return false;
    links.pop();edges.pop();return true;
  }
  function exit(p,h){
    const limit=h.kind==='V'?140:105;
    for(const {a,b,d} of options(...p,null,limit)){
      if(d<.2||link(width,...p,a,b))return true;
    }
    return false;
  }
  function serve(h,group){
    const points=group.map(t=>t.at(t.reach));
    const ends=points.length>1?[points[0],points.at(-1)]:points;
    const sorted=ends.map(p=>[p,options(...p,null,125)[0]?.d??999]).sort((a,b)=>a[1]-b[1]);
    let ok=sorted.some(([p])=>exit(p,h));
    // Give long blocks a second outlet instead of a long dead end.
    if(ok&&points.length>1&&Math.abs(group[0].u-group.at(-1).u)>49){
      const p=sorted[1][0];
      for(const {a,b,d} of options(...p,null,49)){
        if(d<.2)break;
        const t=group[0],along=Math.abs((a-p[0])*Math.cos(t.rot)+(b-p[1])*Math.sin(t.rot));
        if(along>d*.66)continue;
        if(link(width,...p,a,b))break;
      }
    }
    if(!ok)ok=detour(h,ends);
    if(!ok)return false;
    for(let i=1;i<points.length;i++)link(width,...points[i-1],...points[i]);
    for(const t of group)link(width,...t.at(1),...t.at(t.reach));
    return true;
  }
  let served=0;
  for(const h of houses){
    const doors=entrances(h.row);
    for(const side of [1,-1]){
      let group=[];
      function flush(){
        if(!group.length)return;
        if(serve(h,group))served+=group.length;
        else for(const t of group)unserved.push({h,t});
        group=[];
      }
      for(const t of doors.filter(t=>t.side===side)){
        const dist=options(...t.at(1),null,10).find(o=>o.e.w>4);
        const max=dist?Math.max(3,dist.d-dist.e.w*.5):8.3;
        const reach=[8.3,5,3.3,2].find(r=>r<=max&&clear(t.at(1),t.at(r)));
        if(!reach){flush();unserved.push({h,t});continue;}
        t.reach=reach;
        if(group.length&&(group.at(-1).reach!==reach||!clear(group.at(-1).at(reach),t.at(reach))))flush();
        group.push(t);
      }
      flush();
    }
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
    let best=h.kind==='V'?245:h.kind==='L'||h.kind==='S'?425:168,route;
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
  // Re-site a nominal landing if another wing covers it. Never reduce
  // the entrance count or edit the surveyed footprint to make a path fit.
  let moved=0;
  const missing=[];
  for(const {h,t} of unserved){
    const row=h.row,bays=entrances(row).map(o=>o.code);
    const choices=entrances(row,true).filter(o=>!bays.includes(o.code)&&
      !bays.some(k=>k*o.code>0&&Math.abs(k-o.code)<(h.kind==='S'?1:2)));
    const score=o=>Math.abs(t.u-o.u)+(t.side!==o.side?1000:0);
    choices.sort((a,b)=>score(a)-score(b));
    let found=false;
    for(const o of [t,...choices]){
      const reach=[8.3,5,3.3,2].find(r=>clear(o.at(1),o.at(r)));
      if(!reach)continue;
      o.reach=reach;
      if(!serve(h,[o]))continue;
      if(o!==t){
        row[6]??=0;row[7]??=0;
        row[8]=bays.map(v=>v===t.code?o.code:v);
        moved++;
      }
      served++;found=true;break;
    }
    if(!found)missing.push([h.kind,h.x,h.z,t.code]);
  }
  if(missing.length)throw Error('Disconnected doors '+JSON.stringify(missing));
  console.log({served,moved});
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
