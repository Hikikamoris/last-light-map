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
// The dark airframe, bent rotors and debris are visible on the r3c1 clearing.
// Cross-sections follow their footprint. This is not a claim about aircraft type.
function controlTower(b,level){
  const ivory=0xd3c7ac,red=0xa34332,frame=0x454947;
  b.box(0,-1,0,18,2,18,0x948b7c,kit.slab);
  b.box(0,1,0,14,9,14,ivory,kit.plaster,kit.felt);
  b.box(0,10,0,11,30,11,ivory,kit.plaster);
  for(const s of [-1,1]){
    b.box(s*5.45,10,0,.4,29,3.8,frame,kit.steel);
    b.box(0,10,s*5.45,3.8,29,.4,frame,kit.steel);
    for(let i=0;i<5;i++){
      b.box(s*5.66,12+i*5.4,0,.16,2.7,3,0x486470,kit.paint);
      b.box(0,12+i*5.4,s*5.66,3,2.7,.16,0x486470,kit.paint);
    }
    b.box(0,1,s*7.04,3.2,5,.18,0x514b44,kit.metalDoor);
    b.box(0,6,s*8,5,.35,2.5,iron);
    for(let i=0;i<4;i++)b.box(0,.15+i*.21,s*(10-i*.65),4.8,.22,.85,0xb7ad9c,kit.slab);
  }
  b.cylinder(0,37,0,7.6,4,ivory,8,12,kit.plaster);
  b.cylinder(0,41,0,13,.85,frame,8,13,kit.steel,steel);
  b.cylinder(0,41.85,0,8.6,2.1,red,8,8.6,kit.worn);
  const point=(i,r,h)=>[Math.cos(i*Math.PI/4)*r,h,Math.sin(i*Math.PI/4)*r];
  for(let i=0;i<8;i++){
    const a=point(i,8.6,43.95),c=point(i,10.3,50);
    b.quad(point(i+1,8.6,43.95),a,c,point(i+1,10.3,50),kit.paint,[0x557886,0x3c5962,0x668086][i%3],1,1,.43);
    b.beam(a,c,.4,frame);
    if(level){
      const mid=(r,h)=>point(i+.5,r*Math.cos(Math.PI/8),h);
      b.beam(mid(8.6,43.95),mid(10.3,50),.2,frame);
      for(const h of [42.7,43.65])b.beam(point(i,12.7,h),point(i+1,12.7,h),.14,iron);
      b.beam(point(i,12.7,41.8),point(i,12.7,43.65),.18,iron);
    }
  }
  b.cylinder(0,50,0,11.6,1.3,ivory,8,11.6,kit.steel,0x5e5950);
  b.cylinder(0,51.3,0,3.2,1.7,steel,8);
  b.cylinder(0,53,0,.56,4,iron,8);
  b.box(0,57,0,12,1.7,1.3,red,kit.vent);
  for(const s of [-1,1]){
    b.box(s*4.8,57,0,2,1.71,1.36,ivory);
    b.cylinder(s*6,51,2,.17,7+s*2,frame,6);
    b.cylinder(s*6,58+s*2,2,.36,.67,0xd6442d,6);
  }
}

function wreck(b,level) {
  const patina=0x696f48,rust=0x60533e,glass=0x324952;
  const shape=[[-39,6.9,.35,.55],[-38,6.9,3.8,4.1],[-35,7.4,6.1,6.6],[-30,7.7,7.2,7.8],
    [-24,7.8,7.5,8.1],[-15,7.8,7.5,8.1],[-6,7.8,7.5,8.1],[4,7.8,7.5,8.1],
    [11,8,6.8,7.7],[17,9,4.7,5.6],[23,10,2.6,2.9],[36,11,2,2.2],[48,12,1.65,1.8],[63,13,1.3,1.45]];
  const n=level?20:12;
  for(let i=1;i<shape.length;i++){
    const ring=(index,j)=>{
      const [x,y,h,r]=shape[index],a=2*Math.PI*j/n;
      return [x,y+h*Math.sin(a),r*Math.cos(a)];
    };
    for(let j=0;j<n;j++){
      const a=2*Math.PI*(j+.5)/n;
      const window=i<=4&&Math.sin(a)>-.27&&Math.sin(a)<.89;
      const camouflage=Math.sin(i*1.82+Math.cos(a)*2)+.76*Math.sin(i*.65+a*3);
      const paint=window?glass:Math.sin(a)<-.58?0x8c9790:camouflage>.62?0x484f35:camouflage<-.74?0x92805c:patina;
      b.quad(ring(i-1,j),ring(i,j),ring(i,j+1),ring(i-1,j+1),window?kit.paint:kit.worn,paint,1,1,.86);
      if(window&&level){
        b.beam(ring(i,j),ring(i,j+1),.23,patina);
        if(j%2===0||j===n-1)b.beam(ring(i-1,j),ring(i,j),.22,steel);
      }
    }
  }
  // Axial engine pods and the circular cabin windows.
  function tube(c,axis,r,length,color,m=14){
    const pt=(i,d)=>{const a=i*2*Math.PI/m,u=r*Math.cos(a),v=r*Math.sin(a);
      return axis?[c[0]+u,c[1]+v,c[2]+d]:[c[0]+d,c[1]+v,c[2]+u]};
    for(let i=0;i<m;i++){
      b.quad(pt(i,0),pt(i,length),pt(i+1,length),pt(i+1,0),kit.paint,color);
      const cap=c.slice();cap[axis?2:0]+=length;
      b.quad(pt(i,length),pt(i+1,length),cap,cap,kit.paint,color);
    }
  }
  b.cylinder(-6,14,0,3.1,3.6,iron,12);
  b.cylinder(-6,17.6,0,.9,2,steel,10);
  b.cylinder(-6,19.5,0,2.4,.95,steel,10);
  for(const s of [-1,1]){
    tube([-3,15,s*2.9],0,2.64,-18,patina);
    tube([-21,15,s*2.9],0,2.24,-.3,iron);
    tube([-21.3,15,s*2.9],0,1.89,-.14,coal);
    tube([-4,15,s*2.9],0,1.86,5,iron);
    tube([1,15,s*2.9],0,1.46,.22,coal);
    tube([6,4.6,s*7.42],0,1.6,-27,patina);
    b.box(-20,5.8,s*8.01,5.65,6.1,.22,rust,kit.steel);
    for(let j=0;j<5;j++){
      const x=-20+j*6.05;
      tube([x,8.9,s*7.75],1,1.43,s*.52,iron);
      tube([x,8.9,s*8.27],1,1.19,s*.1,0x21353a);
    }
    b.beam([48,12,0],[50,12,s*9],1.28,patina);
    b.quad([55,13,s],[64,12,s],[69,25,s*.55],[65,25,s*.55],kit.worn,patina);
    b.beam([64,12,s],[69,25,s*.55],.65,iron);
    if(level){
      for(const [x,h,r,z] of [[63,18,3.4,1.19],[27,10.5,2.12,2.96]]){
        for(const [scale,color] of [[1,0xe0d5b5],[.82,0xb33126]]){
          const pt=i=>[x+Math.sin(i*Math.PI/5)*r*scale*(i%2?.43:1),h+Math.cos(i*Math.PI/5)*r*scale*(i%2?.43:1),s*(z+.1*(1-scale))];
          for(let i=0;i<10;i++)b.quad(pt(i),pt(i+1),[x,h,pt(i)[2]],[x,h,pt(i)[2]],kit.paint,color);
        }
      }
      b.beam([-8,4.7,s*7],[-2,1.68,s*10],.5,iron);
      b.beam([-29,3.8,s*1.6],[-30,1.14,s*.74],.54,steel);
      tube([-30,1.14,s*.29],1,1.18,s*.85,coal);
      tube([-30,1.14,s*1.14],1,.5,s*.14,steel);
      b.beam([0,5,s*6],[-2,1.68,s*10],.64,steel);
      tube([-2,1.68,s*9.5],1,1.8,s*1.6,coal);
      tube([-2,1.68,s*11.1],1,.85,s*.15,patina);
    }
  }
  b.beam([66,23,0],[66,23,2.4],.9,steel);
  for(let i=0;i<3;i++){
    const a=i*2*Math.PI/3+.26;
    b.beam([66,23,2.4],[66+6.6*Math.cos(a),23+6.6*Math.sin(a),2.4],.82,iron);
  }
  const rng=random(273);
  for(let j=0;j<5;j++){
    const a=rad([12,84,156,228,300][j]);
    const endpoint=(v,h,shift=0)=>[-6+v*Math.cos(a)-shift*Math.sin(a),h,v*Math.sin(a)+shift*Math.cos(a)];
    const m=24+rng()*8,end=j===1?38:49;
    const A=endpoint(1,20),B=endpoint(m,18-rng()*3),C=endpoint(end,j===1?2:11+rng()*5,j-2);
    b.beam(A,B,1.62,iron,kit.steel);b.beam(B,C,1.52,0x46453e,kit.worn);
    b.beam(C,endpoint(end+2.55,C[1]-.65,j-2),1.52,ochre,kit.worn);
    b.beam(A,endpoint(5,20),2,steel);
  }
  if(level>0)for(let j=0;j<(level===2?65:19);j++) {
    const a=rng()*Math.PI*2,r=23+rng()*44,x=Math.sin(a)*r,z=Math.cos(a)*r*.85;
    const [wx,,wz]=b.local(x,0,z),h=b.height(wx,wz)-b.y;
    b.beam([x,h-.4,z],[x+rng()*4,h+.3+rng()*1.7,z+rng()*2],.54+rng()*1.34,
      [0x857463,0x383431,0x99907d][j%3],kit.coal);
  }
}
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
// Sections in the lower-left compound read as canvas halls and tent rows.
// Only roofs that are visibly marked carry a faded field sign in the 3D view.
function canvasHall(b,w,d,level,marked) {
  const l=-w/2,r=-l,h=d<19?4:5.37,top=h+Math.min(5,d*.22);
  const canopy=marked?0xd4cbb6:0xb1a58d;
  for(const s of [-1,1]) {
    const z=s*d/2,x=s*r;
    b.wall(l,z,r,z,-1.7,h+1.7,kit.siding,0x948e79,Math.ceil(w/8),1,.59);
    b.quad([l,h,z],[r,h,z],[r,top,0],[l,top,0],kit.worn,canopy,w/11,2,.82);
    b.wall(x,-d/2,x,d/2,-1.75,h+1.75,kit.worn,0xb8a886,d/7);
    b.quad([x,h,-d/2],[x,h,d/2],[x,top,0],[x,top,0],kit.worn,canopy);
    b.wall(x+.12*s,-1.75,x+.12*s,1.75,.05,4.7,kit.door,0x82775f,1);
    if(marked) {
      const strip=(a,c,p,q)=>{
        const y=k=>top+.09-(top-h)*k;
        b.quad([a,y(p),z*p],[c,y(p),z*p],[c,y(q),z*q],[a,y(q),z*q],kit.worn,0x9a3e30);
      };
      const a=Math.min(d*.1,w*.045);
      strip(-a*3,a*3,0,.187);strip(-a,a,.187,.61);
    }
    if(!level)continue;
    const cols=Math.ceil(w/9.81);
    for(let i=0;i<=cols;i++){
      const u=l+w*i/cols;
      b.beam([u,h,z],[u,top,0],.22,0x807666);
      b.box(u,-.19,z,.23,h+.32,.37,0x807664);
      if(i<cols&&d>15)b.wall(u+2,z+.17*s,u+w/cols-2,z+.17*s,2.4,1.54,kit.glass,0x8c9185);
      if(level===2)b.beam([u,h,z],[u,-.28,z+2.55*s],.075,0xb4a68f);
    }
  }
  b.box(0,top-.11,0,w,.19,.3,0xd1c6b5);
}
export function equipment(b,[kind,x,z,w,d,a,apron],level) {
  b.place(x,z,kind==='runway'?0:rad(a||0));
  switch(kind) {
    case 'ward':case 'canvas':canvasHall(b,w,d,level,kind==='ward');break;
    case 'barge':barge(b,w,d,level);break;
    case 'wagon':case 'engine':wagon(b,kind==='engine',w,d,level);break;
    case 'crane':crane(b,w,d,level);break;
    case 'atc':controlTower(b,level);break;
    case 'wreck':wreck(b,level);break;
    case 'plane':aircraft(b,level);break;
    case 'tent':tent(b,w,d,level);break;
    case 'crate':
      if(apron)b.drape([-5,apron],[5,apron],[5,d/2],[ -5,d/2],.1,kit.slab,0x948b7f,3,2);
      b.box(0,-.62,0,w,4.28,d,(x|0)%2?0x676851:oxide,kit.steel,kit.blister,0x978c78);
      if(level)b.wall(-w*.5,d*.51,w*.5,d*.51,0,3.44,kit.garage,0x807268);
      break;
    case 'taxi': {
      const lane=(x,r,start,end,h,color,tex=kit.worn)=>
        b.drape([x-r,end],[x+r,end],[x+r,start],[x-r,start],h,tex,color,r/7,(end-start)/14);
      lane(0,w/2,-d/2,d/2,.26,0x817c71,kit.road);
      lane(0,.27,-d/2,d/2,.39,0xeabd52);
      for(const sign of [-1,1]){
        lane(sign*(w/2-.6),.18,-d/2,d/2,.39,0xeabd52);
        for(let i=0;i<6;i++)lane(sign*(1+i*2),.62,d/2-13,d/2-12.4,.4,0xeabd52);
      }
      lane(0,w/2-1,d/2-15,d/2-14.4,.4,0xeabd52);
      break;
    }
    case 'runway': {
      const strip=(a,c,z,r,texture,color,h)=>{
        b.drape([a,z+r],[c,z+r],[c,z-r],[a,z-r],h,texture,color,(c-a)/17,r*.16);
      };
      const edge=d/2-2;
      for(let j=-w/2;j<w/2;j+=12){
        strip(j,j+12,0,d/2,kit.road,0x706d69,.28);
        for(const k of [-1,1]){
          const u=x+j+6;
          if(k<0&&[1211,1328].some(c=>Math.abs(u-c)<15))continue;
          strip(j,j+12,k*edge,.38,kit.worn,0xe3dbce,.39);
        }
      }
      if(a){
        for(const k of [-1,1])for(let i=0;i<6;i++)
          strip(-25,25,k*(5+4.7*i),1.45,kit.worn,0xf2eee6,.44);
        strip(a*38-1,a*38+1,0,edge,kit.worn,0xf2eee6,.44);
      }else{
        strip(-24,24,0,.62,kit.worn,0xf6f1e7,.42);
        if([304,1696].includes(x))for(const k of [-1,1])
          strip(-17,17,k*17,3.8,kit.worn,0xece7dd,.44);
      }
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
