// Coordinates follow the inner faces of the public v14 quay walls. Keep
// water continuous even where the aerial photograph shows a bridge deck.
export const canal=[
  // The breakwater stands in open water. The shoreline alpha contains
  // scattered beige islands representing its former overhead outline.
  [4254,2353,4280,2347,4424,2368,4541,2428,4567,2469,4549,2476,4499,2444,
   4430,2447,4391,2457,4350,2460,4331,2471,4262,2440,4254,2414],
  [3632,2901,4229,2901,4254,2888,4263,2870,4263,2547,4301,2547,4301,2936,3633,2936,3626,2929,3626,2907],
  [4174,2934,4213,2934,4213,3401,4220,3439,4227,3461,4249,3491,4279,3510,4503,3605,4778,3716,
   5119,3868,5481,4016,5592,4054,5588,4137,5481,4070,5119,3921,4830,3798,4555,3676,4234,3541,
   4201,3512,4185,3487,4177,3453,4174,3401]
];
export function waterways(mask){
  const w=2560,h=1430,wet=new Uint8Array(w*h),{width,height}=mask.info;
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const x=i*4+2,z=j*4+2;
    // Clear the dry imprint of the dam and its three spillways.
    const u=(x-1945.6)*.97437-(z-57)*.22495,v=(x-1945.6)*.22495+(z-57)*.97437;
    if(v>-53&&v<49&&u>-25&&u<57){wet[j*w+i]=255;continue;}
    const dock=x>=3600&&x<4348&&z>=2540&&z<=3412;
    // Remove the old dead end and pier shadows up to the natural beach.
    const cut=x>=5119&&x<5480&&Math.abs(z-3894-(x-5119)*.41)<72;
    const rock=Math.hypot((x-10240)/420,(z-2440)/293)<1.27;
    wet[j*w+i]=rock||dock||cut?0:mask.data[Math.floor(z/5720*height)*width+Math.floor(x/10240*width)];
  }
  for(const p of canal)for(let y=0;y<h;y++){
    const z=y*4+2,xs=[];
    for(let i=0;i<p.length;i+=2){
      const k=(i+2)%p.length,a=p[i+1],b=p[k+1];
      if((a>z)!==(b>z))xs.push(p[i]+(z-a)*(p[k]-p[i])/(b-a));
    }
    xs.sort((a,b)=>a-b);
    for(let i=0;i<xs.length;i+=2)wet.fill(255,y*w+Math.round(xs[i]/4),y*w+Math.round(xs[i+1]/4));
  }
  // The shoreline alpha contains an opaque trace of the long viaduct.
  // Restore the flow between its two surveyed abutments.
  for(let j=280;j<352;j++)for(let i=1220;i<1300;i++){
    const dx=i*4+2-4921,dz=j*4+2-1358;
    const t=(dx*242-dz*159)/(242**2+159**2);
    if(t>.06&&t<.94&&Math.abs(dx*159+dz*242)<289.6*15)wet[j*w+i]=255;
  }
  return {wet,w,h,at:(x,z)=>wet[Math.floor(z/4)*w+Math.floor(x/4)]>72};
}
