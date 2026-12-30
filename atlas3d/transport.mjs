import {kit,random} from './finish.mjs';
import {rad} from './projection.mjs';

const iron=0x5b5751,steel=0x8c8981,oxide=0x754f3f,coal=0x282728,ochre=0xc4994e;
function wagon(b,engine,l,type,level) {
  const panel=engine?0x62725d:[0x884733,0x966049,0x5d4840,0x9b6343,0x7d695b,0x7d4a36,0xa08463][type%7];
  b.box(0,1.22,0,l,.85,6.8,iron,kit.steel,kit.coal,0x514b44,true);
  for(const s of [-1,1]) {
    b.box(s*(l*.33),.49,0,6.8,1.3,6.24,coal,kit.steel);
    b.box(s*(l*.5),1.3,0,1.9,.53,.62,iron);
    if(engine) {
      b.box(s*(l*.5-3.85),2.05,0,7.1,3.8,6.7,panel,kit.steel);
      b.box(s*(l*.5-3.85),5.85,0,6.8,2.4,6.62,0x9b988e,kit.glass);
      b.box(s*(l*.5-3.85),8.25,0,7.35,.49,6.93,0x808179,kit.worn);
      b.box(0,2.13,s*3.3,l,1.02,.1,ochre);
    }else{
      b.box(0,1.99,s*3.25,l,4.35,.42,panel,kit.blister);
      b.box(s*(l*.5-.16),1.99,0,.4,4.35,6.4,panel,kit.blister);
      b.box(0,6.35,s*3.25,l+.27,.22,.46,iron);
      if(level>1)for(let k=-l*.49;k<=l*.5;k+=l/11)b.box(k,2,s*3.47,.28,4.45,.21,iron);
    }
    if(level>1)for(const d of [-1,1])for(const w of [-1.6,1.6])
      b.box(s*l*.33+w,.31,d*3.12,1.6,1.58,.23,iron,kit.worn);
  }
  if(engine) {
    b.box(0,2,0,l-14,6.2,6.46,panel,kit.vent,kit.worn,0x88867d);
    for(let i=-1;i<=1;i++)b.cylinder(i*7,8.2,0,2.3,.61,iron,12,2.2,kit.vent,coal);
  }else if(type%3===0) {
    b.box(0,6.32,0,l,.4,6.5,panel,kit.steel,kit.blister,panel);
  }else if(type%3===1){
    const rng=random(l+type);
    b.box(0,2,0,l-1,2.9,6.1,coal,kit.coal);
    if(level)for(let i=0;i<32;i++)
      b.box((rng()-.5)*(l-4),4.8,(rng()-.5)*4,1+rng()*2,rng()*1.08,1.5,rng()>.5?0x45403b:0x343032,kit.coal);
  }
}
function crane(b,width,span,level) {
  for(const x of [-width*.5,width*.5]){
    for(const z of [-span*.5,span*.5]){
      b.box(x,.13,z,7.6,1.81,3.9,iron,kit.steel);
      b.box(x,1.89,z,3.86,20.0,2.59,ochre,kit.blister);
      for(const side of [-1,1])b.beam([x,21,z-Math.sign(z)*11],[x+side*.96,6,z],.84,ochre);
      b.box(x,21.8,z,4.65,.79,4.8,ochre);
    }
    b.box(x,20.1,0,4.16,3.32,span+8,ochre,kit.worn,kit.steel,0xc3a777,true);
    b.box(x,23.41,0,.38,.28,span+7,iron);
    if(level) {
      b.box(x+1.9,24.82,0,.13,.19,span+6,ochre);
      for(let j=-span/2;j<span/2;j+=4)b.box(x+1.9,23.46,j,.15,1.42,.15,ochre);
    }
  }
  for(const z of [-span*.5,span*.5])b.box(0,20.1,z,width,2.04,1.67,ochre,kit.steel);
  b.box(0,23.68,-17,width+4,3.1,5.9,0xac884c,kit.steel);
  b.box(12,26.8,-17,11,2.7,7,0x7f755d,kit.vent);
  b.box(-21,15.4,-17,6.8,5.3,5.7,0x908168,kit.glass);
  for(const x of [11,14])b.box(x,12.4,-17,.16,11.38,.16,iron);
  b.box(12.5,11.49,-17,4.82,1.13,1.4,ochre);
}
// Generic transport silhouette sized to the measured parked aircraft. No
// identity, faction, model name or operational state is attached to it.
function aircraft(b,level) {
  const paint=0xc0bbae,white=0xddd8cc;
  for(let i=-1;i<=1;i++)b.floor(0,.097,24+i*24,.28,24,kit.worn,0xcdab5a);
  b.floor(0,.107,37,8,.35,kit.worn,0xdfbb6d);
  const rings=[[-32,.24,7.7],[-24,1.7,6.33],[-10,3.28,5.7],[19,3.62,5.54],[26,3.43,5.32],[30,2.11,4.77],[31.6,.33,4.35]];
  const pt=([z,r,y],i)=>[r*Math.cos(i*.523599),y+Math.sin(i*.523599)*r,z];
  for(let j=1;j<rings.length;j++)for(let i=0;i<12;i++)
    b.quad(pt(rings[j-1],i),pt(rings[j],i),pt(rings[j],i+1),pt(rings[j-1],i+1),
      kit.worn,(j===5&&i>=1&&i<=4)?0x454749:i<6?white:paint,2,1);
  for(const side of [-1,1]) {
    const corners=[[0,8.6,6],[side*37,9,-2],[side*37,8.87,-6],[0,8.31,-7]];
    b.quad(...corners,kit.worn,white,6,2);
    b.beam([side*27,9.01,-5.7],[side*27,9.06,-.2],.57,0x9a5142);
    b.beam([side*19,8.92,-6.14],[side*33,9.16,-5.6],.28,0x626666);
    b.box(side*36,9.05,-4,.71,.22,3.8,0x8c4c41);
    b.beam(corners[0],corners[1],.91,paint);
    b.beam(corners[2],corners[3],.53,steel);
    b.quad([0,8,-24],[side*10,8,-28],[side*10,8,-31],[0,8,-30],kit.paint,white);
    for(let j=1;j<=2;j++){
      const x=side*j*11;
      b.box(x,5.65,-1,3,2.9,9,paint,kit.worn,kit.slab,white);
      b.box(x,5.95,3.41,2.88,2.45,.92,iron);
      b.box(x,8.47,-1.23,1.31,.84,4.91,0x8e8b82,kit.worn);
      b.box(x,6.99,4.18,.88,.79,.51,steel);
      if(level>0) {
        b.beam([x-3,4.93,4.04],[x+3,9.73,4.04],.33,coal);
        b.beam([x+2.42,4.37,4.07],[x-2.42,10.38,4.07],.33,coal);
      }
    }
    b.box(side*2.85,.21,-1,1,3.2,4,iron);
    b.box(side*2.85,0,-.8,1.39,1.25,4,coal);
    if(level)for(let j=0;j<12;j++)b.box(side*3.29,6.1,-9+j*2,.24,.63,.77,coal);
  }
  b.box(0,.1,24,.82,3.42,.94,iron);
  b.quad([0,8,-31],[0,7,-17],[0,17,-28],[0,17,-32],kit.slab,paint);
}
function tent(b,w,d,level) {
  const sides=[[-w/2,-d/2],[w/2,-d/2],[w/2,d/2],[-w/2,d/2]];
  const h=3.12,color=0x8c8868;
  const ends=sides.map(([x,z])=>[Math.sign(x)*Math.max(0,w-d)*.48,h+2.65,Math.sign(z)*Math.max(0,d-w)*.48]);
  for(let i=0;i<4;i++) {
    const k=(i+1)%4,[x,z]=sides[i],[u,v]=sides[k];
    b.wall(x,z,u,v,-1,h+1,kit.worn,0x7c775d,2);
    b.quad([x,h,z],[u,h,v],ends[k],ends[i],kit.worn,color,2,1);
    if(level) {
      b.beam([x,h,z],ends[i],.16,0xbcaa8d);
      b.beam([x,h,z],[x*1.1,-.12,z*1.14],.09,0xb6ae9c);
    }
  }
  b.wall(-1.3,d/2+.11,1.3,d/2+.11,0,3.4,kit.coal,coal);
}
// Visible moored cargo hull in the bend south of Chernolessk.
function barge(b,w,d,level) {
  const rim=0x6b594b,rail=0xb3ada0;
  const r=d*.5,a=w*.5-r;
  const edge=[];
  for(const s of [-1,1])for(let i=0;i<=10;i++) {
    const t=i*Math.PI/10;
    edge.push([s*(a+Math.sin(t)*r),s*Math.cos(t)*r]);
  }
  for(let i=0;i<edge.length;i++) {
    const [x,z]=edge[i],[u,v]=edge[(i+1)%edge.length];
    b.wall(x,z,u,v,-1,4.1,kit.worn,rim);
    b.quad([x,3.1,z],[u,3.1,v],[0,3.1,0],[0,3.1,0],kit.blister,steel);
    b.beam([x,3.3,z],[u,3.3,v],.6,coal);
    if(level>1) {
      b.box(x,3.3,z,.21,1.3,.21,rail);
      b.beam([x,4.63,z],[u,4.63,v],.15,rail);
    }
  }
  for(let k=0;k<4;k++){
    const x=-34+k*26;
    b.box(x,3.1,0,24,1.5,20,oxide,kit.worn,kit.coal,0x44332a);
    if(level){
      for(const sign of [-1,1]) {
        b.box(x,4.2,sign*10,24,1.45,.46,rim);
        b.box(x+sign*11.9,4.2,0,.49,1.45,20,rim);
      }
      for(let j=0;j<7;j++)b.box(x-10+3.3*j,4.6,0,.32,.23,19.5,iron);
    }
  }
  b.box(-56,3,0,14,4.1,16,steel,kit.siding,kit.blister,rim);
  b.box(-58,7.1,0,8,2.7,11,0x6f7473,kit.glass,kit.worn,rail);
  b.cylinder(-50,6.3,4,1.44,5.9,coal,10);
  if(level>1) {
    b.cylinder(-50,10.6,4,1.47,1.05,oxide,10);
    b.box(64,3.5,0,.22,10,.22,iron);b.box(64,11,0,.17,.22,6,iron);
    for(const s of [-1,1])for(let x=-46;x<60;x+=4)b.box(x,3.4,s*r,.17,1.29,.17,rail);
  }
}
export function equipment(b,[kind,x,z,w,d,a],level) {
  b.place(x,z,kind==='runway'?0:rad(a||0));
  switch(kind) {
    case 'barge':barge(b,w,d,level);break;
    case 'wagon':case 'engine':wagon(b,kind==='engine',w,d,level);break;
    case 'crane':crane(b,w,d,level);break;
    case 'plane':aircraft(b,level);break;
    case 'tent':tent(b,w,d,level);break;
    case 'crate':
      b.box(0,-.62,0,w,4.28,d,(x|0)%2?0x676851:oxide,kit.steel,kit.blister,0x978c78);
      if(level)b.wall(-w*.5,d*.51,w*.5,d*.51,0,3.44,kit.garage,0x807268);
      break;
    case 'runway': {
      const strip=(a,c,z,r,texture,color,h)=>{
        b.drape([a,z+r],[c,z+r],[c,z-r],[a,z-r],h,texture,color,(c-a)/17,r*.16);
      };
      for(let j=-48;j<48;j+=12) {
        strip(j,j+12,0,d*.5,kit.road,0x736e68,.28);
        for(const k of [-1,1])strip(j,j+12,k*16,.22,kit.worn,0xe3dbce,.39);
      }
      if(a)for(let k=-2;k<=2;k++)strip(-23,23,k*5.2,1.22,kit.worn,0xf2eee6,.44);
      else strip(-32,0,0,.49,kit.worn,0xf6f1e7,.42);
      break;
    }
    case 'track': {
      const corners=[[w/2-18,d/2-18],[18-w/2,d/2-18],[18-w/2,18-d/2],[w/2-18,18-d/2]];
      function side(i,r) {
        const a=i/9*Math.PI*.5,j=Math.floor(i/9)%4,[u,v]=corners[j];
        const q=u+Math.cos(a)*r,t=v+Math.sin(a)*r;
        return [q,b.height(x+q,z+t)-b.y+.255,t];
      }
      for(let i=0;i<36;i++) {
        b.quad(side(i,21),side(i+1,21),side(i+1,14),side(i,14),kit.road,0x926952);
        if(level)b.quad(side(i,17.6),side(i+1,17.6),side(i+1,17.4),side(i,17.4),kit.clear,0xcbc4a8);
      }
      break;
    }
  }
}
