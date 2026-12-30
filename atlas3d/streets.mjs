import {kit,random} from './finish.mjs';
import {machine} from './mine.mjs';
import {landmark} from './landmarks.mjs';
import {farm} from './rural.mjs';
import {equipment} from './transport.mjs';
import {rad} from './projection.mjs';

const iron=0x5b5751,concrete=0xb3ada0,wood=0x89664d;
function lamp(b,x,z,side) {
  b.box(x,0,z,.24,11.3,.24,iron);
  b.box(x,-.25,z,.53,2.1,.53,0x867f75);
  b.beam([x,10.8,z],[x,12,z-side*1.62],.19,iron);
  b.box(x,11.79,z-side*1.97,.58,.41,1.56,0xa69d89,kit.steel,kit.paint,concrete,true);
}
export function street(b,[width,x,z,x1,z1,startSkew=0,endSkew=0,gaps=[],phase=0,dirt=0],level) {
  const length=Math.hypot(x1-x,z1-z),theta=Math.atan2(z1-z,x1-x);
  const c=Math.cos(theta),s=Math.sin(theta);
  b.place(x,z,theta);
  // Continuous mitred intersections. Place every corner on the DEM.
  function strip(u,v,left,right,dy,mat,color,repeat) {
    if(v-u<.013)return;
    function pt(a,l) {
      const t=a/length;
      const p=a+l*(startSkew*(1-t)+endSkew*t);
      return [p,l];
    }
    b.drape(pt(u,right),pt(v,right),pt(v,left),pt(u,left),dy,mat,color,repeat);
  }
  const n=Math.max(1,Math.ceil(length/14)),half=width*.51;
  const rng=random(x*713+z*953);
  const pieces=[];
  let first=0;
  for(const [a,d] of gaps) {
    if(first<a)pieces.push([first,Math.min(a,length)]);
    first=Math.max(first,d);
  }
  if(first<length)pieces.push([first,length]);
  for(let i=0;i<n;i++) {
    const u=i*length/n,v=u+length/n;
    if(dirt===2) {
      // Unsealed vehicle apron, with a darker loose shoulder outside the ruts.
      strip(u,v,-half,half,.115,kit.ground,0x776b5e,(v-u)/13);
      if(level)for(const dir of [-1,1]){
        strip(u,v,dir*half*.83,dir*(half+.74),.14,kit.coal,0x796c59,(v-u)/7);
        strip(u,v,dir*half*.48,dir*half*.75,.15,kit.ground,0x938575,(v-u)/6);
        strip(u,v,dir*half*.13,dir*half*.3,.16,kit.ground,0x897c6c,(v-u)/6);
      }
      continue;
    }
    if(dirt) {
      // Unsealed farm paths on r2c6 have two compacted ruts and a dusty
      // verge, not sidewalks, lamps or lane markings.
      strip(u,v,-half,half,.105,kit.ground,0x99816a,(v-u)/6.7);
      if(level)for(const dir of [-1,1]) {
        const axis=dir*width*.248;
        strip(u,v,axis-width*.098,axis+width*.098,.145,kit.slab,0xaa957c,(v-u)/5);
        strip(u,v,dir*half*.9,dir*(half+.52),.139,kit.ground,0x82735a,(v-u)/4);
      }
      continue;
    }
    strip(u,v,-half,half,.117,width<=5?kit.slab:kit.road,width<=5?0x9c9284:0x777574,(v-u)/11);
    if(!level||width<=5)continue;
    for(const dir of [-1,1]) for(const [a,d] of pieces){
      const start=Math.max(a,u),end=Math.min(d,v);
      if(end<=start)continue;
      strip(start,end,dir*(half+.18),dir*(half+2.35),.22,kit.slab,0xaaa090,(end-start)/6.7);
      strip(start,end,dir*(half-.13),dir*(half+.18),.34,kit.stone,0xbfb5a4,(end-start)/3);
      strip(start,end,dir*(half-.56),dir*(half-.11),.154,kit.coal,0x666058,(end-start)/3.2);
      if(level>1)strip(start,end,dir*(half+2.32),dir*(half+2.78),.16,kit.ground,0x776a57,(end-start)/3.7);
    }
  }
  if(dirt||!level||width<8)return;
  for(const [a,d] of pieces) {
    for(let u=Math.max(-phase,Math.floor((phase+a)/10)*10-phase);u<d;u+=10) {
      const part=Math.max(u,a);
      strip(part,Math.min(u+4,d),-.105,.105,.17,kit.worn,rng()<.13?0xa9a191:0xdfd5c1,1);
    }
    if(level>1&&d-a>13){
      for(const mid of [a+2,d-2]) {
        if(width<9||mid<4||mid>length-4||rng()<.34)continue;
        for(let l=-half+.84;l<half-.28;l+=1.02)
          strip(mid-1.6,mid+1.6,l,l+.52,.16,kit.worn,rng()<.23?0xc2b7a3:0xddd2bb,1);
      }
      if(rng()<.58){
        const mid=a+3+rng()*(d-a-6),v=(rng()-.5)*width*.59;
        strip(mid-1.57,mid+1.16,v-1.06,v+1.67,.147,kit.coal,0x897d70,1);
      }
    }
  }
  if(level>1)for(let u=22-phase%48;u<length;u+=48) {
    if(u<0||!pieces.some(([a,d])=>u>=a+.4&&u<=d-.4))continue;
    const dir=(Math.round(u+phase)%3)?1:-1;
    const dz=dir*(half+.89);
    b.place(x+c*u-s*dz,z+s*u+c*dz,theta);
    lamp(b,0,0,dir);
    if(rng()<.28) {
      b.cylinder(0,.122,-dir*2.35,.76,.072,0x413b36,10,.76,kit.coal,0x55514b);
      b.cylinder(0,.193,-dir*2.35,.6,.072,0x423e37,10,.6,kit.coal,0x392e24);
    }
  }
}
function vehicle(b,bus,seed) {
  const paint=[0x8c806f,0x707877,0x925c45,0xb3a99a,0x525b50,0x6a483d][seed%6];
  const l=bus?17:7.45,d=bus?4.1:3.0;
  b.box(0,.27,0,l*.96,.58,d*.92,0x292925);
  b.box(0,.78,0,l,bus?1.87:.87,d,paint,kit.worn);
  if(bus) {
    b.box(0,2.65,0,l-.2,1.78,d-.23,0xa09a8f,kit.glass);
    b.box(0,4.39,0,l+.12,.33,d,concrete,kit.blister);
    b.box(-3,4.71,0,2.5,.25,1.8,iron,kit.vent);
    return;
  }
  b.box(-.25,1.58,0,l*.62,.84,d*.9,0x374242,kit.paint,kit.blister,paint);
  b.box(-.35,2.34,0,l*.58,.22,d*.88,paint,kit.worn);
  for(const s of [-1,1]){
    b.box(.2,1.48,s*d*.459,.15,.98,.12,paint);
    for(const x of [-2.49,2.48]){
      b.box(x,.12,s*d*.487,1.36,1.15,.32,0x242323);
      b.box(x,.38,s*d*.542,.63,.66,.08,0x85827b);
    }
    b.box(l/2,1.04,s*.88,.12,.32,.6,0xcac0ad);
  }
}
function bench(b,x,z,angle) {
  b.place(x,z,angle);
  for(let k=0;k<3;k++)b.box(0,1,k*.3,3.8,.14,.24,wood);
  for(const s of [-1,1])b.box(s*1.52,-.1,.29,.17,1.15,.71,iron);
  b.box(0,1.31,-.02,3.8,.5,.13,wood);
}
function reservoir(b,r,h,level) {
  const segments=r>=15?42:16;
  b.cylinder(0,-1.7,0,r+.52,2.7,0x787468,segments,r+.52,kit.slab,0x9d9587);
  b.cylinder(0,.82,0,r,h,0xc1bcb6,segments,r,kit.worn,0xaaa79c);
  b.cylinder(0,.79+h,0,r+.25,.4,iron,segments,r+.25,kit.steel,0x8e8879);
  b.cylinder(0,h+1.18,0,r,.63,0xb4afa8,segments,r*.18,kit.steel,0xbab3a4);
  if(!level)return;
  for(let i=3;i<h;i+=3.8) b.cylinder(0,i,0,r+.13,.19,0x65625b,segments);
  b.cylinder(0,h+1.82,0,.79,.43,0x6a6259,10);
  b.cylinder(0,h+1.85,r*.42,.23,1.35,iron,8);
  if(level>1) {
    for(const dir of [-1,1])b.box(dir*.59,1,r+.42,.12,h+2,.16,iron);
    for(let i=1.5;i<h+3;i+=.65)b.box(0,i,r+.42,1.31,.1,.11,iron);
    b.box(0,h+1.21,r-.75,2,.15,2.7,iron);
    for(let i=0;i<segments;i++) {
      const k=r-.21;
      const point=(a,y)=>[k*Math.cos(a*6.2832/segments),h+y,k*Math.sin(a*6.2832/segments)];
      b.beam(point(i,1.18),point(i,2.67),.081,iron);
      b.beam(point(i,2.67),point(i+1,2.67),.097,iron);
    }
  }
}
function linear(b,kind,x,z,len,angle,width,level) {
  const c=Math.cos(angle),s=Math.sin(angle);
  const height=t=>b.height(x+c*t,z+s*t);
  const n=Math.max(1,Math.ceil(len/13));
  b.place(x,z,angle,0);
  const start=-len/2,end=len/2;
  for(let j=0;j<n;j++){
    const a=start+len*j/n,d=start+len*(j+1)/n,u=height(a),v=height(d);
    const slab=(left,right,h,tex,col,rep=3)=>{
      b.drape([a,right],[d,right],[d,left],[a,left],h,tex,col,rep,1);
    };
    if(kind==='beam'){
      // Elevated span. The open space below the deck is visible at oblique angles.
      const k=width/2;
      for(const dir of [-1,1]) {
        const q=k*dir;
        b.quad([a,u+1,q],[d,v+1,q],[d,v+2.35,q],[a,u+2.35,q],kit.worn,0x776b5a,3,1,.6);
        if(level){
          b.box(a,u+2.4,q,.22,1.58,.22,iron);
          b.beam([a,u+3.99,q],[d,v+3.99,q],.15,iron);
          b.beam([a,u+2.72,q],[d,v+2.72,q],.12,iron);
        }
      }
      b.quad([a,u+2.35,k],[d,v+2.35,k],[d,v+2.35,-k],[a,u+2.35,-k],kit.slab,0xaca396,2,1);
      if(!j){
        b.box(a,u-1,0,2.1,2.45,width+.4,0x756d62,kit.stone);
        b.box(a,u+1.25,0,2.75,.65,width+.93,concrete,kit.slab);
      }
    }else if(kind==='quay'||kind==='jetty'||kind==='wall'||kind==='levee') {
      const h=kind==='wall'?(width||2.45):kind==='jetty'?2.8:kind==='levee'?4:1.04;
      const k=kind==='wall'?.31:(width||3.1)/2;
      for(const dir of [-1,1]) {
        const q=k*dir;
        b.quad([a,u-1.6,q],[d,v-1.6,q],[d,v+h,q],[a,u+h,q],kit.worn,0x887f73,2,1.1,.54);
        if(level>0&&kind!=='wall')b.beam([a,u+h,q],[d,v+h,q],.33,0xb9afa0);
        if(level===2&&kind!=='wall'&&k>2) {
          b.box(a,u+h,q,.17,1.52,.17,iron);
          b.beam([a,u+h+1.52,q],[d,v+h+1.52,q],.13,iron);
        }
      }
      slab(-k,k,h,kit.slab,concrete,2);
    }else if(kind==='conduit'||kind==='pipe'){
      const h=width||2.55;
      const support=height(a+.44);
      b.box(a+.44,support-.31,0,1.2,h-.31,2.5,0x8d8376,kit.stone);
      for(const side of [-.57,.57]){
        b.beam([a,u+h,side],[d,v+h,side],.93,0x999385,kit.steel);
        b.box(a+.44,support+h,side,.44,1.15,1.15,0x5c5148,kit.worn);
      }
    }else if(kind==='fence') {
      const h=width||2.6;
      b.box(a,u-.31,0,.25,h+.6,.25,iron);
      b.quad([a,u-.4,0],[d,v-.4,0],[d,v+h,0],[a,u+h,0],kit.steel,0x8b877b,3,1,.71);
      b.beam([a,u+h,0],[d,v+h,0],.195,0x544d42);
    }else if(kind==='rail') {
      const gauge=(width||2.6)*.5;
      slab(-gauge-1.91,gauge+1.91,.145,kit.coal,0x84786b);
      if(level>1){
        const count=Math.ceil((d-a)/1.23);
        for(let i=0;i<count;i++) {
          const t=a+i*(d-a)/count;
          b.box(t,height(t)+.078,0,.53,.27,gauge*2+1.7,0x554937,kit.worn);
        }
      }
      for(const q of [-gauge,gauge]) {
        b.beam([a,u+.41,q],[d,v+.41,q],.252,0x49382f,kit.worn);
        if(level)b.beam([a,u+.56,q],[d,v+.56,q],.14,0xb7ad9b);
      }
    }
  }
}
export function prop(b,data,level) {
  const [kind,x,z,w,d]=data;
  b.place(x,z);
  if(['ward','canvas','barge','wagon','engine','plane','wreck','tent','runway','crate','crane','track'].includes(kind))return equipment(b,data,level);
  if(['beds','glasshouse','logs'].includes(kind))return farm(b,data,level);
  if(kind==='haul'||kind==='excavator')return machine(b,data,level);
  if(['dam','mast','dish','aerial','switchyard'].includes(kind))return landmark(b,data,level);
  if(kind==='tank')return reservoir(b,w,d,level);
  if(['wall','quay','jetty','pipe','conduit','levee','fence','rail','beam'].includes(kind))
    return linear(b,kind,x,z,w,d,data[5],level);
  if(kind==='court'){
    b.floor(0,.36,0,w,d,kit.court,0x9c988b);
    for(const dir of [-1,1]){
      b.box(dir*(w*.44),.3,0,.32,5.4,.32,iron);
      b.box(dir*(w*.44),4.97,0,.19,2.6,4.3,concrete);
      for(let j=0;j<=6;j++) {
        b.box(dir*w/2,0,j*d/6-d/2,.12,4,.12,iron);
        b.box(j*w/6-w/2,0,dir*d/2,.12,4,.12,iron);
      }
      b.box(dir*w/2,4,0,.11,.08,d,iron);
      b.box(0,4,dir*d/2,w,.08,.11,iron);
    }
  } else if (kind==='pool') {
    b.box(0,-.3,0,w,.83,d,0xc7c0ad,kit.stone,kit.slab,0x799191);
    for(const dir of [-1,1]) {
      b.box(0,.1,dir*d/2,w+2,1.1,1.1,concrete);
      b.box(dir*w/2,.1,0,1.1,1.1,d,concrete);
    }
  } else if (kind==='fountain'){
    b.cylinder(0,-.47,0,w,1.11,concrete,32,w,kit.stone,0xbab2a7);
    b.cylinder(0,.64,0,w*.91,.15,iron,32,w*.91,kit.stone,0x878478);
    b.cylinder(0,.79,0,w*.56,.83,concrete,24);
    b.cylinder(0,1.62,0,w*.44,.2,0x7d8175,24);
    b.cylinder(0,1.82,0,1.9,1.68,0x665c4d,12,1.32);
    b.cylinder(0,3.49,0,1.8,.51,iron,16,2.3);
    if(level>0)for(let i=0;i<6;i++) {
      const a=i/6*Math.PI*2+.32;
      bench(b,x+Math.sin(a)*16,z+Math.cos(a)*16,Math.PI-a);
    }
  } else if(kind==='substation') {
    for(let i=0;i<5;i++)for(let j=0;j<3;j++){
      const x=j*22-22,z=i*24-48;
      b.cylinder(x,0,z,4.3,4.3,0xbbbbb2,12);
      b.cylinder(x,4.3,z,3.6,.41,iron,12);
      if(level)b.cylinder(x,4.69,z,1.3,1.9,tinColor,8);
    }
    for(const sign of [-1,1]){
      b.box(0,.3,sign*d/2,w,2,.54,iron);
      b.box(sign*w/2,.3,0,.54,2,d,iron);
    }
  } else if(kind==='chimney') {
    for(let j=0;j<6;j++)b.cylinder(0,j*7,0,w-j*.5,7,j%2?0xc1b599:0x9c5944,18,w-(j+1)*.5,kit.brick);
    b.cylinder(0,41.8,0,w*.53,.46,iron,18,w*.53,kit.worn,0x151514);
  } else if(kind==='impact'){
    b.cylinder(0,.11,0,w,.49,0x4b4037,13,w*.53,kit.coal,0x292523);
    const rng=random(x*z);
    for(let j=0;j<35;j++) {
      const a=rng()*Math.PI*2,v=w*(.59+rng()*.42);
      b.box(Math.sin(a)*v,0,Math.cos(a)*v,1+rng()*2,rng()*2,1+rng()*2,0x7e7567,kit.coal);
    }
  } else if(level>0&&(kind==='car'||kind==='bus')){
    b.place(x,z,rad(w));
    vehicle(b,kind==='bus',Math.abs(Math.round(x*13+z*79)));
  }
}
const tinColor=0xaca8a1;
