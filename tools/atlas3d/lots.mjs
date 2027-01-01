import {entrances} from '../../atlas3d/entrances.mjs';
import {intersect} from './connections.mjs';
export function box(x,z,w,d,a=0){
  const c=Math.cos(a),s=Math.sin(a);
  return {x,z,w:w*.5,d:d*.5,c,s,r:(w+d)*.5};
}
export function overlaps(p,q){
  const x=p.x-q.x,z=p.z-q.z;
  if(Math.abs(x)>p.r+q.r||Math.abs(z)>p.r+q.r)return false;
  const c=Math.abs(p.c*q.c+p.s*q.s),s=Math.abs(p.c*q.s-p.s*q.c);
  return Math.abs(x*p.c+z*p.s)<p.w+c*q.w+s*q.d&&Math.abs(z*p.c-x*p.s)<p.d+c*q.d+s*q.w&&
    Math.abs(x*q.c+z*q.s)<q.w+c*p.w+s*p.d&&Math.abs(z*q.c-x*q.s)<q.d+c*p.d+s*p.w;
}
// Decorative frontage only. No new settlement, interactable or resource.
// Reserve a rotated parcel with its own clear entrance on an existing lane.
export function lots(blocks,wet,add){
  const all=[...blocks.values()],houses=all.flatMap(b=>b.buildings);
  const space=[],candidates=[],placed=[];
  for(const [x,z,w,d,,,,a=0] of houses)space.push(box(x,z,w+7,d+7,a*Math.PI/180));
  for(const block of all){
    for(const [kind,x,z,w,d,a] of block.details){
      if(['rail','pipe','wall','quay','beam','jetty','fence','levee','wire','conduit'].includes(kind))
        space.push(box(x,z,w+4,kind==='rail'?12:6,d));
      else if(['court','pool','yard','beds','glasshouse','rubble','tent','runway','taxi','track','logs','switchyard','substation'].includes(kind))
        space.push(box(x,z,w+3,d+3,(a||0)*Math.PI/180));
      else space.push(box(x,z,kind==='crossing'?42:22,kind==='crossing'?42:22));
    }
    for(const [w,x,z,u,v,,,,,dirt]of block.streets){
      const len=Math.hypot(u-x,v-z),a=Math.atan2(v-z,u-x);
      space.push(box((u+x)/2,(v+z)/2,len+3,w+(dirt?2:w>5?5:1),a));
      if(len<18||w<3.5||dirt===2)continue;
      for(let j=9;j<len-6;j+=13)for(const side of [0,Math.PI]){
        const theta=a+side,dx=x+j*(u-x)/len,dz=z+j*(v-z)/len;
        const near=houses.filter(([h,k,,,n,t])=>['P','B','H','V','A'].includes(t)&&Math.abs(h-dx)<130&&Math.abs(k-dz)<130);
        if(near.length<2)continue;
        candidates.push({dx,dz,theta,w,rural:near.some(h=>h[5]==='V'),dirt});
      }
    }
  }
  const specs=[
    // type, frontage, depth including apron, spacing, maximum count
    ['market',39,29,610,8],['garages',43,25,389,13],
    ['kiosk',9,8,232,26],['bins',11,7,154,53]
  ];
  for(const [type,w,d,gap,max]of specs){
    let n=0;
    for(const rural of [false,true]){
      if(type==='market'&&rural)continue;
      const limit=rural?Math.ceil(max*.35):max;
      let count=0;
      const sites=candidates.filter(t=>rural===t.rural).sort((a,b)=>rank(a)-rank(b));
      function rank(t){
        const {dx,dz,theta}=t;
        return Math.abs(Math.sin(dx*18.3+dz*52.7+theta*13+max))+(type==='market'||type==='kiosk'?1.5*(1-Math.cos(theta)):0);
      }
      for(const t of sites){
        const {dx,dz,theta}=t,dist=t.w*.51+(t.dirt?1.6:t.w>5?3:1.2)+d/2;
        const x=dx+Math.sin(theta)*dist,z=dz-Math.cos(theta)*dist;
        if(Math.min(x,z,10240-x,5720-z)<w||placed.some(p=>Math.hypot(p.x-x,p.z-z)<(p.type===type?gap:32)))continue;
        const lot=box(x,z,w,d,theta);
        if(space.some(q=>overlaps(lot,q)))continue;
        let dry=true;
        for(let i=-lot.w;i<=lot.w+2;i+=3)for(let j=-lot.d;j<=lot.d+2;j+=3)
          if(wet(x+lot.c*i-lot.s*j,z+lot.s*i+lot.c*j))dry=false;
        if(!dry)continue;
        const round=v=>Math.round(v*1000)/1000;
        add('details',x,z,[type,round(x),round(z),w,d,round(theta),n%2,rural?1:0]);
        placed.push({...lot,type});space.push(lot);n++;
        if(++count>=limit)break;
      }
    }
    console.log(type,n);
  }
  // A playground faces a footpath, inside the angle between inhabited
  // facades. Discard sites separated from those homes by another street.
  const streets=all.flatMap(b=>b.streets);
  const traffic=streets.filter(t=>t[0]>=3.5||t[9]);
  const homes=houses.filter(h=>['B','P','A','V','H'].includes(h[5]));
  const yards=[];
  for(const [w,u,v,p,q] of streets){
    const len=Math.hypot(p-u,q-v);
    if(w>2.3||len<9)continue;
    for(const dir of [1,-1])for(let t=4;t<len-3;t+=8){
      const theta=Math.atan2(q-v,p-u)+(dir<0?Math.PI:0);
      const x=u+(p-u)*t/len+Math.sin(theta)*13,z=v+(q-v)*t/len-Math.cos(theta)*13;
      const lot=box(x,z,28,22,theta);
      const nearby=homes.filter(h=>Math.hypot(h[0]-x,h[1]-z)<112);
      if(nearby.length<2||wet(x,z))continue;
      const local=traffic.filter(([,a,b])=>Math.abs(a-x)<238&&Math.abs(b-z)<238);
      const shield=box(x,z,60,54,theta);
      if(local.some(([r,a,b,c,d])=>overlaps(shield,box((a+c)/2,(b+d)/2,Math.hypot(c-a,d-b)+r,r,Math.atan2(d-b,c-a)))))continue;
      if(space.some(q=>overlaps(lot,q)))continue;
      const sheltered=nearby.filter(([a,b])=>!local.some(([,i,j,k,l])=>
        intersect({x,z,dx:a-x,dz:b-z},{x:i,z:j,dx:k-i,dz:l-j})));
      let quality=0;
      for(const [a,b] of sheltered)for(const [c,d] of sheltered){
        const m=Math.hypot(a-x,b-z),n=Math.hypot(c-x,d-z);
        const facing=-((a-x)*(c-x)+(b-z)*(d-z))/(m*n);
        if(facing>.25)quality=Math.max(quality,2*facing+Math.min(5,sheltered.length)*.6-(m+n)/150+1);
      }
      if(quality>0)yards.push({...lot,theta,quality});
    }
  }
  let play=0;
  for(const lot of yards.sort((a,b)=>b.quality-a.quality)){
    const {x,z,theta}=lot;
    if(placed.some(p=>overlaps(p,lot)||p.type==='play'&&Math.hypot(p.x-x,p.z-z)<144))continue;
    if([-14,0,14].some(u=>[-11,0,11].some(v=>wet(x+u*lot.c-v*lot.s,z+u*lot.s+v*lot.c))))continue;
    placed.push({...lot,type:'play'});space.push(lot);
    add('details',x,z,['play',x,z,28,22,theta,play++%2,0]);
  }
  // Flower boxes sit between the stair flight and the next window, not
  // against the distant street. Ignore only the host building's padding.
  let gardens=0;
  for(const h of homes){
    const host=space[houses.indexOf(h)];
    for(const door of entrances(h)){
      const {u,span,w,rot,at}=door;
      for(const sign of [1,-1]){
        if(u+sign*8.6<-w/2+5||u+sign*8.6>span-w/2-5)continue;
        const [x,z]=at(3.55,sign*8.6);
        const lot=box(x,z,9,3.55,rot);
        if(wet(x,z)||space.some(q=>q!==host&&overlaps(lot,q)))continue;
        if(placed.some(p=>p.type==='garden'&&Math.hypot(p.x-x,p.z-z)<32))continue;
        if(Math.sin(x*.31+z*.26)<-.55)continue;
        placed.push({...lot,type:'garden'});space.push(lot);
        add('details',x,z,['garden',x,z,9,3.55,rot,gardens++%2,0]);
        break;
      }
    }
  }
  console.log({play,gardens});
  for(const b of all){
    const [j,i]=b.id.split('-').map(Number);
    const near=placed.filter(p=>Math.abs(p.x-i*640-320)<380&&Math.abs(p.z-j*572-286)<346);
    if(near.length)b.trees=b.trees.filter(([x,z])=>!near.some(p=>overlaps(p,box(x,z,6,6))));
  }
}

// Relocate obstructing structures before routing entrances. Smaller free-standing
// props are checked again against the finished network, including paths.
export function clearRoads(blocks,lines,wet,props){
  const cells=[...blocks.values()],space=[],roads=[],targets=[];
  for(const line of lines){
    const w=line[0];
    if(!props&&w<3.5)continue;
    for(let i=1;i<line.length-2;i+=2){
      const [x,z,u,v]=line.slice(i,i+4);
      roads.push(box((x+u)/2,(z+v)/2,Math.hypot(u-x,v-z)+.8,w+.8,Math.atan2(v-z,u-x)));
    }
  }
  for(const cell of cells){
    for(const row of cell.buildings){
      const [x,z,w,d,,,,a=0]=row,b=box(x,z,w,d,a*Math.PI/180);
      space.push(b);
      if(!props)targets.push({row,b,offset:0});
    }
    for(const row of cell.details){
      const [k,x,z,w,d,a=0]=row;
      if(['rail','pipe','wall','quay','beam','jetty','fence','levee','wire','conduit'].includes(k))
        space.push(box(x,z,w+2,k==='rail'?9:3,d));
      else if(['crate','tent','ward','canvas','runway','taxi','court','pool','glasshouse','switchyard','track','beds'].includes(k)){
        const b=box(x,z,w,d,a*Math.PI/180);
        space.push(b);
        if(props&&['crate','tent','ward','canvas'].includes(k))targets.push({row,b,offset:1});
      }else if(['car','bus','plane','atc'].includes(k)){
        const r={car:9,bus:19,plane:76,atc:27}[k];space.push(box(x,z,r,r));
      }
    }
  }
  let moved=0;
  for(const {row,b,offset} of targets){
    if(!roads.some(e=>overlaps(b,e)))continue;
    const near=q=>Math.hypot(q.x-b.x,q.z-b.z)<q.r+b.r+95;
    const occupied=space.filter(q=>q!==b&&near(q)),lanes=roads.filter(near);
    let found=false;
    search: for(const scale of (props?[1]:[1,.92,.84,.76,.68]))for(let r=1;r<=(props?72:(b.x===5132.5?54:24));r++)for(let j=0;j<Math.ceil(r*6.3);j++){
      const dir=j*2*Math.PI/Math.ceil(r*6.3);
      const x=Math.round(b.x+Math.cos(dir)*r),z=Math.round(b.z+Math.sin(dir)*r);
      const q={...b,x,z,w:b.w*scale+(props?3:1.55),d:b.d*scale+(props?3:1.55),r:b.r+6};
      if(x<q.w||z<q.d||x+q.w>10240||z+q.d>5720||lanes.some(e=>overlaps(q,e))||occupied.some(e=>overlaps(q,e)))continue;
      if([-1,0,1].some(i=>[-1,0,1].some(j=>wet(x+i*q.w*q.c-j*q.d*q.s,z+i*q.w*q.s+j*q.d*q.c))))continue;
      if(scale!==1){
        const original=entrances(row);
        row[2]=Math.round(row[2]*scale);row[3]=Math.round(row[3]*scale);
        b.w=row[2]/2;b.d=row[3]/2;
        if(original.length>entrances(row).length){
          const bays=entrances(row,true);
          row[8]=original.map(o=>bays.filter(p=>p.side===o.side).sort((a,b)=>Math.abs(a.u-o.u*scale)-Math.abs(b.u-o.u*scale))[0].code);
        }
      }
      row[offset]=b.x=x;row[offset+1]=b.z=z;
      for(const cell of cells)cell.trees=cell.trees.filter(([a,c])=>!overlaps(q,box(a,c,5,5)));
      moved++;found=true;break search;
    }
    if(!found)throw Error('No clear site for '+row);
  }
  for(const key of [props?'details':'buildings']){
    const rows=cells.flatMap(c=>c[key]);
    for(const c of cells)c[key]=[];
    for(const row of rows){
      const i=props?1:0;
      blocks.get(Math.floor(row[i+1]/572)+'-'+Math.floor(row[i]/640))[key].push(row);
    }
  }
  console.log({props,moved});
}
