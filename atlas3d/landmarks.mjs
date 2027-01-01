import {kit} from './finish.mjs';

const steel=0x817e73,pipe=0x625e56,zinc=0xc4bfb3,rust=0xa45131,ivory=0xdedbc8;
function dish(b,x,y,z,r,az,up,level) {
  const c=Math.cos(az),s=Math.sin(az),t=Math.sin(up),v=Math.cos(up);
  const local=(u,h,d)=>[x+c*u+s*(v*d-t*h),y+v*h+t*d,z-s*u+c*(v*d-t*h)];
  const point=(a,k,depth=0)=>local(r*k*Math.cos(a),r*k*Math.sin(a),(.44*k*k+depth)*r);
  const n=level>1?22:14;
  for(let i=0;i<n;i++) {
    const a=2*Math.PI*i/n,d=2*Math.PI*(i+1)/n;
    for(let j=0;j<3;j++) {
      const k=j/3,l=(j+1)/3;
      b.quad(point(a,k),point(a,l),point(d,l),point(d,k),kit.paint,ivory,1,1,.88);
    }
    b.beam(point(a,1),point(d,1),.18,steel);
    if(level>1&&i%2===0)b.beam(point(a,0,-.045),point(a,.88,-.062),.14,pipe);
    if(level&&i%Math.floor(n/3)===0&&i!==n-1)b.beam(point(a,.86),local(0,0,r*.91),.075,pipe);
  }
  b.beam(local(0,0,r*.85),local(0,0,r*1.14),.44,pipe);
  b.beam(local(0,0,-1.7),local(0,0,.03),.65,steel);
}
function antenna(b,level) {
  const radius=t=>6.5-4.9*t/94;
  const corners=[[-1,-1],[1,-1],[1,1],[-1,1]];
  const leg=(k,t)=>[corners[k%4][0]*radius(t),t,corners[k%4][1]*radius(t)];
  for(const [x,z] of corners)b.box(x*6.4,-2.5,z*6.4,2.96,4.2,2.96,steel,kit.slab);
  for(let i=0;i<14;i++){
    const a=94*i/14,d=94*(i+1)/14,colour=Math.floor(i/2)%2?ivory:rust;
    for(let j=0;j<4;j++) {
      b.beam(leg(j,a),leg(j,d),.58,colour);
      b.beam(leg(j,d),leg(j+1,d),.31,colour);
      b.beam(leg(j,a),leg(j+1,d),.23,colour);
      if(level>0)b.beam(leg(j,d),leg(j+1,a),.19,colour);
    }
    if(i===5||i===9||i===12) {
      const w=radius(d)+1.55;
      b.box(0,d-.47,0,w*2,.52,w*2,pipe,kit.steel,kit.vent,steel,true);
      if(level>0)for(let j=0;j<4;j++) {
        const [u,v]=corners[j],[s,t]=corners[(j+1)%4];
        b.box(u*w,d,v*w,.15,1.75,.15,steel);
        b.beam([u*w,d+1.75,v*w],[s*w,d+1.75,t*w],.13,zinc);
      }
    }
  }
  b.cylinder(0,0,0,.88,93,pipe,8);
  b.cylinder(0,93,0,.48,18,ivory,8);
  b.cylinder(0,110,0,.17,6,rust,8);
  b.cylinder(0,116,0,.31,.52,0xc84824,8);
  for(const dir of [-1,1]) {
    b.beam([0,98,0],[dir*3.1,98,0],.22,pipe);
    b.box(dir*3.1,95.3,0,.82,8.65,.85,ivory);
  }
  if(level>1) {
    for(let i=0;i<80;i++)b.box(0,1.15*i,1.44,1.35,.116,.22,steel);
    for(const dir of [-1,1])b.box(dir*.67,0,1.39,.14,93,.19,zinc);
  }
  for(const [x,z,y] of [[-45,-7,68],[49,-12,68],[-17,-61,81],[20,33,45]]) {
    const a=b.height(b.x+x,b.z+z)-b.y;
    b.box(x,a-.32,z,1.8,1.2,1.8,steel);
    b.beam([Math.sign(x)*radius(y),y,Math.sign(z)*radius(y)],[x,a+.73,z],level?.156:.17,zinc);
  }
  dish(b,-1,59,4.55,5.87,-.37,.65,level);
  dish(b,-1,78,3.2,3.95,-.22,.88,level);
  if(level)dish(b,-3,40,.5,2.89,-1.45,.31,level);
}
function switchyard(b,w,d,level) {
  // Thin level boxes vanish into sloping ground. Fit each concrete panel
  // and its coping to the terrain at both ends, keeping a clear gate.
  const grade=(u,v)=>{
    const [x,,z]=b.local(u,0,v);
    return b.height(x,z)-b.y;
  };
  const hw=w/2,hd=d/2;
  b.drape([-hw,hd],[hw,hd],[hw,-hd],[-hw,-hd],.24,kit.slab,0x8e8477,w/6,d/6);
  function run(x,z,u,v){
    const n=Math.ceil(Math.hypot(u-x,v-z)/5);
    let prev;
    for(let i=0;i<=n;i++){
      const a=x+(u-x)*i/n,c=z+(v-z)*i/n,y=grade(a,c)+2.58;
      if(level||i===0||i===n)b.box(a,y-3,c,.51,3.18,.51,0x89857c,kit.stone);
      if(prev){
        const [px,py,pz]=prev;
        b.quad([px,py-3.1,pz],[a,y-3.1,c],[a,y,c],prev,kit.worn,0x90877a,1,1,.67);
        b.beam(prev,[a,y,c],.39,0xb3a99b,kit.slab);
      }
      prev=[a,y,c];
    }
  }
  run(-hw,-hd,hw,-hd);
  for(const s of [-1,1]){
    run(s*hw,-hd,s*hw,hd);
    run(s*hw,hd,s*3.62,hd);
    // Safety stripes either side of the open service entrance.
    const y=grade(s*3.62,hd);
    if(level)for(let j=0;j<4;j++)b.box(s*3.62,y+.43+j*.48,hd,.56,.47,.56,j%2?0xd4bb64:0x393932);
  }
  // Separate plinths keep the equipment level while the site slopes.
  const top=Math.max(...[-1,0,1].flatMap(k=>[-14,14].map(v=>grade(k*w*.29,v))))+11;
  for(let k=-1;k<=1;k++){
    const x=k*w*.29;
    const floor=Math.max(...[-4.5,0,4.5].flatMap(u=>[-8.5,0,8.5].map(v=>grade(x+u,v))))+.71;
    b.box(x,floor-5,0,9,5,17,steel,kit.slab);
    b.box(x,floor,0,5.31,4.31,10,0x64695e,kit.vent,kit.blister);
    for(const s of [-1,1]){
      const y=grade(x,s*14);
      b.box(x,y-.15,s*14,.58,top-y+.32,.58,steel);
      b.beam([x,top,s*14],[x,floor+4,0],.14,pipe);
      if(level)for(let j=0;j<3;j++)b.cylinder(x,floor+4.31+j*.51,s*3.2,.51,.51,ivory,7);
    }
  }
  for(const s of [-1,1])b.box(0,top,s*14,w*.93,.6,.7,steel);
}
// South carriageway and the four visible concrete fins of the spillway.
// Stop all geometry on the open side of z=0. No models for the other bank.
function dam(b,w,d,level) {
  const edge=w*.5,deck=8.3,span=d-2;
  b.box(0,-1.7,1.3,w+5,deck+1.6,span,0x806f5d,kit.slab,kit.stone);
  b.box(0,deck-.1,1.3,w,.27,span,0x77736a,kit.slab,kit.road,0x777574);
  for(let i=0;i<4;i++) {
    const z=-32+26.2*i;
    b.box(edge+17.9,-1.2,z,36.7,10,6.6,0x978571,kit.worn,kit.slab,0xc0ad95);
    b.box(edge+17,-.65,z,41,2.4,8.7,pipe,kit.slab);
    if(i>0) {
      // Open water extends all the way to the gate, between the concrete piers.
      b.floor(edge+6.1,3.8,z-13.1,11.1,19.65,kit.paint,0x223739);
      if(level)for(let k=0;k<15;k++){
        const a=z-22+(k*7.37)%18;
        b.floor(edge+1.6+(k*3.48)%9,3.83,a,.075,1+k%3,kit.paint,k%2?0x354849:0x2a4143);
      }
      b.box(edge+12,0,z-13,1.2,5.7,20.9,0x624935,kit.steel);
      if(level)for(let s=0;s<4;s++)b.box(edge+12.6,.7+s*1.3,z-13,.43,.33,21.4,steel);
    }
    if(level) {
      b.box(edge+3,8.8,z,4.1,3.98,3.6,rust,kit.steel,kit.blister,ivory,true);
      for(const side of [-1,1]){
        for(let q=6;q<=37;q+=5)b.box(edge+q,8.73,z+side*2.15,.16,1.74,.17,pipe);
        b.box(edge+20.5,10.43,z+side*2.15,32,.146,.16,steel);
      }
    }
  }
  for(const s of [-1,1]) {
    const x=(edge+1.2)*s;
    b.box(x,deck-.17,1.3,2.1,.69,span,zinc,kit.slab);
    if(level){
      for(let j=0;j<20;j++)b.box(x,deck,-53+j*5.7,.24,2.29,.24,pipe);
      for(let j=0;j<2;j++)b.box(x,deck+1.29+j*.95,1.3,.24,.21,span,steel);
      for(let j=0;j<4;j++) {
        const z=-45+31*j;
        b.box(x,deck,z,.23,10,.23,pipe);
        b.beam([x,deck+9.4,z],[x-s*2.6,deck+10.7,z],.21,zinc);
        b.box(x-s*2.71,deck+10.5,z,1.42,.34,.68,ivory);
      }
    }
  }
  for(let j=0;j<9;j++)b.box(0,deck+.17,-50+j*12,.18,.04,5,ivory);
  damApproach(b,1,1966,146,10);
}

// Both meshes share this exact deck cross-section. The far ramp is built
// only by the authorised sector, with its own terrain samples and road width.
export function damApproach(b,side,x,z,width){
  b.place(1945.6,57,-13*Math.PI/180);
  const start=side<0?-54.7:57.3;
  const lateral=(x-b.x)*b.cos+(z-b.z)*b.sin;
  const end=(z-b.z)*b.cos-(x-b.x)*b.sin;
  function pt(t,s,dy=0){
    const u=lateral*t+s*(8.5+(width*.51-8.5)*t),v=start+(end-start)*t;
    const [a,,c]=b.local(lateral+s*width*.51,0,end);
    return [u,8.47*(1-t)+(b.height(a,c)-b.y+.19)*t+dy,v];
  }
  b.quad(pt(0,-1),pt(0,1),pt(1,1),pt(1,-1),kit.road,0x777574,2,4);
  for(const s of [-1,1]){
    const outer=(t,h)=>{const a=pt(t,s,h);a[0]+=s*(2.25+.5*t);return a};
    b.quad(pt(0,s,.07),outer(0,.07),outer(1,.07),pt(1,s,.07),kit.slab,0xaba194,1,5);
    b.quad(outer(0,.07),outer(1,.07),outer(1,-2),outer(0,-10),kit.slab,0x827463);
    for(let i=0;i<7;i++)b.beam(outer(i/7,0),outer(i/7,1.56),.21,pipe);
    for(const h of [.9,1.56])b.beam(outer(0,h),outer(6/7,h),.2,steel);
  }
  for(let t=.11;t<.9;t+=.32)b.beam(pt(t,0,.035),pt(t+.14,0,.035),.16,ivory);
}

export function landmark(b,[kind,x,z,w,d,a],level) {
  b.place(x,z,(a||0)*Math.PI/180);
  switch(kind) {
    case 'dam':dam(b,w,d,level);break;
    case 'mast':antenna(b,level);break;
    case 'dish':
      b.cylinder(0,-1,0,w*.7,2.35,steel,16);
      b.cylinder(0,1.3,0,1.06,5.45,pipe,10);
      dish(b,0,6.11,0,w,-.9,1.04,level);
      break;
    case 'aerial':
      b.box(0,-.77,0,9,6.6,9,0x8c8276,kit.stone,kit.blister);
      b.cylinder(0,5.8,0,.49,d,ivory,9,.16);
      b.cylinder(0,d,0,.2,6.8,rust,8);
      for(const s of [-1,1])b.beam([0,d*.63,0],[s*10,0,-8],.095,pipe);
      break;
    case 'switchyard':switchyard(b,w,d,level);break;
  }
}
