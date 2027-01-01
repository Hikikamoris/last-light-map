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
