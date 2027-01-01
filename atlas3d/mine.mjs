import {kit,random} from './finish.mjs';
import {rad} from './projection.mjs';

const yellow=0xc38c3e, steel=0x938776, rubber=0x302c28,iron=0x56493a,windowTint=0x3e4646;
function haul(b,w,d,level) {
  const size=Math.max(2.7,d*.18);
  b.box(0,1.1,0,w-1,size*.84,d*.66,iron,kit.steel);
  const x=w*.31,y=size*1.93;
  for(const s of [-1,1]) {
    for(const k of [-.35,-.127,.31]){
      b.box(k*w,-.08,s*d*.413,size*1.78,size*1.84,d*.2,rubber,kit.coal);
      if(level)b.box(k*w-.1,size*.41,s*d*.508,size*.85,size*.91,d*.032,steel);
    }
    b.box(-w*.143,y-.38,s*d*.465,w*.724,4.35,.61,steel,kit.worn);
    if(level>1)for(let k=0;k<8;k++)b.box(-w*.47+k*w*.09,y-2.7,s*d*.471,.34,4.9,.45,iron,kit.steel);
  }
  b.box(-w*.142,y-3.1,0,w*.71,3.8,d*.926,iron,kit.steel,kit.coal,0x423930);
  b.box(-w*.49,y-.6,0,.58,4.51,d*.96,steel,kit.worn);
  b.box(w*.2,y-.6,0,.81,4.71,d*.99,steel);
  b.box(x,y*.52,0,w*.31,y*.54,d*.93,yellow,kit.worn);
  b.box(x,y,0,w*.26,3.43,d*.88,windowTint,kit.paint,kit.steel,steel);
  b.box(x,y+3.42,0,w*.296,.8,d*.92,yellow,kit.blister);
  b.box(w*.477,y*.52,0,.55,2.4,d*.54,iron,kit.vent);
  for(const s of [-1,1])b.box(w*.48,y*.74,s*d*.345,.62,.65,1.2,0xe5ca9d);
}
function excavator(b,level) {
  for(const dir of [-1,1]){
    b.box(0,-.8,dir*8.6,32,5.9,5.7,rubber,kit.vent,kit.coal);
    if(level)for(let k=-15;k<15;k+=1.46)b.box(k,4.78,dir*8.6,1.21,.49,6.1,iron);
  }
  b.cylinder(-1,4,0,9.7,3.5,iron,16);
  b.box(-4,7,0,29,6.5,19,yellow,kit.worn,kit.blister,steel);
  b.box(-9,13,0,14,2.1,14,iron,kit.vent,kit.vent);
  b.box(5,13,6.5,9,7.3,6.4,windowTint,kit.glass,kit.steel,yellow);
  b.box(5,20,6.5,9.6,.65,6.83,yellow,kit.worn);
  const arm=[[5,11,0],[22,31,0],[50,29,0],[65,6,0]];
  for(let i=1;i<arm.length;i++) {
    b.beam(arm[i-1],arm[i],i===3?3.15:4.3,yellow,kit.worn);
    if(level) {
      for(const s of [-1,1]) {
        const [u,h]=arm[i-1],[x,y]=arm[i];
        b.box(x,y-.88,s*2.35,1.89,1.83,.77,iron);
        b.beam([u,h-3,s*2.66],[x,y,s*2.66],.7,steel);
        b.beam([u,h-3,s*2.66],[(x+u)/2,(y+h)/2-1.6,s*2.66],1.23,rubber);
      }
    }
  }
  b.box(65,0,0,7.2,7.5,12,iron,kit.worn);
  b.box(59,.35,0,6.32,.82,12,steel);
  for(let z=-5;z<=5;z+=2)b.box(55,.34,z,3.4,.74,.96,iron);
}
// Broken rock at the bucket, fixed to the sampled bench rather than
// the machine pivot. The large heaps survive the low-detail pass.
function spoil(b,x,z,a,level){
  const rand=random((x*313+z*79)|0);
  const c=Math.cos(rad(a)),s=Math.sin(rad(a));
  for(let i=0;i<(level?65:9);i++){
    const u=69+rand()*22,v=(rand()-.5)*53;
    const px=x+u*c-v*s,pz=z+u*s+v*c;
    const r=i<9?7+rand()*8:1+rand()*4,h=r*(.45+rand()*.45);
    const color=[0x554b41,0x483e37,0x665c50,0x3c3937,0x766858][Math.floor(rand()*5)];
    b.place(px,pz,rand()*6.28);
    const ring=[];
    for(let k=0;k<6;k++){
      const angle=Math.PI*k/3;
      const X=Math.cos(angle)*r*(.8+rand()*.35),Z=Math.sin(angle)*r*(.8+rand()*.35);
      ring.push([[X,-r*.42,Z],[X*.32,h*(.65+rand()*.35),Z*.32]]);
    }
    for(let k=0;k<6;k++){
      const [m,n]=ring[k],[p,q]=ring[(k+1)%6];
      b.quad(p,m,n,q,kit.coal,color,1,1,.48);
      b.quad(q,n,[0,h,0],[0,h,0],kit.ground,color);
    }
  }
}
export function machine(b,[kind,x,z,w,d,a],level) {
  b.place(x,z,rad(a));
  if(kind==='haul')haul(b,w,d,level);
  else {
    excavator(b,level);
    spoil(b,x,z,a,level);
  }
}
