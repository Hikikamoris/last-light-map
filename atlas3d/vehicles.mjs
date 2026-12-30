import {kit} from './finish.mjs';
import {rad} from './projection.mjs';

const rubber=0x25231f, glass=0x38413f, chrome=0xb6aea1, shadow=0x393631,steel=0x605b56;

// Axle is horizontal and the top of each tire is behind the wheel arch.
function wheels(b,axles,d,r,detail,burnt) {
  for(const s of [-1,1])for(const x of axles) {
    const z=d*s,hub=z+.026*s,edge=z-.33*s,n=detail?10:6;
    const at=(i,k,v)=>[x+Math.cos(i*Math.PI*2/n)*r*k,.92*r+Math.sin(i*Math.PI*2/n)*r*k,v];
    for(let i=0;i<n;i++) {
      const a=at(i,1,z),c=at(i+1,1,z);
      b.quad(a,c,at(i+1,1,edge),at(i,1,edge),kit.paint,rubber);
      b.quad(c,a,[x,r,z],[x,r,z],kit.paint,rubber);
      if(detail)b.quad(at(i,.53,hub),at(i+1,.53,hub),[x,r,hub],[x,r,hub],kit.paint,burnt?steel:0x958f83);
    }
  }
}

function bus(b,paint,detail) {
  const d=1.94;
  b.box(0,.27,0,16.9,.65,3.55,0x211f1d);
  b.box(0,.78,0,17.2,1.52,3.87,paint,kit.worn);
  b.box(0,2.24,0,17.11,1.89,3.84,glass);
  b.box(0,4.07,0,17.22,.19,3.91,0x9d9587,kit.worn);
  b.box(0,4.22,0,16.9,.21,3.62,0xa09f92,kit.worn,kit.blister);
  b.box(-3.8,4.42,0,2.5,.18,1.8,steel,kit.vent);
  wheels(b,[-5.7,5.08],2.01,.88,detail,false);
  if(!detail)return;
  for(const s of [-1,1]){
    for(let j=0;j<=7;j++)b.box(-8.46+j*2.412,2.21,s*d,.098,1.88,.085,0xbfb49a);
    b.box(0,3.54,s*d,17,.08,.08,steel);
    b.box(0,1.84,s*d,17.2,.23,.09,0x886141);
    b.box(8.59*s,2.29,0,.12,1.82,.11,0x53463c);
    b.box(8.59*s,.79,0,.27,.39,3.97,steel);
    b.box(8.61,1.3,s*1.52,.17,.42,.55,0xdac99b);
    b.box(-8.61,1.3,s*1.52,.17,.33,.41,0x923927);
  }
  for(const x of [-6.6,1.2,6.9])b.wall(x-1,2.04,x+1,2.04,.68,3.24,kit.metalDoor,chrome);
  b.box(8.6,1.37,0,.13,.69,1.78,steel,kit.vent);
  b.box(2.6,4.45,0,1.35,.1,1.41,steel,kit.worn);
}

export function vehicle(b,[kind,x,z,w,d,a],level) {
  const burnt=kind==='shell',seed=Math.abs(Math.round(x*13+z*79));
  const paint=burnt?[0x704c37,0x776451,0x56493f][seed%3]:
    [0x94897b,0x63767b,0x8c5847,0xb9ac9c,0x535f53,0x755145,0xaeaaa2,0x655754][seed%8];
  b.place(x,z,rad(burnt?a:w));
  if(!level&&!burnt)return;
  const detail=level===2;
  if(kind==='bus')return bus(b,seed%2?0xa89875:0x9f9e89,detail);
  // Fixed screen-independent scale. The scorched footprint is wider than
  // the vehicle itself. Keep both in the same proportions as adjacent lanes.
  const length=burnt?Math.max(8,Math.min(w*.61,10.32)):7.38+.26*(seed%4);
  const half=length/2,k=burnt?1.84:1.55,h=burnt?1.56:1.63;
  const rear=-half+.11,nose=half-.16,lining=burnt?kit.coal:kit.worn;
  const back=seed%5===0&&!burnt;
  b.box(0,.29,0,length-.21,.57,k*1.78,0x2d2925,kit.paint);
  b.box(0,.71,0,length-.13,.83,2*k,paint,lining,lining,burnt?rubber:paint);
  b.box(-.07,1.48,0,length-.34,h-1.42,k*1.93,paint,lining);
  wheels(b,[-half*.628,half*.621],k+.05,burnt?.588:.57,detail,burnt);
  const bar=burnt?0x725743:paint,top=burnt?2.54:2.61;
  const A=back?-.93*half:-.68*half,B=half*.53,U=back?-.82*half:-.42*half,V=half*.26;
  const low=(x,s)=>[x,h,s*k*.946],high=(x,s)=>[x,top,s*k*.8];
  for(const s of [-1,1]) {
    if(!burnt)b.quad(low(A,s),low(B,s),high(V,s),high(U,s),kit.paint,glass);
    if(detail||burnt) {
      b.beam(low(A,s),high(U,s),.155,bar);b.beam(low(B,s),high(V,s),.114,bar);
      b.beam(low(-.32,s),high(-.4,s),.126,steel);
      b.beam(high(U,s),high(V,s),.14,bar);
      b.box(0,1.24,k*s,length-.31,.092,.057,burnt?rubber:steel);
      b.box(-.32,.81,k*s,.049,.79,.07,steel);
      b.box(.02,1.42,k*s,.39,.066,.082,chrome);
      if(!burnt)b.box(B-.32,1.65,k*s*1.09,.27,.19,.41,paint);
      b.box(s*half,.59,0,.24,.31,k*1.92,burnt?shadow:steel);
      b.box(nose+.08,1.25,s*k*.7,.21,.21,.69,burnt?rubber:0xe9d9a8);
      b.box(rear-.07,1.22,s*k*.73,.24,.22,.59,burnt?shadow:0x8e3831);
    }
  }
  if(!burnt){
    b.quad(low(B,1),low(B,-1),high(V,-1),high(V,1),kit.paint,0x495153);
    b.quad(low(A,-1),low(A,1),high(U,1),high(U,-1),kit.paint,glass);
    b.quad(high(U,1),high(V,1),high(V,-1),high(U,-1),kit.worn,paint);
  } else {
    b.box(-.46,1.53,0,length*.53,.23,k*1.76,0x302b26,kit.coal);
    b.box(-.6,1.85,0,.36,.51,k*1.48,steel,kit.coal);
    b.beam(high(U,1),high(U,-1),.17,0x685846);
    b.beam(high(V,1),[V*.85,top-.24,-k*.68],.16,0x51453c);
    b.quad([B,h,1.43],[nose,2.24,1.29],[nose,2.02,-1.23],[B,h,-1.43],kit.blister,paint);
    b.beam([.38,h,k],[1.84,h*.88,k*1.71],.20,paint);
    b.quad([.38,h,k],[1.84,h*.88,k*1.71],[1.72,.44,k*1.56],[.38,.66,k],kit.coal,paint);
  }
  if(detail){
    b.box(half-.054,1.13,0,.081,.39,1.06,steel,kit.vent);
    if(!burnt)b.box(-half,.91,0,.123,.23,.82,0xb9b4a1);
  }
}
