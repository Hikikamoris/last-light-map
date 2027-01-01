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
  let seed=(x*5741+z*7177+173)|0;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let j=4;j<h-9;j+=7)for(let i=4;i<w-9;i+=7){
    const u=i+Math.floor(rand()*6),v=j+Math.floor(rand()*6);
    let lo=255,hi=0,green=0,wet=0,paved=0;
    for(let a=-2;a<=2;a++)for(let d=-2;d<=2;d++){
      const k=((v+a)*w+u+d)*4;
      green+=mask[k];wet+=mask[k+1];paved+=mask[k+2];
      lo=Math.min(lo,rgba[k+1]);hi=Math.max(hi,rgba[k+1]);
    }
    if(wet||paved>480||green<2300||lo>55||hi-lo<17)continue;
    const cx=x+u*step,cz=z+v*step;
    if(buildings.some(([a,b,c,d])=>Math.abs(cx-a)<c/2+5&&Math.abs(cz-b)<d/2+5))continue;
    trees.push([cx,cz,Math.round((hi-lo>30?12:6)+rand()*9)]);
  }
  // 40 x 32 terrain cells. The outer ring and all water are at datum,
  // so adjacent sectors loaded independently always meet.
  const heights=new Float32Array(41*33);
  for(let j=1;j<32;j++)for(let i=1;i<40;i++){
    const u=Math.floor(i*w/40),v=Math.floor(j*h/32);
    let dry=1;
    const r=Math.ceil(w/40);
    for(let a=-r;a<=r&&dry;a+=2)for(let b=-r;b<=r;b+=2){
      if(mask[4*((v+a)*w+u+b)+1]){dry=0;break;}
    }
    const X=x+i*32,Z=z+j*35.75;
    heights[j*41+i]=dry*Math.min(1,i/3,(40-i)/3,j/3,(32-j)/3)*
      (3.4+1.6*Math.sin(X*.016+Z*.013)+1.4*Math.cos(Z*.023-X*.009));
  }
  return {x,z,w,h,mask,trees,buildings,heights};
}
export function elevation(tile,x,z){
  const u=(x-tile.x)/32,v=(z-tile.z)/35.75;
  if(u<=0||v<=0||u>=40||v>=32)return 0;
  const i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j,k=j*41+i,H=tile.heights;
  return a+b<=1?H[k]*(1-a-b)+H[k+1]*a+H[k+41]*b:
    H[k+42]*(a+b-1)+H[k+1]*(1-b)+H[k+41]*(1-a);
}
