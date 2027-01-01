// A metric material field, not a second map. R = vegetation, G = existing
// public water mask, B = model coverage. Smooth in world space across all
// forty borders. Nothing from the reconnaissance ring enters this file.
export async function cover(sharp,blocks,shore,samples,path){
  const w=1280,h=715;
  const density=Buffer.alloc(w*h);
  function paint(x,z,r,value){
    for(let j=Math.max(0,Math.floor((z-r)/8));j<Math.min(h,(z+r)/8);j++)
    for(let i=Math.max(0,Math.floor((x-r)/8));i<Math.min(w,(x+r)/8);i++){
      const d=((8*i+4-x)**2+(8*j+4-z)**2)/r**2;
      if(d<1)density[j*w+i]=Math.max(density[j*w+i],value*Math.min(1,2*(1-d)));
    }
  }
  for(const block of blocks.values()){
    for(const [x,z,a,b]of block.buildings)paint(x,z,Math.max(a,b)*.62+51,255);
    for(const [d,x,z,a,b]of block.streets){
      const n=Math.ceil(Math.hypot(x-a,z-b)/13);
      for(let i=0;i<=n;i++)paint(x+(a-x)*i/n,z+(b-z)*i/n,d>5?41:24,255);
    }
    for(const [k,x,z,a]of block.details)paint(x,z,['rail','quay'].includes(k)?a*.5+35:49,255);
    for(const [x,z]of block.trees)paint(x,z,24,237);
  }
  const pixels=Buffer.alloc(shore.w*shore.h*3);
  const channel=async(b,s)=>sharp(b,{raw:{width:w,height:h,channels:1}}).blur(s).greyscale().raw().toBuffer();
  const [flora,model]=await Promise.all([channel(samples,2.1),channel(density,2.2)]);
  for(let j=0;j<shore.h;j++)for(let i=0;i<shore.w;i++){
    const k=j*shore.w+i,t=(j>>1)*w+(i>>1);
    pixels[3*k]=flora[t];pixels[3*k+1]=shore.wet[k];pixels[3*k+2]=model[t];
  }
  await sharp(pixels,{raw:{width:shore.w,height:shore.h,channels:3}}).png().toFile(path);
}

// Small mipmapped overview of the same public geometry. No photos, labels
// or hidden layers. R = tree crown, G = transport, B = built footprint.
export async function overview(sharp,blocks,path){
  const w=2560,h=1430,pixels=Buffer.alloc(w*h*3);
  function paint(x,z,rx,rz,a,k,value){
    const c=Math.cos(a),s=Math.sin(a);
    const dx=Math.abs(rx*c)+Math.abs(rz*s)+2,dz=Math.abs(rx*s)+Math.abs(rz*c)+2;
    for(let i=Math.max(0,Math.floor((x-dx)/4));i<Math.min(w,(x+dx)/4);i++)
    for(let j=Math.max(0,Math.floor((z-dz)/4));j<Math.min(h,(z+dz)/4);j++){
      const X=i*4+2-x,Z=j*4+2-z,u=X*c+Z*s,v=Z*c-X*s;
      const t=k?Math.min(rx-Math.abs(u),rz-Math.abs(v)):rx-Math.hypot(u,v);
      const n=(j*w+i)*3+k;
      const alpha=Math.max(0,Math.min(1,.5+t/4));
      pixels[n]=Math.max(pixels[n],alpha*value*(k?1:.86-.07*(u+v)/rx));
    }
  }
  for(const block of blocks.values()){
    for(const [x,z,r] of block.trees)paint(x,z,r*.43,r*.43,0,0,173+r*3);
    for(const [w,x,z,u,v] of block.streets)
      paint((x+u)/2,(z+v)/2,Math.hypot(u-x,v-z)/2+1,w*.5,Math.atan2(v-z,u-x),1,w>5?255:157);
    for(const [x,z,w,d,,,cut=0,a=0] of block.buildings)
      paint(x,z,w/2,d/2,a*Math.PI/180,2,cut?170:255);
    for(const [kind,x,z,len,a,width] of block.details)
      if(kind==='atc')paint(x,z,10,10,0,2,255);
      else if(kind==='runway'||kind==='taxi')paint(x,z,len/2,a/2,0,1,242);
      else if(['rail','quay','beam','jetty'].includes(kind))paint(x,z,len/2,(width||4)/2,a,1,206);
  }
  await sharp(pixels,{raw:{width:w,height:h,channels:3}}).png().toFile(path);
}
