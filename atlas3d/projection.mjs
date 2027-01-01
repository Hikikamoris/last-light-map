import {quarry} from './benches.mjs';
// LatLng and saved DEI positions stay in Leaflet's original Simple CRS.
// X east, Z south, height up. Eight model units per map unit (the detail atlas).
export const WIDTH = 1280, HEIGHT = 715, UNIT = 8;
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const smooth = x => { x = clamp(x, 0, 1); return x*x*(3-2*x); };
export const rad = angle => angle * Math.PI / 180;
export const cols = 256, rows = 160;
export const cellX = WIDTH / cols, cellZ = HEIGHT / rows;

// No survey heights exist. This is a conservative visual reconstruction from
// the public shoreline mask. The private ring has no mesh or height samples.
export class Ground {
  constructor(wet = () => false) {
    const stride = cols+1;
    this.samples = new Float32Array(stride*(rows+1));
    let dry = new Float32Array(this.samples.length);
    for(let j=0; j<=rows; j++) for(let i=0; i<=cols; i++) {
      const x = i*cellX, z = j*cellZ;
      dry[j*stride+i] = i && j && i<cols && j<rows && !wet(x,z) ? 1 : 0;
    }
    const land = dry.slice();
    for(let pass=0; pass<10; pass++) {
      const next = new Float32Array(dry.length);
      for(let j=1; j<rows; j++) for(let i=1; i<cols; i++) {
        const k = j*stride+i;
        next[k]=(4*dry[k]+dry[k-1]+dry[k+1]+dry[k-stride]+dry[k+stride])/8;
      }
      dry=next;
    }
    for(let j=1; j<rows; j++) for(let i=1; i<cols; i++) {
      const x = i*cellX, z = j*cellZ, k=j*stride+i;
      const city=smooth(Math.max(Math.abs(x-391)-150, Math.abs(z-328)-121)/74);
      const low=1.35+.44*Math.sin(x*.042-z*.014)+.22*Math.sin(z*.036+x*.03);
      const hill=2.35+1.18*Math.cos(x*.033-z*.011)+.81*Math.sin(z*.047+x*.018)+.39*Math.cos(z*.077+x*.059);
      const banks=smooth((dry[k]-.32)/.68);
      this.samples[k] = (land[k]?1:0)*Math.min(.48*dry[k]+3.7*banks,low+(hill-low)*city) *
        smooth(Math.min(x,z,WIDTH-x,HEIGHT-z)/38);
    }
    // The DEM cells are wider than the canal. Level the lock approaches
    // and quay foundations so a single dry sample cannot pierce the deck.
    const stretches=[[3640,2918,4282,2918],[4194,2920,4194,3390],
      [4194,3390,4234,3498],[4234,3498,4795,3753],[4795,3753,5530,4063]];
    for(let j=77;j<118;j++)for(let i=87;i<143;i++){
      const x=i*cellX*UNIT,z=j*cellZ*UNIT;
      for(const [a,b,c,d] of stretches){
        const u=c-a,v=d-b,t=clamp(((x-a)*u+(z-b)*v)/(u*u+v*v),0,1);
        const distance=Math.hypot(x-a-u*t,z-b-v*t);
        if(distance<130)this.samples[j*stride+i]*=smooth((distance-64)/66);
      }
    }
    // Grade the runway on the shared terrain grid, feathering into the apron.
    for(let j=83;j<=94;j++)for(let i=1;i<=49;i++){
      const k=j*stride+i;
      const weight=smooth(Math.min(i/4,(49-i)/4,(j-83)/4,(94-j)/4));
      this.samples[k]+=(1.68-this.samples[k])*weight;
    }
    // Enforce an invertible slope at the steepest allowed camera angle.
    for(let pass=0;pass<6;pass++) {
      for(let k=1; k<this.samples.length-1; k++){
        if(k<stride || k>=this.samples.length-stride)continue;
        this.samples[k]=Math.min(this.samples[k],.69+Math.min(this.samples[k-1],this.samples[k+1],
          this.samples[k-stride],this.samples[k+stride]));
      }
    }
    for(let j=60;j<=78;j++)for(let i=244;i<=cols;i++){
      const k=j*stride+i;
      this.samples[k]=quarry(i*40,j*35.75,this.samples[k]*UNIT)/UNIT;
    }
  }
  height(x,z) {
    if (x<=0 || z<=0 || z>=HEIGHT) return 0;
    // Continue the public lip through the same triangular grid even when
    // the neighbouring sector is unloaded (including in the mesh worker).
    if(x>WIDTH){
      if(x>WIDTH+65||z<268||z>353)return 0;
      const i=Math.floor(x/cellX),j=Math.floor(z/cellZ),a=x/cellX-i,b=z/cellZ-j;
      const q=(u,v)=>quarry(u*40,v*35.75,0)/UNIT;
      return a+b<=1?q(i,j)*(1-a-b)+q(i+1,j)*a+q(i,j+1)*b:
        q(i+1,j+1)*(a+b-1)+q(i+1,j)*(1-b)+q(i,j+1)*(1-a);
    }
    const u=x/cellX, v=z/cellZ, i=Math.min(cols-1,Math.floor(u)), j=Math.floor(v), s=cols+1;
    const a=u-i,b=v-j,k=j*s+i, h=this.samples;
    // Exact barycentric interpolation on the same triangles as the WebGL mesh.
    return a+b<=1 ? h[k]*(1-a-b)+h[k+1]*a+h[k+s]*b :
      h[k+s+1]*(a+b-1)+h[k+1]*(1-b)+h[k+s]*(1-a);
  }
  static async publicAtlas() {
    const img = new Image();
    img.src = new URL('./cover.png?v=flow1',import.meta.url).href;
    try {
      await img.decode();
      const c=document.createElement('canvas');
      c.width=cols+1; c.height=rows+1;
      const ctx=c.getContext('2d',{willReadFrequently:true});
      ctx.drawImage(img,.5,.5,cols,rows);
      const pixels=ctx.getImageData(0,0,c.width,c.height).data;
      return new Ground((x,z)=>pixels[4*(Math.round(z/cellZ)*(cols+1)+Math.round(x/cellX))+1]>70);
    } catch {
      const flat=new Ground();
      flat.samples.fill(0);
      return flat;
    }
  }
}

export class Projection {
  constructor(ground) { this.ground=ground; }
  set(x,z,zoom,yaw,tilt,w,h) {
    Object.assign(this,{x,z,zoom,yaw,tilt,w,h});
    this.scale=2**zoom;
    this.level=this.ground.height(x,z);
    this.c=Math.cos(rad(yaw)); this.s=Math.sin(rad(yaw));
    this.ct=Math.cos(rad(tilt)); this.st=Math.sin(rad(tilt));
    return this;
  }
  project(x,z,level=this.ground.surfaceHeight?.(x,z)??this.ground.height(x,z)) {
    const dx=x-this.x, dz=z-this.z;
    return [this.w/2+(this.c*dx-this.s*dz)*this.scale,
      this.h/2+((this.s*dx+this.c*dz)*this.ct-(level-this.level)*this.st)*this.scale];
  }
  // Returns the new pivot for a drag as well as a point under the pointer.
  offset(x,z,dx,dy) {
    const h=this.ground.height(x,z), u=dx/this.scale, v=dy/(this.scale*this.ct);
    const baseX=x+u*this.c+v*this.s,baseZ=z-u*this.s+v*this.c;
    let a=baseX, b=baseZ;
    if(!this.st)return [a,b];
    for(let i=0;i<60;i++) {
      const d=(this.ground.height(a,b)-h)*this.st/this.ct;
      const nx=baseX+d*this.s,nz=baseZ+d*this.c;
      if(Math.abs(nx-a)+Math.abs(nz-b)<1e-8)break;
      a=nx; b=nz;
    }
    return [a,b];
  }
  unproject(px,py) { return this.offset(this.x,this.z,px-this.w/2,py-this.h/2); }
  // Steep faces can intersect an orthographic ray more than once.
  // Choose the frontmost hit for editing. Dragging uses the smooth pivot.
  pick(px,py){
    const hit=this.unproject(px,py),[x,z]=hit;
    if(!this.st||!this.ground.pit?.size||Math.abs(x-1280)>82||Math.abs(z-310)>57)return hit;
    const level=this.ground.height(x,z),dx=this.s*this.st/this.ct,dz=this.c*this.st/this.ct;
    const above=h=>h>this.ground.surfaceHeight(x+(h-level)*dx,z+(h-level)*dz);
    for(let low=4.5;low>=-14;low-=.125)if(!above(low)){
      let high=low+.125;
      for(let i=0;i<20;i++){
        const mid=(low+high)*.5;
        if(above(mid))high=mid;else low=mid;
      }
      return [x+(low-level)*dx,z+(low-level)*dz];
    }
    return hit;
  }
  box(pad=0) {
    const corners=[[-pad,-pad],[this.w+pad,-pad],[-pad,this.h+pad],[this.w+pad,this.h+pad]];
    // Heights vary between -14 and 4.2 units, including between the four rays.
    let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity;
    for(const [a,b] of corners) for(const level of [-14,4.2]){
      const u=(a-this.w/2)/this.scale, v=((b-this.h/2)/this.scale+(level-this.level)*this.st)/this.ct;
      const x=this.x+u*this.c+v*this.s, z=this.z-u*this.s+v*this.c;
      x0=Math.min(x,x0);x1=Math.max(x,x1);z0=Math.min(z,z0);z1=Math.max(z,z1);
    }
    return {x0,z0,x1,z1};
  }
  // Flat sectors and the existing SVG reconnaissance mask use the exact same basis.
  matrix(x,z,units=1) {
    const [left,top]=this.project(x,z,0), a=this.scale/units;
    return [this.c*a,this.s*this.ct*a,-this.s*a,this.c*this.ct*a,left,top];
  }
}
