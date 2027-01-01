import {quarry} from './benches.mjs';
import {water,connections,finishSurvey} from './continuity.mjs?v=pit4';
// Private survey data exists only for the lifetime of an authorised record,
// scoped to a single Leaflet view. Never serialize or send it to the public worker.
const active=new WeakMap();
export function sectors(map){
  if(!active.has(map))active.set(map,new Map());
  return active.get(map);
}
export function install(map,id,data){
  const live=sectors(map);
  live.set(id,data);
  map.fire('dei:survey',{id});
  return ()=>{
    if(live.get(id)!==data)return;
    live.delete(id);
    map.fire('dei:survey',{id,removed:true});
  };
}
export async function decode(bytes,sector,fine,current){
  if(!current())return;
  const raw=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  if(raw.length>=4&&new DataView(raw.buffer,raw.byteOffset,4).getUint32(0)===0x44454933){
    const w=320,h=286,n=w*h;
    const t=JSON.parse(new TextDecoder().decode(raw.subarray(4+2*n)));
    if(t.x!==sector.west*8||t.z!==sector.top*8)throw Error('Survey outside sector');
    const mask=new Uint8Array(n*4);
    for(let k=0;k<n;k++){
      mask[k*4]=raw[4+n+k];
      mask[k*4+1]=raw[4+k];
      mask[k*4+3]=255;
    }
    // Retire the obsolete inner tracks before drawing either the overview
    // or the close mesh. The replacement switchback is carved into the cut.
    if(t.x===10240&&t.z===2288){
      t.roads=t.roads.filter(({points:[[a,b]],dirt,width})=>
        dirt!==2||a>=10600||b>=2680||!(width===5||width===6||b===2496));
      const rim=t.roads.find(r=>r.dirt===2&&r.points[0][1]===2299);
      if(rim)rim.points.splice(-1,1,[10375,2701],[10404,2724]);
    }
    return shape({...t,w,h,mask});
  }
  // The offline demo supplies a synthetic WebP fixture.
  const blob=new Blob([bytes],{type:'image/webp'});
  let source,url;
  const w=fine?640:160,h=fine?572:143;
  const canvas=document.createElement('canvas');
  canvas.width=w;canvas.height=h;
  try{
    if(typeof createImageBitmap==='function')source=await createImageBitmap(blob);
    else{
      source=new Image();url=URL.createObjectURL(blob);source.src=url;await source.decode();
    }
    if(!current())return;
    const g=canvas.getContext('2d',{willReadFrequently:true});
    g.drawImage(source,0,0,w,h);
    return classify(g.getImageData(0,0,w,h).data,w,h,sector.west*8,sector.top*8);
  }finally{
    source?.close?.();
    if(url)URL.revokeObjectURL(url);
    canvas.width=canvas.height=0;
  }
}

// Convert the survey to material weights, never a texture of the photograph.
// Retain long light corridors and compact, solid roof candidates separately.
export function classify(rgba,w,h,x,z){
  const n=w*h,step=1280/w,mask=new Uint8Array(n*4),roof=new Uint8Array(n);
  const trees=[],buildings=[];
  for(let i=0;i<n;i++){
    const k=4*i,r=rgba[k],g=rgba[k+1],b=rgba[k+2];
    const grass=Math.min(255,Math.max(0,(g-b+.83*(g-r)-3)*17));
    const wet=b>=g-3&&b>=r-4&&g<62&&b<76;
    mask[k]=grass;mask[k+1]=wet?255:0;
    mask[k+2]=wet?0:Math.min(255,Math.max(0,(Math.min(r,g,b+12)-85)*6))*(1-grass/255);
    mask[k+3]=255;
    if(step===2&&!wet&&((g>99&&Math.abs(g-r)<16&&Math.abs(g-b)<19)||(r>105&&r-g>26&&g-b>5)))roof[i]=1;
  }
  water(mask,w,h);
  if(step===2){
    // Flood-fill bounded, rectangular roof surfaces. Reject strips, road
    // junctions, fields, tiny bright dots and objects cut by the boundary.
    const queue=new Int32Array(n);
    for(let i=0;i<n;i++)if(roof[i]){
      let m=1,l=w,r=0,t=h,b=0;
      queue[0]=i;roof[i]=0;
      for(let j=0;j<m;j++){
        const a=queue[j],u=a%w,v=Math.floor(a/w);
        l=Math.min(l,u);r=Math.max(r,u);t=Math.min(t,v);b=Math.max(b,v);
        for(const q of [a-1,a+1,a-w,a+w])if(roof[q]){roof[q]=0;queue[m++]=q;}
      }
      const dx=r-l+1,dz=b-t+1;
      if(l<3||t<3||b>=h-3||r>=w-3||Math.min(dx,dz)<6||Math.max(dx,dz)>60||
        Math.max(dx/dz,dz/dx)>4||m<dx*dz*.79||buildings.length>=96)continue;
      const cx=x+l+r+1,cz=z+t+b+1;
      buildings.push([cx,cz,dx*2,dz*2,1,dx*dz>220?'F':'V']);
      for(let j=0;j<m;j++)mask[queue[j]*4+2]=0;
    }
  }
  const roads=connections({x,z,w,h,mask,buildings});
  let seed=(x*5741+z*7177+173)|0;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const hop=14/step;
  for(let j=2;j<h-hop-2;j+=hop)for(let i=2;i<w-hop-2;i+=hop){
    const u=Math.floor(i+rand()*hop),v=Math.floor(j+rand()*hop);
    let lo=255,hi=0,green=0,wet=0,paved=0;
    for(let a=-2;a<=2;a++)for(let d=-2;d<=2;d++){
      const k=((v+a)*w+u+d)*4;
      green+=mask[k];wet+=mask[k+1];paved+=mask[k+2];
      lo=Math.min(lo,rgba[k+1]);hi=Math.max(hi,rgba[k+1]);
    }
    if(wet||paved>480||green<2150||lo>(step===2?55:76)||hi-lo<(step===2?17:8))continue;
    const cx=x+u*step,cz=z+v*step;
    if(buildings.some(([a,b,c,d])=>Math.abs(cx-a)<c/2+5&&Math.abs(cz-b)<d/2+5))continue;
    trees.push([cx,cz,Math.round((hi-lo>30?12:6)+rand()*9)]);
  }
  return shape({x,z,w,h,mask,trees,buildings,roads,details:[]});
}
function shape(t){
  const {x,z,w,h,mask}=t;
  // Match the triangular public grid and use the same levels on the pit rim.
  const heights=new Float32Array(33*33);
  for(let j=1;j<32;j++)for(let i=1;i<32;i++){
    const u=Math.floor(i*w/32),v=Math.floor(j*h/32);
    let dry=1;
    const r=Math.ceil(w/40);
    for(let a=-r;a<=r&&dry;a+=2)for(let b=-r;b<=r;b+=2){
      if(mask[4*((v+a)*w+u+b)+1]){dry=0;break;}
    }
    const X=x+i*40,Z=z+j*35.75;
    heights[j*33+i]=dry*Math.min(1,i/3,(32-i)/3,j/3,(32-j)/3)*
      (3.4+1.6*Math.sin(X*.016+Z*.013)+1.4*Math.cos(Z*.023-X*.009));
  }
  if(x===10240&&(z===1144||z===2288)){
    for(let j=0;j<=32;j++)for(let i=0;i<13;i++){
      const k=j*33+i;
      heights[k]=quarry(x+i*40,z+j*35.75,heights[k]);
    }
  }
  return finishSurvey({...t,heights});
}
export function elevation(tile,x,z){
  const u=(x-tile.x)/40,v=(z-tile.z)/35.75;
  if(u<0||v<0||u>32||v>32)return 0;
  const i=Math.min(31,Math.floor(u)),j=Math.min(31,Math.floor(v)),a=u-i,b=v-j,k=j*33+i,H=tile.heights;
  return a+b<=1?H[k]*(1-a-b)+H[k+1]*a+H[k+33]*b:
    H[k+34]*(a+b-1)+H[k+1]*(1-b)+H[k+33]*(1-a);
}
