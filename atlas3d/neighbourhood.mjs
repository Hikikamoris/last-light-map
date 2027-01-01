import {kit,random} from './finish.mjs';

const iron=0x494941,cream=0xe6decb,red=0x9b4533,blue=0x54747c,ochre=0xc89949;
function sign(b,index,x,y,z,w,h){
  b.box(x,y,z,w+.25,h+.2,.32,iron);
  b.wall(x-w/2,z+.19,x+w/2,z+.19,y+.09,h,kit.signs,0xffffff);
  const v=1-(index+1)*.25;
  b.uv.splice(-8,8,0,v+.004,1,v+.004,1,v+.246,0,v+.246);
}
function glazing(b,x,y,z,w,h,n){
  b.wall(x-w/2,z,x+w/2,z,y,h,kit.glass,0xd1d6d1,n/3);
  for(let i=0;i<=n;i++)b.box(x-w/2+w*i/n,y,z+.04,.14,h,.11,cream);
  b.box(x-w/2+w/2,y+h*.78,z+.09,w,.13,.11,cream);
}
function market(b,i,level){
  const color=i?0xad3f32:0x436a4d,trim=i?0x9b3327:0x547b46;
  b.box(0,-2,-3.2,37,11,20,0xb6ab95,kit.siding,kit.felt,0x948e83);
  b.box(0,.1,6.85,37,.92,.35,0x776659,kit.brick);
  b.box(0,6.25,-3.2,37.42,2.7,20.44,color,kit.steel,kit.felt,0xbab5a8);
  b.floor(0,9.02,-3.2,36.4,19.5,kit.felt,0x847e76,4,3);
  if(!level)return;
  for(const s of [-1,1]){
    glazing(b,s*11,1.12,6.9,13,4.85,6);
    b.box(s*18.2,.15,6.94,.69,6.42,.51,trim);
    b.box(s*18.2,8.85,-3.2,.62,.56,20.5,cream,kit.steel);
    b.box(0,8.86,s*10-3.2,36,.55,.49,cream,kit.steel);
    for(let k=0;k<3;k++){
      b.box(s*(6+k*2.7),9.03,-6.8,2.2,1.51,2.2,0x9a9688,kit.steel,kit.vent,0xbbbab2);
      b.cylinder(s*(6+k*2.7),10.55,-6.8,.82,.16,iron,10);
    }
    b.box(s*3.59,.23,8.19,.31,5.79,3.8,cream);
    b.box(s*15,.57,9.33,.24,2.35,.24,iron);
  }
  b.box(0,0,8.1,7,.67,5.8,0xb9ad97,kit.slab);
  b.box(0,.04,11.4,7.7,.32,1,0xafa594,kit.slab);
  glazing(b,0,.68,9.67,7,5.1,4);
  b.box(0,5.84,8.4,9.4,.53,5.1,cream,kit.steel,kit.felt,0xa39e92,true);
  sign(b,i,0,6.37,7.13,18,3.45);
  if(level<2)return;
  for(let j=0;j<5;j++)b.box(-14+j*1.6,1.39,7.04,1.37,1.96,.07,[ochre,red,cream,blue,cream][j],kit.worn);
  for(let j=0;j<4;j++)b.box(-16+j*10.6,5.98,7.17,2.3,.19,.42,0xe6dfc7);
  for(let j=0;j<8;j++)b.box(-16+j*4.55,9.04,.7,.085,.09,10,iron);
  for(let j=0;j<2;j++)b.box(10,2.07+j*1.44,7.22,7,.46,.18,0x806344,kit.siding);
}
function kiosk(b,i,level){
  const tint=i?0x7d4735:0x3f6576;
  b.box(0,-.7,-.85,7.65,6,4.75,0xbdb7a4,kit.siding);
  b.box(0,.14,-.85,7.78,1.5,4.86,tint,kit.steel);
  b.box(0,5.19,-.65,8.64,.52,6.05,tint,kit.steel,kit.felt,0x807d72);
  if(!level)return;
  glazing(b,0,1.75,1.61,7.43,3.29,4);
  b.box(.74,1.79,1.8,2.17,1.92,.1,0x272521);
  b.box(.74,1.86,2.15,2.48,.19,1,0xb9b5a2,kit.steel);
  sign(b,i+2,0,5.48,1.61,7.94,1.94);
  if(level<2)return;
  for(const s of [-1,1])b.box(s*3.69,1.69,1.75,.22,3.54,.21,tint);
  for(let j=0;j<3;j++)for(let k=0;k<8;k++){
    const u=k<5?k*.58-3.29:k*.58-.73;
    const h=2.1+j*.74;
    b.box(u,h,1.74,.5,.69,.072,[0xb29362,0xbbada4,red,cream,blue][(k+j*3)%5]);
    b.box(u,h+.49,1.79,.44,.11,.027,iron);
  }
}
function garages(b,i,level,rng){
  b.box(0,-1.7,-4.85,42,7.75,13.7,0xa6866f,kit.brick,kit.felt,0x726e61);
  for(let j=0;j<6;j++){
    const x=(j-2.5)*7,paint=[0x774838,0x767977,0x555f55,0x7a736a,0x855446][Math.floor(rng()*5)];
    b.box(x,.13,2.06,6.28,5.35,.25,paint,kit.steel);
    b.box(x,6.03,-4.9,6.97,.29,14.53,iron,kit.steel,kit.blister,0xafaaa0);
    if(!level)continue;
    b.box(x,.2,2.23,.092,5.27,.14,iron);
    b.box(x,5.49,2.19,6.53,.26,.38,iron);
    for(const s of [-1,1]){
      b.box(x+s*.28,2.22,2.32,.24,.46,.14,iron);
      for(const h of [1.12,4.28])b.box(x+s*3,h,2.22,.31,.38,.16,iron);
    }
    if(level>1&&j%2===i)b.cylinder(x-1.6,6.3,-9.6,.32,1.43,iron,7);
  }
}
function play(b,i,level){
  const first=i?blue:red,second=i?red:blue;
  // A-frame swing, two seats at slightly different heights.
  for(const x of [-11,-3])for(const s of [-1,1])
    b.beam([x,.1,-4+s*2.9],[x,6.35,-4],.24,first);
  b.box(-7,6.23,-4,8.69,.32,.32,ochre);
  for(const x of [-9,-5]){
    const y=x===-9?1.23:.98;
    for(const s of [-1,1])b.beam([x+.94*s,y,-4],[x+.94*s,6.32,-4],.092,iron);
    b.box(x,y,-4,2.2,.22,1.08,second);
  }
  for(const s of [-1,1]){
    b.box(6+s*1.25,0,-3,.22,5.27,.22,second);
    b.box(6+s*1.25,0,-6,.22,5.27,.22,second);
    b.beam([6+s*1.25,3.8,-3],[6+s*1.25,.78,4],.27,first);
    b.beam([6+s*1.25,.11,-9],[6+s*1.25,4,-6],.23,ochre);
    b.box(6+s*1.25,5.22,-4.5,.21,.23,3.3,first);
  }
  b.box(6,3.25,-4.5,2.7,.32,3.4,first);
  for(let k=0;k<6;k++)b.box(6,k*.56+.28,-8.7+k*.49,2.64,.2,.44,second);
  b.quad([4.75,.48,4],[7.25,.48,4],[7.25,3.55,-3],[4.75,3.55,-3],kit.steel,0xc0bda8);
  b.box(-5,.08,5.6,6,.36,5,0xb7a276,kit.ground);
  for(const s of [-1,1]){
    b.box(-5,.11,5.6+s*2.56,6.5,.69,.38,first);
    b.box(-5+s*3.1,.11,5.6,.37,.69,4.76,second);
  }
  if(level>1)for(let k=0;k<4;k++)b.box(-11+k*5,.07,9,3.5,.52,.45,k%2?blue:ochre);
}
function bins(b,i,level){
  const tint=i?0x536557:0x586768;
  b.box(0,0,-2.83,10.4,3.21,.19,tint,kit.metalDoor);
  for(const s of [-1,1]){
    b.box(s*5,.1,-.53,.21,3.14,4.67,tint,kit.steel);
    b.box(s*5,.02,1.77,.25,3.32,.25,iron);
  }
  for(const x of [-3.23,0,3.23]){
    b.box(x,.45,0,2.87,2.06,2.23,x===0?0x5c6950:0x556664,kit.steel);
    b.box(x,2.48,0,3,.19,2.31,iron);
    if(!level)continue;
    b.box(x,1.64,1.13,.97,.55,.09,x===0?ochre:cream);
    for(const s of [-1,1])b.cylinder(x+s,0,.81,.19,.63,iron,6);
  }
}
function garden(b,rng,level){
  b.box(0,-.46,0,8.85,.85,3.48,0x574639,kit.stone,kit.ground,0x5d4939);
  for(const dir of [-1,1]){
    b.box(0,.1,dir*1.6,9,.42,.26,cream,kit.worn);
    b.box(dir*4.36,.1,0,.28,.42,3.1,cream,kit.worn);
    if(level<2)continue;
    b.box(0,.89,dir*1.6,8.8,.096,.11,iron);
    b.box(dir*4.36,.89,0,.11,.096,3.2,iron);
    for(let k=-1;k<=1;k++)b.box(k*4.36,.51,dir*1.6,.12,.53,.12,iron);
  }
  for(let j=0;j<8;j++){
    const x=(j%4)*2.02-3.04,z=(j<4?-.81:.54)+rng()*.23;
    const h=.55+.79*rng();
    b.cylinder(x,.37,z,.79,h,0x545e37,6,.55,kit.ground,0x697446);
    if(level>1)for(let k=0;k<3;k++)b.box(x+rng()-.5,.37+h,z+rng()-.5,.29,.26,.28,[red,ochre,0xc2b0a7][j%3]);
  }
}
export function frontage(b,[type,x,z,w,d,a,i,rural],level){
  if(!level&&type==='garden')return;
  const rng=random(Math.round(x*867+z));
  b.place(x,z,a);
  const c=Math.cos(a),s=Math.sin(a);
  let top=b.y;
  for(const u of [-w/2,0,w/2])for(const v of [-d/2,0,d/2])
    top=Math.max(top,b.height(x+c*u-s*v,z+s*u+c*v));
  b.place(x,z,a,top);
  const dirt=rural||type==='play',rim=type==='garden'?0:1;
  b.box(0,-3,0,w,3.12,d,0x766e5c,kit.worn,dirt?kit.ground:kit.slab,dirt?0xb7a47f:0x938977);
  if(type==='play')b.drape([0,13.4],[2.5,13.4],[2.5,10.4],[0,10.4],.09,kit.slab,0xa19887);
  else if(rim)b.drape([-w/2,d/2+4],[w/2,d/2+4],[w/2,d/2-2],[-w/2,d/2-2],.085,dirt?kit.ground:kit.slab,dirt?0xa38f71:0x938977,w/5);
  if(type==='market')market(b,i,level);
  if(type==='garages')garages(b,i,level,rng);
  if(!level)return;
  if(type==='kiosk')kiosk(b,i,level);
  if(type==='bins')bins(b,i,level);
  if(type==='play')play(b,i,level);
  if(type==='garden')garden(b,rng,level);
}
