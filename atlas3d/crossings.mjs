import {kit} from './finish.mjs';

const red=0x9e3828, white=0xe7dec8,steel=0x514b43;
export function buffer(b,[,x,z,angle],level){
  b.place(x,z,angle);
  for(const s of [-1,1]){
    b.beam([-2.7,.45,s*1.25],[0,2,s*1.25],.28,steel);
    b.box(0,.35,s*1.25,.32,1.8,.32,steel);
  }
  b.box(0,1.51,0,.46,.74,4,red);
  if(level)for(const s of [-1,1])b.box(-.25,1.56,s,.05,.6,.77,white);
}

// Axes follow the railway. Skew the panels to match both verges on
// diagonal crossings. A gap on both sides of each steel head leaves a flangeway.
export function crossing(b,[,x,z,width,angle,rail,sides],level){
  const sin=Math.sin(angle-rail),cos=Math.cos(angle-rail);
  const half=(width*.51+(width>5?1.95:.56))/Math.abs(sin);
  b.place(x,z,rail);
  const p=(u,v)=>[u+v*cos/sin,v];
  function mat(a,d,l,r,h,tex,col){
    b.drape(p(a,r),p(d,r),p(d,l),p(a,l),h,tex,col,(d-a)/4,(r-l)/3);
  }
  mat(-half,half,-3.3,3.3,.377,kit.coal,0x423e37);
  const n=level?Math.ceil(half*.56):1;
  for(let i=0;i<n;i++){
    const a=half*(2*i/n-1),d=a+2*half/n-.044;
    for(const [l,r]of [[-3.32,-1.45],[-1.07,1.07],[1.45,3.32]]){
      mat(a,d,l,r,.49,kit.slab,i%3===0?0x8c867c:0x958d80);
    }
    if(level>1)for(const v of [-2.9,2.9])mat(a+.26,a+.43,v-.11,v+.11,.51,kit.steel,steel);
  }
  if(!level||width<=5)return;
  // Paired approach signals face incoming traffic. One pair serves the
  // entire group of parallel tracks, including at a streaming boundary.
  for(const side of sides){
    const dist=(3.6+Math.abs(cos)*(width*.51+2.55))/Math.abs(sin)+2.4;
    const a=angle+(side<0?Math.PI:0);
    b.place(x,z,a);
    b.drape([dist+.7,.04],[dist+1.23,.04],[dist+1.23,-width*.48],[dist+.7,-width*.48],.196,kit.worn,white,1,1);
    const [u,,v]=b.local(dist,0,-width*.51-1.6);
    b.place(u,v,a);
    b.box(0,-.2,0,.32,5.9,.32,steel);
    b.box(0,-.23,0,.76,1.2,.76,0x898273,kit.slab);
    for(const s of [-1,1]){
      b.beam([.17,4.52,-s*1.42],[.17,6.03,s*1.42],.42,red);
      b.beam([.235,4.67,-s*1.14],[.235,5.88,s*1.14],.29,white);
    }
    b.box(.11,3.18,0,.4,1.2,2.38,0x292928);
    for(const s of [-1,1]){
      b.box(.35,3.49,s*.57,.135,.55,.57,0x881e13);
      if(level>1)b.box(.49,4.064,s*.57,.58,.09,.83,steel);
    }
    if(level>1){
      b.box(-1.3,0,-.12,1,1.88,1.15,0x635f55,kit.steel);
      for(let i=0;i<8;i++)b.box(-1.3+Math.sin(.19)*i,1.58+i*.98,-.12,.23,1,.29,i%2?white:red);
    }
  }
}
