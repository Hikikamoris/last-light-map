import {kit} from './finish.mjs';

// End elevations are sampled independently of orientation. All pieces of
// the same span share the deck grade instead of following the river bed.
export function bridge(b,[,x,z,length,angle,width,first,last],level){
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
  for(let k=0;k<n;k++){
    const i=k/n,j=(k+1)/n,u=a+length*i,v=a+length*j;
    slab(i,j,-half,half,0,kit.road,0x73706a);
    if(width>=8&&k%2===0&&!(first&&k===0)&&!(last&&k===n-1))slab(i,i+.68/n,-.104,.104,.035,kit.worn,0xe6dcc8);
    for(const dir of [-1,1]){
      const q=dir*(edge-.17);
      slab(i,j,dir*half,dir*edge,.21,kit.slab,0xafa697);
      b.quad([u,h(i)-1.21,q],[v,h(j)-1.21,q],[v,h(j)+.21,q],[u,h(i)+.21,q],kit.worn,0x837d71,1,1,.58);
      if(!level)continue;
      slab(i,j,dir*(half-.44),dir*(half-.27),.035,kit.worn,0xdbcdb1);
      const girder=(side,y,size,col)=>b.beam([u,h(i)+y,side],[v,h(j)+y,side],size,col);
      girder(dir*half,.18,.28,0xc3bca9);
      girder(q,-.99,.43,0x534e48);
      for(const y of [.57,1.14,1.83])girder(q,y,.135,0x565854);
      for(const t of k===n-1?[i,j]:[i])
        b.box(a+t*length,h(t)+.18,q,.19,1.71,.19,0x595b56);
      if(level===2)for(let l=1;l<6;l++){
        const t=i+l/(6*n);
        b.box(a+t*length,h(t)+.54,q,.073,1.3,.073,0x666762);
      }
    }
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
