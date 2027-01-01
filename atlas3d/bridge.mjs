import {kit} from './finish.mjs';

// End elevations are sampled independently of orientation. All pieces of
// the same span share the deck grade instead of following the river bed.
export function bridge(b,[,x,z,length,angle,width,first,last,landings=[]],level){
  b.place(x,z,angle,0);
  const a=-length/2,d=-a;
  const ground=u=>b.height(x+Math.cos(angle)*u,z+Math.sin(angle)*u);
  const rise=width<8?1.7:2.1,half=width*.51,edge=half+(width<7?1.45:2.35);
  const h=t=>{
    const f=Math.min(1,first?length*t/23:1,last?length*(1-t)/23:1);
    return ground(a)*(1-t)+ground(d)*t+.165+rise*f*f*(3-2*f);
  };
  const slab=(i,j,p,q,y,mat,color,rep=1)=>{
    const at=(t,v)=>[a+t*length,h(t)+y,v];
    b.quad(at(i,q),at(j,q),at(j,p),at(i,p),mat,color,rep);
  };
  const n=Math.ceil(length/5);
  // Cut the outside parapet at the exact sides of each transverse walk.
  // The head of the ramp shares both vertices with the raised sidewalk.
  const cuts=Array.from({length:n+1},(_,i)=>i/n);
  for(const [at] of landings)for(const step of [-1.55,1.55])cuts.push((at+step)/length);
  cuts.sort((i,j)=>i-j);
  for(let k=0;k<cuts.length-1;k++){
    const i=cuts[k],j=cuts[k+1],u=a+length*i,v=a+length*j;
    if(v-u<.0001)continue;
    slab(i,j,-half,half,0,kit.road,0x73706a);
    for(const dir of [-1,1]){
      const q=dir*(edge-.17);
      slab(i,j,dir*half,dir*edge,.21,kit.slab,0xafa697);
      b.quad([u,h(i)-1.21,q],[v,h(j)-1.21,q],[v,h(j)+.21,q],[u,h(i)+.21,q],kit.worn,0x837d71,1,1,.58);
      if(!level)continue;
      slab(i,j,dir*(half-.44),dir*(half-.27),.035,kit.worn,0xdbcdb1);
      const girder=(side,y,size,col)=>b.beam([u,h(i)+y,side],[v,h(j)+y,side],size,col);
      girder(dir*half,.18,.28,0xc3bca9);
      girder(q,-.99,.43,0x534e48);
      if(landings.some(([at,side])=>side===dir&&Math.abs((i+j)*length/2-at)<1.55))continue;
      for(const y of [.57,1.14,1.83])girder(q,y,.135,0x565854);
      for(const t of k===cuts.length-2?[i,j]:[i])
        b.box(a+t*length,h(t)+.18,q,.19,1.71,.19,0x595b56);
      if(level===2)for(let l=1;l<Math.ceil(v-u);l++){
        const t=i+l*(j-i)/Math.ceil(v-u);
        b.box(a+t*length,h(t)+.54,q,.073,1.3,.073,0x666762);
      }
    }
  }
  if(width>=8)for(let k=first?2:0;k<n-(last?1:0);k+=2){
    const from=k/n,to=(k+.68)/n,points=[from,...cuts.filter(t=>t>from&&t<to),to];
    for(let i=1;i<points.length;i++)slab(points[i-1],points[i],-.104,.104,.035,kit.worn,0xe6dcc8);
  }
  for(const [at,dir,reach] of landings){
    const corners=[];
    for(const side of [-1,1]){
      const u=a+at+side*1.55,v=dir*reach;
      const [px,,pz]=b.local(u,0,v);
      const head=[u,h((u-a)/length)+.21,dir*edge],toe=[u,b.height(px,pz)+.32,v];
      corners.push(head,toe);
      const shift=([x,y,z],dy)=>[x,y+dy,z];
      b.quad(shift(head,-1.7),shift(toe,-1.7),toe,head,kit.worn,0x918a7d);
      if(level){
        b.beam(head,toe,.14,0xbfb5a4);
        for(const y of [.85,1.56])b.beam(shift(head,y),shift(toe,y),.105,0x55544d);
        for(const p of [head,toe])b.beam(p,shift(p,1.62),.135,0x55544d);
      }
    }
    const [p,q,r,s]=corners;
    b.quad(p,q,s,r,kit.slab,0xb2a693,2,1);
  }
  for(const t of [0,.5,1]){
    if(t===0&&!first||t===1&&!last)continue;
    const u=a+t*length,y=h(t);
    if(t===.5){
      const base=Math.min(ground(u)-3,y-6);
      for(const s of [-1,1])b.cylinder(u,base,half*.62*s,.99,y-1.42-base,0x837f72,10,1.35,kit.stone);
      b.box(u,y-1.95,0,3.8,1.1,edge*2,0x928d7c,kit.stone);
    }else{
      b.box(u,y-3,0,1.4,2.95,edge*2,0x918a7d,kit.stone);
      b.box(u,y-.03,0,.24,.07,half*2,0x41403a,kit.steel);
      for(const s of [-1,1])b.box(u,y,s*(edge-.18),.68,1.96,.68,0xafa48d,kit.stone);
    }
  }
}

// A static, open double-leaf crossing at the harbour mouth. The alignment
// follows the quay, with both pivots on land and no mid-channel supports.
export function bascule(b,[,x,z,w,d,angle],level){
  b.place(x,z,angle*Math.PI/180,0);
  const girder=0x465453,paint=0xbeb394,steel=0x65706d;
  for(const s of [-1,1]){
    const [px,,pz]=b.local(0,0,s*30);
    const y=b.height(px,pz)+.8;
    b.box(0,y-6,s*30,14,6,6,0x948b7d,kit.slab);
    b.floor(0,y+.024,s*31.5,8,3,kit.road,0x73706a);
    // Tie the hinge to the existing road on each bank.
    const bank=s*(d/2-2);
    const road=u=>{
      const [a,,bZ]=b.local(u,0,bank);
      return [u,b.height(a,bZ)+.19,bank];
    };
    b.quad([-4,y+.025,s*33],[4,y+.025,s*33],road(4),road(-4),kit.road,0x73706a);
    for(const dir of [-1,1]){
      const u=dir*w*.235;
      b.beam([u,y,s*33],road(u),.31,paint);
    }
    const point=(u,t,h=0)=>[u,y+t*.974+h*.225,s*(30-t*.225+h*.974)];
    for(let i=0;i<6;i++){
      const a=i*5,c=a+5;
      b.quad(point(-4,a),point(4,a),point(4,c),point(-4,c),kit.road,0x686661);
      b.beam(point(-4.4,a,-.52),point(4.4,a,-.52),.52,girder);
      if(level)b.quad(point(-.1,a,.04),point(.1,a,.04),point(.1,a+2.6,.04),point(-.1,a+2.6,.04),kit.paint,paint);
    }
    for(const dir of [-1,1]){
      const u=dir*4.25;
      b.beam(point(u,0,-.55),point(u,30,-.55),1.08,girder,kit.steel);
      b.beam(point(u,0,1.52),point(u,30,1.52),.21,steel);
      b.box(dir*5.47,y,s*30,2.1,2.47,4.27,steel,kit.steel);
      b.beam([dir*5.47,y+2,s*31],point(u,11,-.62),.59,0x8e7970);
      if(level)for(let k=0;k<=30;k+=3)b.beam(point(u,k),point(u,k,1.52),.15,steel);
    }
    for(let i=0;i<10;i++)b.box(i-4.5,y+1.15,s*33,1,.48,.21,i%2?0xa63321:0xe8dec4);
    for(const u of [-5,5])b.box(u,y-.8,s*33,.27,2.56,.27,girder);
  }
}
