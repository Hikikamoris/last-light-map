import {kit,random} from './finish.mjs';
import {cottage} from './rural.mjs';
import {tint} from './batch.mjs';
import {rad} from './projection.mjs';

import {isEntry} from './entrances.mjs';

const palettes={
  P:[0xeee8da,0xe5d5ba,0xd3c5b7,0xbec5ba,0xe3ded3,0xd4c0ac],
  B:[0xbe7957,0xd08b67,0xd3a47f,0xc88464,0xd8b18f],
  A:[0xc4b296,0xcfc2ae,0xc3cccc,0xb8c3b9,0xd3bea2],
  S:[0xbfb5a6,0xb6aea7,0xc1b3a5],H:[0xdfc79e,0xd5c4ad,0xb7bfa9],
  F:[0xa29d91,0xaba598,0xb5b3ad,0xc0ad9b,0xca9f7d],
  M:[0xb8b8b2,0xa7afa9,0xb9ae96,0xab9c8b]
};
function choice(rng,list) {return list[Math.floor(rng()*list.length)];}
const rust=0x875941, tin=0xb3aea3, iron=0x554f49, charcoal=0x383538, dark=0x272324;

// Front and end elevations use local coordinates, increasing towards the roof.
function facade(b,f,wallLength,angle,px,pz,isEnd,damaged) {
  const {x,z,rot,y,kind,levels,step,height,wall,level,seed,industrial}=f;
  b.place(x+px*Math.cos(rot)-pz*Math.sin(rot),z+px*Math.sin(rot)+pz*Math.cos(rot),rot+angle,y);
  const rng=random(seed+Math.floor((angle+3)*4239));
  const n=Math.max(2,Math.round(wallLength/(industrial?8:5.25)));
  const w=wallLength/n,l=-wallLength/2,r=-l;
  const type=kind==='B'?16:industrial?24:8;
  const railing=choice(rng,[0x748179,0x879a93,0x724b38,0xc0ad98,0xbcbeb5]);
  const solid=kind==='B'?kit.brick:kind==='S'?kit.siding:kit.stone;
  b.wall(l,0,r,0,-2.5,3.8,solid,tint(iron,1.18),n*.8,1,.43);
  if(!level){
    b.wall(l,0,r,0,1.3,levels*step,type,wall,n,levels,.76);
    return;
  }
  for(let j=0;j<levels;j++) {
    const bottom=1.3+j*step;
    for(let i=0;i<n;i++) {
      const u=l+w*i,mid=u+w/2;
      const stair=(i+3)%7===0;
      const burnt=damaged && ((angle===0?i:n-1-i)>=n-3 && rng()<.8);
      const closed=isEnd && n>=3 && (i===0||i===n-1) && !industrial;
      const door=!isEnd && j===0 && isEntry(i,n,angle===0?1:-1,f.bays);
      const balcony=level>=2 && j>0 && !isEnd && !industrial &&
        (kind==='B'||kind==='P'||kind==='H') && (i%7===1||i%7===3||i%7===6);
      const variant=burnt?6:stair?1:choice(rng,[0,0,0,2,2,3,3,4,7,0,0,5]);
      const material=closed?solid:type+variant;
      const tintWall=tint(wall,(burnt?.57:.91+rng()*.16)*(.82+.18*j/levels));
      b.wall(u,0,u+w,0,bottom,step,material,tintWall,1,1,j===0?.73:.97);
      if(door){
        const half=industrial?w*.48:1.75,h=industrial?step*.91:4.15;
        b.wall(mid-half,.075,mid+half,.075,bottom,h,industrial?kit.garage:kit.door,tin);
        if(level===2) {
          b.box(mid,bottom+h,.92,half*2+.57,.28,2.1,iron,kit.steel,kit.felt,0xb0a38c,true);
          for(let k=0;k<4;k++)b.box(mid,.28*k-.13,1.55-.24*k,half*2+.8,.46,3.35-.5*k,0x928879,kit.slab);
          if(!industrial){
            b.box(mid-half+.1,1.3,1.62,.12,h,.12,iron);
            b.box(mid+half-.1,1.3,1.62,.12,h,.12,iron);
          }
        }
      } else if (balcony && !burnt) {
        const d=1.87,span=w*.92;
        b.box(mid,bottom+.02,d/2,span,.34,d,0xbfb4a6,kit.stone,kit.stone,iron,true);
        const shade=choice(rng,[railing,railing,railing,tin,0x9eaeaa,0xb3ae9e]);
        b.box(mid,bottom+.36,d-.06,span,1.65,.16,shade,kit.steel);
        for(const side of [-1,1]) {
          b.box(mid+side*(span-.18)/2,bottom+.35,d/2,.14,1.67,d,shade,kit.steel);
        }
        b.box(mid,bottom+1.97,d-.09,span+.11,.13,.24,iron);
        if(rng()<.45) {
          b.wall(mid-span/2,d-.18,mid+span/2,d-.18,bottom+2,step-2.03,kit.glass,0xeeece3);
          for(const dir of [-1,1])b.wall(mid+dir*span/2,0,mid+dir*span/2,d-.18,bottom+2,step-2.03,kit.glass,0xcbc8bb);
        }
      } else if(level===2&&!closed&&!burnt) {
        if(j>0&&!industrial&&rng()<.10){
          b.box(mid+1.22,bottom+.37,.35,1.45,.76,.72,0xc7c4b8,kit.vent,kit.paint,tin,true);
        }
        if(!industrial&&!stair)b.box(mid,bottom+step*.27,.09,w*.63,.14,.27,0xd5cfc4);
      }
    }
    if(level>1 && (kind==='B' || industrial || j===0))
      b.box(0,bottom-.065,.08,wallLength,.16,.23,industrial?iron:0xb8aa98,kit.stone);
  }
  if(level>1) {
    for(let u=l+.6;u<r;u+=industrial?12:37) {
      b.box(u,.36,.19,industrial?.8:.32,height-.4,industrial?.72:.35,industrial?0x88796d:0x857a69,kit.steel);
      if(!industrial)b.beam([u,1.3,.19],[u,.39,.7],.3,iron);
    }
    b.box(0,height-.32,.18,wallLength,.28,.46,0xcee0d9,kit.felt);
  }
}
function rooftop(b,f) {
  const {l,r,w,d,height:y,kind,level,seed,industrial}=f;
  const rng=random(seed+819),m=(l+r)/2;
  const roof=choice(rng,[0x8d8982,0x88868a,0x68676a,0x7d7772,0x696768]);
  const metal=kind==='S'||kind==='M';
  if(kind==='H'||kind==='S'){
    const color=kind==='H'?choice(rng,[0xa66850,0x916350,0x9f907a]):choice(rng,[0x838985,0x80776b,0x866052]);
    const h=y+Math.min(5,d*.25),s=d/2+.63,a=l-.6,c=r+.6,bias=Math.min(w*.18,s*.74);
    const left=[a+bias,h,0],right=[c-bias,h,0];
    b.quad([a,y,s],[c,y,s],right,left,kit.tiles,color,w/11,d/15);
    b.quad([c,y,-s],[a,y,-s],left,right,kit.tiles,color,w/11,d/15);
    b.quad([a,y,-s],[a,y,s],left,left,kit.tiles,color);
    b.quad([c,y,s],[c,y,-s],right,right,kit.tiles,color);
    if(level)b.beam(left,right,.32,iron);
    b.box(m,y-1,2.4,1.4,h-y+2.6,1.4,0xa17b64,kit.brick);return;
  }
  b.floor(m,y,0,w,d,metal?kit.steel:kit.felt,metal?0xb7b8b6:roof,w/13,d/16);
  if(!level)return;
  for(const s of [-1,1]){
    b.box(m,y-.17,s*d/2,w+.72,.95,.6,0xb1a89e,kit.stone,kit.steel,tin,true);
    b.box(s>0?r:l,y-.17,0,.62,.95,d+.5,0xb1a89e,kit.stone,kit.steel,tin,true);
  }
  if(w<9)return;
  const ducts=Math.max(1,Math.floor(w/(industrial?21:18)));
  for(let i=0;i<ducts;i++) {
    const x=l+(i+.5)*(w/ducts);
    const z=(rng()-.5)*Math.max(1,d-8);
    if((i%3===0&&w>22)||industrial&&i%2===1) {
      b.box(x,y,z,industrial?7:5,industrial?2.45:3.64,4.3,0xb09d89,kit.stone,kit.slab,0x766f68);
      if(level>1)b.wall(x-1.6,z+2.16,x+1.6,z+2.16,y+.5,1.65,kit.vent,iron);
    }else{
      b.box(x,y,z,2.38,1.7,1.9,0xb0a594,kit.brick);
      b.box(x,y+1.7,z,2.7,.3,2.2,0x555353);
    }
    if(level===2){
      b.cylinder(x+1.9,y,-z,.55,2.4,tin,7,.55,kit.steel,dark);
      b.cylinder(x+1.9,y+2.46,-z,.73,.32,iron,7,.63);
      if(!industrial&&i%3===1){
        b.box(x-2,y,z+1,.11,5.9,.11,iron);
        for(let k=0;k<3;k++)b.box(x-2,y+5.73-k*.48,z+1,3.0-k*.63,.083,.086,tin);
      }
    }
  }
  if(w>12&&d>=15) {
    b.box(m,y+.22,-d*.28,w-5,.38,.45,0xa39883,kit.steel);
    if(level===2) {
      for(let x=l+3;x<=r-3;x+=7)b.box(x,y,-d*.28,.43,.24,.89,iron);
      for(let x=l+6;x<=r-4;x+=12) b.box(x,y,d*.25,1.5,.4,1.5,iron,kit.steel,kit.vent,tin);
    }
  }
}
function services(b,f) {
  const {l,r,w,d,height:y,industrial,kind,seed}=f;
  if(w<12||d<8||kind==='S'||kind==='H')return;
  const rng=random(seed+24840),m=(l+r)/2;
  for(let i=0;i<Math.floor(w*d/127);i++) {
    const u=l+3.1+(w-6.2)*rng(),v=(rng()-.5)*(d-6);
    b.floor(u,y+.031,v,1.1+rng()*4.6,.6+rng()*3.43,kit.blister,choice(rng,[0x777472,0x848582,0x605c58]));
  }
  // Cable conduits on low brackets, with drops to the stairwell.
  const axis=d*.36;
  for(const z of [axis,axis-.52]){
    b.box(m,y+.27,z,w-3,.17,.22,iron,kit.steel);
    for(const dir of [-1,1]) b.box(m+dir*(w-3)/2,y,z,.22,.46,.25,iron);
  }
  if(industrial) {
    for(let i=l+6;i<r-6;i+=18) {
      b.box(i,y+.06,0,6.12,1.3,4.76,0x696460,kit.vent,kit.glasshouse,0xcacbc1);
      if(d>22)for(const dir of [-1,1]) {
        const z=dir*d*.26;
        b.cylinder(i+2.8,y,z,1.7,1.2,0xa7a29a,12,1.63,kit.steel,0x666465);
        b.cylinder(i+2.8,y+1.23,z,1.27,.1,iron,12,1.26,kit.vent,dark);
        for(let j=0;j<4;j++)b.box(i+2.8,y+1.33,z-.75+.5*j,2.1,.08,.08,0x9b9792);
      }
    }
  }else if(w>26) {
    const u=m-w*.19;
    const steel=0x5c5753;
    b.box(u,y,-d*.22,1.22,.7,1.42,0x9c9081,kit.stone);
    b.box(u,y+.4,-d*.22,.15,6.7,.15,steel);
    for(let j=0;j<3;j++) b.box(u,y+6.9-j*.42,-d*.22,.12,.08,3.8-.54*j,tin);
    for(const side of [-1,1])b.beam([u,y+4.4,-d*.22],[u+side*2.7,y,-d*.17],.063,steel);
  }
  // A rear fire escape. The handrail and cage have a real silhouette.
  if(w>26&&(industrial||rng()<.66)) {
    const x=l+3.5,z=-d*.5-1.11;
    for(const side of [-1,1]) {
      b.box(x+side*.69,2.2,z,.135,y-.11,.14,rust);
      for(let j=3;j<y;j+=5)b.box(x+side*.69,j,z+.55,.18,.17,1.17,iron);
      b.box(x+side*.69,y+2,z+.8,.16,.17,1.75,rust);
    }
    for(let j=2.2;j<y+1;j+=.66)b.box(x,j,z,1.44,.082,.14,iron);
    if(industrial){
      for(let k=0;k<2;k++){
        const sign=k?1:-1;
        b.box(x+sign*.94,4,z-.52,.11,y-3.13,.14,rust);
        for(let j=4;j<y;j+=2.9)b.box(x+sign*.94,j,z,.12,.1,1.42,rust);
      }
      for(let j=4;j<y;j+=2.9)b.box(x,j,z-.68,1.97,.1,.11,rust);
    }
  }
}
function collapse(b,f) {
  const {r,d,height,step,levels,level,seed,total,industrial}=f;
  const rng=random(seed+771);
  const a=r,e=total*.5,depth=d*.485,span=e-a;
  const ash=[0x796f63,0x6c645d,0x8e8882,0xa39a8b,0x605a57,0x464240,0xa79c8f];
  const stone=()=>choice(rng,ash);
  const footprint=(x,z)=>Math.max(0,1-Math.max(0,a-x,x-e)/7)*
      Math.max(0,1-Math.pow(Math.abs(z)/(depth+6),2));
  function mound(x,z) {
    return (.85+Math.min(9,height*.29)*(1-.59*(x-a)/span)
      *(.68+.14*Math.cos(.41*x)+.23*Math.sin(.28*z+.15*x)))*footprint(x,z);
  }
  // An actual broken concrete plate. Both ends are supported by the pile
  // or the dividing wall; edges and soffit are visible from oblique views.
  function fragment(x,y,z,length,width,yaw,fall,bank,t,color) {
    const c=Math.cos(yaw),s=Math.sin(yaw);
    const pt=(u,v)=>[x+u*c*length-v*s*width,y+u*fall+v*bank,z+u*s*length+v*c*width];
    const top=[pt(0,.5),pt(1,.48),pt(.89+rng()*.16,-.39-rng()*.14),pt(0,-.5)];
    const low=top.map(([p,q,r])=>[p,q-t,r]);
    b.quad(...top,kit.worn,color);
    if(length>3||level===2){
      b.quad(low[3],low[2],low[1],low[0],kit.coal,0x645c50);
      for(let j=0;j<4;j++) {
        const k=(j+1)%4;
        b.quad(low[j],low[k],top[k],top[j],kit.worn,tint(color,.67),1,.23);
      }
    }
  }
  // Inner shaft, torn-away floor edges, load-bearing partitions.
  b.wall(a,-depth,a,depth,-1,height+1,kit.coal,0x514b45,2,levels);
  const bays=Math.max(2,Math.round(d/6.6));
  for(let i=0;i<levels;i++) {
    const y=1+i*step;
    for(let j=0;j<bays;j++) {
      const z=-depth+(j+.5)*2*depth/bays;
      const extent=Math.min(span,(levels-i)*1.3+rng()*5+.8);
      const fall=-Math.min(1+i*step*.32,rng()*2.9);
      fragment(a-.05,y,z,extent,d/bays,0,fall,.33,.68,stone());
      b.box(a+.24,y-.32,z-d*.46/bays,.87,step+.1,.93,0x867969,kit.worn);
      if(!level)continue;
      b.box(a+extent*.29,y,z-d*.46/bays,extent*.62,step*(.35+.57*rng()),.55,0x70685b,kit.brick);
      if(i>0) {
        b.beam([a+extent-.4,y+fall,z],[a+extent+1,y+fall-.6,z+.4],.079,iron);
        b.beam([a+.15,y+2,z],[a+extent-.9,y+fall,z+.74],.16,iron);
      }
    }
  }
  const along=Math.max(2,Math.floor(span/7.6));
  const cross=Math.max(2,Math.floor(d/6));
  for(let k=0;k<along;k++)for(let j=0;j<cross;j++){
    const length=span/along,w=d/cross,x=a+k*length,z=-d*.5+(j+.5)*w;
    const floor=mound(x,z);
    // Broken structure above a continuous pile, with intact rooms at one end.
    b.box(x+length*.5,-1,z,length+.08,floor+1,w+.21,0x665d54,kit.coal,kit.coal,0x645b51);
    const outer=j===0||j===cross-1;
    const wallH=Math.min(height,step*(k===0?1.52:outer?.69:.29)+rng()*3.2);
    if(outer) {
      const iz=j===0?-depth:depth;
      const high=wallH*(.72+.35*rng());
      b.box(x+length*.5,-.4,iz,length+.12,high+.4,.68,0x9a8b7b,kit.worn,kit.worn,stone());
      b.box(x,-.3,iz,1.05,high+1.6,.94,0x7d7366,kit.worn);
      if(high>4.65)b.wall(x,iz+Math.sign(iz)*.36,x+length,iz+Math.sign(iz)*.36,.35,high-.35,industrial?30:14,0x867d71);
      if(level===2)for(let l=0;l<3;l++)b.beam([x+.12+l*.22,high,iz],[x+l*.38-.2,high+1.7+rng(),iz+rng()-.5],.067,iron);
    }
    if(j&&k%2===0)b.box(x,-.23,z-w*.5,.68,wallH+1,w+.6,0x655c54,kit.brick);
    fragment(x,floor+1.1,z,length*1.12,w*.94,(rng()-.5)*.81,rng()*2.8-1.6,rng()*2.5-1.4,.74,stone());
    if(level>0&&rng()<.37)b.beam([x-.4,floor+1.9,z-2],[x+length+1,floor+.8,z+2],.37,rust);
  }
  if(!level)return;
  // Fine, irregular concrete and crushed masonry, also on the roadway apron.
  const count=Math.floor(Math.min(435,span*d*.143));
  for(let i=0;i<count;i++) {
    const l=i%6===0?2.05+3.45*rng():.35+2.3*rng();
    const x=a+rng()*(span+7),z=(rng()-.5)*(d+25),y=mound(x,z);
    const h=(.3+.44*rng())*Math.sqrt(l);
    fragment(x,y+.13+h,z,l,l*(.28+.58*rng()),rng()*6.28,(-.7+rng())*h,(-.8+1.6*rng())*h,h,stone());
    if(level===2&&i%9===0)b.beam([x-3,y+.21,z],[x+l,y+1,z+2],.13,rust);
  }
}
export function building(b,data,level) {
  const [x,z,width,depth,levels,kind,cut=0,angle=0]=data;
  if(kind==='V'||kind==='L')return cottage(b,data,level);
  const seed=Math.round(x*341+z*131);
  const industrial=kind==='F'||kind==='M';
  const step=industrial?7.2:kind==='A'?5.9:5.22;
  const d=Math.min(width,depth),total=Math.max(width,depth);
  const l=-total/2,r=total/2-total*Math.abs(cut),w=r-l;
  const rot=rad(angle+(depth>width?90:0)+(cut<0?180:0));
  const y=b.height(x,z);
  const wall=choice(random(seed),palettes[kind]);
  const height=levels*step+1.3;
  const f={x,z,rot,y,kind,levels,step,height,wall,level,seed,industrial,l,r,w,d,total,cut,bays:data[8]};
  if(w>2.5) {
    facade(b,f,w,0,(l+r)/2,d/2,false,!!cut);
    facade(b,f,w,Math.PI,(l+r)/2,-d/2,false,!!cut);
    facade(b,f,d,Math.PI/2,l,0,true,false);
    if(!cut)facade(b,f,d,-Math.PI/2,r,0,true,false);
    b.place(x,z,rot,y);rooftop(b,f);
    if(level>1)services(b,f);
  }else b.place(x,z,rot,y);
  if(cut)collapse(b,f);
}
