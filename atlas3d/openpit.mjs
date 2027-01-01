import * as T from '../vendor/three-0.180.0/three.module.min.js';

// The hole replaces whole drape cells. Its outer row still lies on the
// original triangles so neither the surface nor the shadow has a skirt.
const rim=[
  [9905,2525],[9973,2464],[10065,2394],[10162,2349],[10252,2318],
  [10357,2309],[10473,2322],[10532,2348],[10590,2411],[10599,2482],
  [10577,2557],[10501,2600],[10338,2620],[10255,2609],[10189,2626],
  [10098,2634],[10013,2645],[9957,2623],[9912,2576]
];
// A single descending haul ramp with a reversing bend and a flat loading apron.
const ramp=[
  [9873,2509,0],[9914,2529,-3],[9954,2580,-10],[10029,2609,-19],
  [10172,2591,-35],[10262,2575,-45],[10363,2574,-55],[10450,2566,-64],
  [10488,2547,-69],[10496,2524,-72],[10477,2506,-75],[10425,2507,-80],
  [10353,2527,-88],[10226,2531,-96],[10147,2520,-98],[10098,2507,-98]
];
function edges(path,loop=false){
  return path.slice(loop?0:1).map((b,i)=>{
    const a=path[loop?(i+path.length-1)%path.length:i];
    const x=b[0]-a[0],z=b[1]-a[1];
    return {x,z,a,b,inv:1/(x*x+z*z)};
  });
}
const walls=edges(rim,true),road=edges(ramp);
const smooth=t=>t<=0?0:t>=1?1:t*t*(3-2*t);
function sample(x,z,base){
  let dist=1e8,inside=false;
  for(const e of walls){
    const u=x-e.a[0],v=z-e.a[1],t=Math.max(0,Math.min(1,(u*e.x+v*e.z)*e.inv));
    dist=Math.min(dist,(u-t*e.x)**2+(v-t*e.z)**2);
    if((e.a[1]>z)!==(e.b[1]>z)&&u<v*e.x/e.z)inside=!inside;
  }
  dist=Math.sqrt(dist)*(inside?1:-1);
  let nearest=1e8,grade=0;
  if(z>2475&&z<2640)for(const e of road){
    const u=x-e.a[0],v=z-e.a[1],t=Math.max(0,Math.min(1,(u*e.x+v*e.z)*e.inv));
    const d=(u-t*e.x)**2+(v-t*e.z)**2;
    if(d<nearest){nearest=d;grade=e.a[2]+t*(e.b[2]-e.a[2]);}
  }
  nearest=Math.sqrt(nearest);
  const roadMask=smooth((12-nearest)/6);
  const rock=smooth((dist+19)/21);
  const rough=Math.sin(x*.31+z*.17)+.76*Math.sin(x*.72-z*.47)+.43*Math.sin(z*1.41+x*2.18);
  const d=dist+1.5*rough+3*Math.sin(z*.068-x*.049);
  let y=base*(1-rock)+rock*(rough*.53+1.4*Math.sin(x*.039+z*.029));
  // Offset each cut independently so ledge widths and broken faces vary.
  y-=23*smooth((d-1)/10);
  y-=27*smooth((d-26-6*Math.cos(x*.033+z*.028))/12);
  y-=22*smooth((d-54-7*Math.sin(x*.046-z*.018))/10);
  y-=26*smooth((d-78-6*Math.sin(x*.027+z*.061))/12);
  const sump=Math.hypot((x-10272)/102,(z-2454+9*Math.sin(x*.036))/42)+rough*.043;
  const pool=smooth((1.11-sump)*5)*smooth((dist-72)/16);
  y+=(grade-y)*smooth((23-nearest)/13)*smooth((x-9888)/25);
  // Broaden the loading pad, then grade the face to the shovel's tracks.
  const pad=Math.hypot((x-10136)/49,(z-2509)/19);
  y+=(-98+rough*.13-y)*smooth((1.45-pad)/.55);
  const bay=Math.hypot((x-10409)/44,(z-2476)/27);
  y+=(-85+rough*.13-y)*smooth((1.55-bay)/.6);
  y+=(-89.5-y)*smooth((22-Math.hypot(x-10329,z-2528))/7);
  y+=(-101-y)*pool;
  return [y,Math.max(rock,roadMask),nearest+Math.max(0,9910-x)*.47,pool];
}

// Accumulations at the foot of the scarps. One indexed draw per half,
// with the largest fragments concentrated under the steepest cuts.
function scree(geo,w,h,east,phone){
  const pos=geo.attributes.position,cut=geo.attributes.cut;
  const vertices=[],colors=[],indices=[];
  let seed=east?479:337;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  function rock(x,y,z,r,coal){
    const first=vertices.length/3,phase=rand()*6.28;
    const c=coal?.025+rand()*.026:.062+rand()*.117;
    const rise=r*(.48+rand()*.61);
    for(let i=0;i<5;i++){
      const a=phase+i*1.256637,k=r*(.78+rand()*.43);
      const u=Math.cos(a)*k,v=Math.sin(a)*k;
      vertices.push(x+u,y-.53*r,z+v,x+u*.53,y+rise*(.42+.5*rand()),z+v*.49);
      colors.push(c*.34,c*.29,c*.25,c,c*.85,c*.7);
      const j=first+i*2,l=first+((i+1)%5)*2;
      indices.push(j,j+1,l,l,j+1,l+1,j+1,first+10,l+1);
    }
    vertices.push(x,y+rise,z);
    colors.push(c*1.12,c*.95,c*.84);
  }
  for(let i=w+2;i<pos.count-w-2;i++){
    if(i%(w+1)===0||i%(w+1)===w||cut.getX(i)<.96||cut.getY(i)<13||cut.getZ(i)>.1)continue;
    const y=pos.getY(i),stride=w+1;
    const lip=Math.max(pos.getY(i+1),pos.getY(i-1),pos.getY(i+stride),pos.getY(i-stride))-y;
    if(lip<3||rand()>.26)continue;
    rock(pos.getX(i),y,pos.getZ(i),1.6+rand()*4.6,y<-42&&rand()<.48);
  }
  if(east)for(let i=0;i<(phone?48:89);i++){
    const r=Math.sqrt(rand()),a=rand()*Math.PI*2;
    rock(10465+18*r*Math.cos(a),-98+13*(1-r),2453+14*r*Math.sin(a),4+rand()*5,true);
  }
  if(!east)for(let i=0;i<(phone?48:89);i++){
    const r=Math.sqrt(rand()),a=rand()*Math.PI*2;
    rock(10112+18*r*Math.cos(a),-98+8*(1-r),2507+12*r*Math.sin(a),3+rand()*4,true);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.setIndex(indices);g.computeVertexNormals();
  const mesh=new T.Mesh(g,new T.MeshLambertMaterial({vertexColors:true,flatShading:true}));
  mesh.castShadow=mesh.receiveShadow=true;
  return mesh;
}

// Keep the interactive surface scoped to its view and grant lifetime.
export function excavate(parent,east,land,field,base,phone,ground){
  const n=phone?8:12,w=n*10,h=n*11;
  const x0=east?10240:9840,z0=2288;
  const original=parent.geometry.index.array;
  for(let j=0;j<11;j++)for(let i=0;i<10;i++){
    const offset=6*(east?j*32+i:(64+j)*256+246+i);
    original.fill(0,offset,offset+6);
  }
  const geo=new T.PlaneGeometry(400,393.25,w,h);
  geo.rotateX(-Math.PI/2);geo.translate(x0+200,0,z0+196.625);
  const pos=geo.attributes.position,data=new Float32Array(pos.count*4);
  for(let k=0;k<pos.count;k++){
    const x=pos.getX(k),z=pos.getZ(k),level=base(x,z);
    const [y,rock,track,water]=sample(x,z,level);
    const blend=smooth(Math.min(z-z0,z0+393.25-z,400-Math.abs(x-10240))/17);
    pos.setY(k,level+blend*(y-level));
    data.set([rock*blend,Math.min(track,24),water,pos.getY(k)],k*4);
  }
  geo.setAttribute('cut',new T.BufferAttribute(data,4));
  geo.computeVertexNormals();
  const mat=new T.MeshLambertMaterial();
  land.bind(mat,field,true);
  const mesh=new T.Mesh(geo,mat);
  mesh.receiveShadow=mesh.castShadow=true;
  mesh.onBeforeRender=()=>mat.color.copy(parent.material.color);
  const heights=(x,z)=>{
    const u=(x*8-x0)*n/40,v=(z*8-z0)*n/35.75;
    if(u<0||u>w||v<0||v>h)return;
    const i=Math.min(w-1,Math.floor(u)),j=Math.min(h-1,Math.floor(v)),a=u-i,b=v-j;
    const k=j*(w+1)+i;
    return (a+b<=1?pos.getY(k)*(1-a-b)+pos.getY(k+1)*a+pos.getY(k+w+1)*b:
      pos.getY(k+w+2)*(a+b-1)+pos.getY(k+1)*(1-b)+pos.getY(k+w+1)*(1-a))/8;
  };
  ground.pit.set(east,heights);ground.revision=(ground.revision||0)+1;
  const stones=scree(geo,w,h,east,phone);
  mesh.add(stones);parent.add(mesh);
  return ()=>{
    if(ground.pit.get(east)===heights)ground.pit.delete(east);
    ground.revision++;
    mesh.removeFromParent();stones.geometry.dispose();stones.material.dispose();geo.dispose();mat.dispose();
  };
}
