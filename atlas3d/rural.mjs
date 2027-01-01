import {kit,random} from './finish.mjs';
import {rad} from './projection.mjs';

const wood=0x75614a,timber=0x946d4d,metal=0x716c62,white=0xe0d4b8;
const choose=(rng,arr)=>arr[Math.floor(rng()*arr.length)];

// Low timber housing and the much smaller sheds traced in the village.
// Neither the construction nor the palette enters DEI's game data.
export function cottage(b,[x,z,w0,d0,n,type,,angle=0,bays],level) {
  const rng=random(Math.round(x*57+z*993));
  const shed=type==='L',w=Math.max(w0,d0),d=Math.min(w0,d0);
  const a=rad(angle+(d0>w0?90:0)),step=shed?4.3:5.31,y=b.height(x,z);
  const h=step*n+.88,rise=Math.min(shed?3:6.25,d*(shed?.21:.255));
  const color=shed?choose(rng,[wood,metal,0x897761,0x655847]):
    choose(rng,[0xc8bc9e,0x87908a,0x96a6a4,0xa58968,0xb3a081,0x8e8d70,0xb0a989,0xb99d83]);
  const roof=choose(rng,[0x868887,0x9b827a,0x7d7e7e,0x716859,0x8d6452,0x848786]);
  const frame=choose(rng,[white,0xb1bfb5,0xab9d80,0x718680,white]);
  const base=(u,v)=>b.height(x+Math.cos(a)*u-Math.sin(a)*v,z+Math.sin(a)*u+Math.cos(a)*v)-y;
  const lowest=Math.min(...[-1,1].flatMap(i=>[-1,1].map(j=>base(i*w*.5,j*d*.5))))-.55;
  for(let face=0;face<4;face++){
    const end=face%2===1,theta=a+face*Math.PI*.5,distance=(end?w:d)*.5;
    const span=end?d:w,l=-span*.5,r=-l,cols=Math.max(1,Math.round(span/(shed?8.2:6.55)));
    b.place(x-Math.sin(theta)*distance,z+Math.cos(theta)*distance,theta,y);
    b.wall(l,0,r,0,lowest,.94-lowest,kit.stone,0x7f7364,span/4,1,.42);
    b.wall(l,0,r,0,.92,h-.92,kit.siding,color,span/6,n,.77);
    if(end){
      b.quad([l,h,0],[r,h,0],[0,h+rise,0],[0,h+rise,0],kit.siding,color,span/8,1);
      if(!shed&&level){
        b.wall(-.77,.04,.77,.04,h+.5,1.3,kit.vent,0x473b30);
        b.box(0,h+.25,.13,1.74,.19,.35,frame);
      }
    }
    if(!level)continue;
    for(const dir of [-1,1])b.box(dir*(r-.18),.84,.09,.38,h-.84,.18,frame,kit.steel);
    b.box(0,.84,.09,span,.31,.23,metal);b.box(0,h-.44,.17,span,.39,.38,timber);
    for(let i=0;i<cols;i++)for(let j=0;j<n;j++){
      const u=l+span*(i+.5)/cols;
      if(!j&&!end&&(bays?bays.includes((face===0?1:-1)*(i+1)):face===0&&i===Math.floor(cols*.5))) {
        const half=shed?Math.min(span*.36,2.95):1.24;
        b.wall(u-half,.12,u+half,.12,.92,3.8,shed?kit.garage:kit.door,shed?0x807467:white);
        if(!shed&&level===2){
          for(let k=0;k<3;k++)b.box(u,k*.28-.16,2.25-k*.64,4,.54,1.97,wood,kit.siding);
          b.box(u,4.69,1.47,4.12,.34,3.21,metal,kit.steel,kit.blister,roof,true);
          for(const s of [-1,1]) {
            b.box(u+1.79*s,.42,2.41,.2,4.34,.2,frame);
            b.beam([u+1.79*s,3.3,2.41],[u+.68*s,4.71,2.41],.17,timber);
          }
        }
        continue;
      }
      if(shed||span/cols<3.6)continue;
      const bottom=j*step+2.03,half=Math.min(1.37,span/cols*.26);
      const glass=choose(rng,[0x42413a,0x2a2a27,0x4e524b,0x544e41,0x2f3030]);
      b.wall(u-half-.21,.08,u+half+.21,.08,bottom-.18,3.08,kit.siding,frame);
      b.wall(u-half,.13,u+half,.13,bottom,2.68,kit.paint,glass);
      b.wall(u-.08,.21,u+.08,.21,bottom,2.72,kit.clear,frame);
      b.wall(u-half,.21,u+half,.21,bottom+1.85,.13,kit.clear,frame);
      if(level===2) {
        b.box(u,bottom-.18,.23,half*2+.6,.18,.52,white,kit.worn);
        b.box(u,bottom+2.73,.19,half*2+.8,.23,.38,frame);
        if(rng()<.13)for(let k=0;k<3;k++)
          b.beam([u-half-.26,bottom+k*.91,.33],[u+half+.12,bottom+k*.75+.41,.32],.29,wood);
      }
    }
  }
  b.place(x,z,a,y);
  const left=-w*.5-.51,right=-left;
  for(const s of [-1,1]){
    const v=s*(d*.5+.81);
    b.quad([left,h-.22,v],[right,h-.22,v],[right,h+rise,0],[left,h+rise,0],kit.steel,roof,w/9,d/17);
    b.beam([left,h-.21,v],[right,h-.21,v],.34,metal);
    if(level){
      for(const u of [left,right])b.beam([u,h-.2,v],[u,h+rise,0],.35,timber);
      if(level>1)for(let u=left+4;u<right;u+=4){
        b.beam([u,h-.17,v],[u,h+rise+.09,0],.086,0xaaa9a1);
      }
    }
  }
  b.beam([left,h+rise+.03,0],[right,h+rise+.03,0],.42,metal);
  if(!shed){
    const u=w*.19;
    b.box(u,h,2,1.46,rise+2.4,1.51,0xb68b71,kit.brick);
    b.box(u,h+rise+2.41,2,1.73,.33,1.81,0xa6988a,kit.stone,kit.coal,0x50443d);
    if(level===2&&rng()<.61){
      b.box(-u,h,1,.1,rise+4.4,.1,metal);
      for(let j=0;j<3;j++)b.box(-u,h+rise+4-j*.42,1,1.63+j*.45,.09,.09,metal);
    }
  }
}

export function farm(b,[kind,x,z,w,d,angle=0],level) {
  const t=rad(angle);
  b.place(x,z,t);
  const surface=(u,v)=>b.height(x+Math.cos(t)*u-Math.sin(t)*v,z+Math.sin(t)*u+Math.cos(t)*v)-b.y;
  const rng=random(x*z);
  if(kind==='glasshouse') {
    // Two attached greenhouse bays matching the bright gridded roof.
    for(const dir of [-1,1]) {
      const m=dir*d*.25;
      for(const s of [-1,1]){
        const v=m+s*d*.25;
        b.wall(-w/2,v,w/2,v,-.94,4.96,kit.glasshouse,0xc0bbb0,w/25,1);
        b.quad([-w/2,4,v],[w/2,4,v],[w/2,7,m],[-w/2,7,m],kit.glasshouse,0xd7d9d4,w/23,1.3);
        b.beam([-w/2,4,v],[w/2,4,v],.33,white);
        const u=s*w/2;
        b.wall(u,m-d/4,u,m+d/4,-1,5,kit.glasshouse,0x939a93);
        b.quad([u,4,m+d*.25],[u,4,m-d*.25],[u,7,m],[u,7,m],kit.glass,white);
        if(level)for(let k=0;k<=9;k++){
          const a=w*(k/9-.5);
          b.box(a,-.52,v,.23,4.52,.23,white);
          b.beam([a,4,v],[a,7,m],.22,white);
        }
      }
      b.beam([-w/2,7,m],[w/2,7,m],.39,white);
    }
  } else if(kind==='logs'){
    // Long axis matches the orientation of the stockpile. At street scale
    // use six-sided trunks with visible sawn ends and staggered courses.
    const n=Math.max(2,Math.floor(d/1.82)),r=d/n*.447;
    for(const u of [-w*.31,w*.31])b.box(u,-.76,0,1.52,1.57,d+1.6,wood);
    if(!level){
      b.box(0,.61,0,w,3.8,d,wood,kit.siding,kit.worn);
      return;
    }
    const sides=level===2?7:5,tiers=level===2?3:2;
    for(let j=0;j<tiers;j++)for(let i=0;i<n-j;i++) {
      const v=(i+.5-(n-j)*.5)*d/n,rad=r*(.94+.14*rng());
      const a=-w*.5+rng()*Math.min(3,w*.14),c=w*.5-rng()*Math.min(3,w*.11);
      const h=surface(0,v)+.73+rad+j*1.83*r;
      const bark=choose(rng,[wood,0x44362b,0x574535,0x6a4830,0x785a41]);
      const end=choose(rng,[0xc39872,0xaf8057,0xb38b66,0xbe9065]);
      for(let k=0;k<sides;k++) {
        const point=(x,n)=>[x,h+rad*Math.sin(n*2*Math.PI/sides),v+rad*Math.cos(n*2*Math.PI/sides)];
        const p=point(a,k),q=point(c,k),u=point(c,k+1),t=point(a,k+1);
        b.quad(p,q,u,t,kit.worn,bark,w/13,.3);
        b.quad(p,t,[a,h,v],[a,h,v],kit.slab,end);
        b.quad(u,q,[c,h,v],[c,h,v],kit.slab,end);
      }
    }
  } else {
    const n=Math.max(2,Math.round(d/4.55)),s=d/n;
    for(let i=0;i<n;i++){
      const v=(i+.5-n*.5)*s;
      for(let j=0;j<w;j+=10) {
        const a=j-w/2,c=Math.min(w/2,a+10);
        const vertex=(u,z,h)=>[u,surface(u,z)+h,z];
        const shade=choose(rng,[0x645036,0x6e5640,0x645342,0x755d46]);
        for(const dir of [-1,1]){
          const m=v+dir*s*.5;
          b.quad(vertex(a,m,.19),vertex(c,m,.19),vertex(c,v,.83),vertex(a,v,.83),kit.coal,shade,1,.6);
        }
        if(!level||rng()<.1)continue;
        for(let u=a+.9;u<c;u+=level===2?2:3.74) {
          if(rng()<.11)continue;
          const tint=choose(rng,[0x596040,0x636545,0x77734e,0x545e36]);
          const h=surface(u,v)+.48,s=.63+.59*rng();
          b.cylinder(u,h,v+rng()*.52,s,.31+rng()*.44,tint,level>1?5:4,s*.63,kit.ground);
        }
      }
    }
  }
}
