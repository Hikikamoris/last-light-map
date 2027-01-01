import {random} from './finish.mjs';
import {Projection,WIDTH,HEIGHT,clamp,smooth} from './projection.mjs';

// Each particle follows a trajectory in the same XYZ coordinates as the roofs.
// Project them in a separate transparent surface so the static WebGL city
// (including its shadow map) never has to be drawn on each puff or wave.
const emitters=[
  [255.5,299.6,1,1,9],[756.7,508.8,.77,.69,42],
  [219.8,166.7,.58,0,53],[508.6,217.7,.67,0,71]
].map(([x,y,size,heat,seed])=>({
  x:326.726+x*.3536,z:239.038+y*.3536,size,heat,seed
}));
function surface(n) {
  const c=document.createElement('canvas');
  c.width=c.height=n;return c;
}
function puff(seed,color) {
  const c=surface(112),g=c.getContext('2d'),rng=random(seed);
  for(let i=0;i<66;i++){
    const a=6.28*rng(),d=34*Math.sqrt(rng());
    const x=56+Math.cos(a)*d,y=56+Math.sin(a)*d;
    const r=5+rng()*15;
    const f=g.createRadialGradient(x,y,0,x,y,r);
    f.addColorStop(0,color+'93');f.addColorStop(.42,color+'69');f.addColorStop(1,color+'00');
    g.fillStyle=f;g.fillRect(x-r,y-r,r*2,r*2);
  }
  return c;
}
function flames(){
  const c=surface(128),ctx=c.getContext('2d');
  const g=ctx.createRadialGradient(64,64,1,64,64,62);
  for(const [key,color] of [[0,'#fff2cdef'],[.057,'#ffb354e3'],[.16,'#f77c28a4'],[.46,'#fa611524'],[1,'#ed4d0000']])g.addColorStop(key,color);
  ctx.fillStyle=g;ctx.fillRect(0,0,128,128);
  return c;
}
function smoke(ctx,p,e,t,sprites) {
  const {x,z,seed,size,heat}=e,base=p.ground.height(x,z)+.39;
  const [u,v]=p.project(x,z,base);
  const a=p.scale*size;
  if(u < -a*32||v < -a*33||u>p.w+a*31||v>p.h+a*35)return false;
  if(heat>0) {
    ctx.globalCompositeOperation='lighter';
    for(let i=0;i<8;i++){
      const dx=Math.cos(seed+i*6.9)*.81,dz=Math.sin(seed+i*7.33)*.57;
      const h=(.12+.56*Math.sin(t*7.1+1.67*i)**2)*heat;
      const [x0,z0]=p.project(x+dx+.19*h,z+dz,base+.43+h);
      const q=a*heat*(i?1.32:4.37);
      ctx.globalAlpha=i?.49:.38;
      ctx.drawImage(sprites[3],x0-q*.5,z0-q*.94,q,q*1.72);
    }
    ctx.globalCompositeOperation='source-over';
  }
  for(let i=0;i<52;i++){
    const f=(t*.081+i/52+seed/13)%1;
    const drift=f*f*17.4,swirl=Math.sin(t*.52+f*10+seed);
    const dx=size*(drift+(.42+f*1.8)*Math.cos(i*13.47)+2.22*f*swirl);
    const dz=size*(-drift*.48+(.57+f*2.35)*Math.sin(i*17.23)+swirl*.4);
    const height=base+size*(.84+f*19.7+.61*Math.sin(i+f));
    const [sx,sy]=p.project(x+dx,z+dz,height);
    const w=a*(2.5+f*13)*(.72+.42*Math.sin(i*19)**2);
    ctx.globalAlpha=smooth(f/.19)*(1-smooth((f-.07)/.93))*(heat?.43:.29)*(.84+.13*Math.cos(i));
    ctx.drawImage(sprites[i%3],sx-w/2,sy-w*.52,w,w*1.12);
  }
  ctx.globalAlpha=1;
  return true;
}
export function atmosphere(map,source,phone) {
  const p=new Projection(source.ground);
  const canvas=surface(1),ctx=canvas.getContext('2d');
  canvas.className='dei-weather';canvas.setAttribute('aria-hidden','true');
  map.getPane('mapPane').append(canvas);
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  let stopped=false,awake=false,timer,water,crest,cloud,wave,wetPrefix,ratio=1,sprites,signature='',wet=false;
  async function asset(name) {
    const img=new Image();
    img.src=new URL(name==='cover.png'?'./cover.png':'../assets/atmosphere/'+name,import.meta.url);
    try{await img.decode();return img;}catch{return null;}
  }
  const screen=()=>document.hidden||!awake||stopped;
  const plane=()=>ctx.setTransform(...p.matrix(0,0).map(x=>x*ratio));
  function stencil() {
    if(!water||!crest||motion.matches)return;
    // Build an integral image once. Never read a canvas back while dragging.
    // False positives at the corners are fine: waves still use the exact mask.
    const cols=water.width,rows=water.height,stride=cols+1;
    if(!wetPrefix) {
      const sample=surface(cols);sample.height=rows;
      const g=sample.getContext('2d',{willReadFrequently:true});
      g.drawImage(water,0,0);
      const pixels=g.getImageData(0,0,cols,rows),data=pixels.data;
      wetPrefix=new Uint32Array(stride*(rows+1));
      for(let y=0;y<rows;y++){
        let n=0;
        for(let x=0;x<cols;x++){
          const i=4*(y*cols+x);
          // Green is the same shoreline used for terrain, boats and vegetation.
          data[i+3]=data[i+1];
          if(data[i+3])n++;
          wetPrefix[(y+1)*stride+x+1]=wetPrefix[y*stride+x+1]+n;
        }
      }
      // Keep a decoded GPU source. The browser may evict the PNG decode
      // between masked draws, synchronously stalling the next flame sprite.
      const mask=surface(cols);mask.height=rows;
      mask.getContext('2d').putImageData(pixels,0,0);
      water=mask;sample.width=sample.height=1;
    }
    const b=p.box(2);
    const l=clamp(Math.floor(b.x0*cols/WIDTH)-1,0,cols),r=clamp(Math.ceil(b.x1*cols/WIDTH)+1,0,cols);
    const t=clamp(Math.floor(b.z0*rows/HEIGHT)-1,0,rows)*stride,bottom=clamp(Math.ceil(b.z1*rows/HEIGHT)+1,0,rows)*stride;
    wet=wetPrefix[bottom+r]-wetPrefix[bottom+l]>wetPrefix[t+r]-wetPrefix[t+l];
  }
  function waves(t) {
    if(!wet)return;
    function flow(scale,dx,dz,opacity) {
      const s=scale*Math.max(44/p.scale,86)/wave.width;
      const m=new DOMMatrix().translate((t*dx)%(s*wave.width),(t*dz)%(s*wave.height)).scale(s);
      crest.setTransform(m);ctx.globalAlpha=opacity;ctx.fillStyle=crest;
      ctx.fillRect(0,0,WIDTH,HEIGHT);
    }
    flow(1,.1,.19,.38);flow(1.77,-.05,.11,.25);
    ctx.globalAlpha=1;
    ctx.globalCompositeOperation='destination-in';
    ctx.drawImage(water,0,0,WIDTH,HEIGHT);
    ctx.globalCompositeOperation='source-over';
  }
  let painted=false;
  function clouds(t){
    if(!cloud)return;
    const cycle=Math.floor((t+42)/138),age=(t+42)%138;
    if(age>=102)return;
    const x=-220+18.5*age,z=[250,96,402,492,180,95][cycle%6]+age*.9;
    const a=Math.min(1,age/10,(102-age)/14)*clamp((5.5-p.zoom)*.32,.16,1);
    ctx.save();ctx.beginPath();ctx.rect(0,0,WIDTH,HEIGHT);ctx.clip();
    for(const [dx,dz,w,opacity] of [[0,0,278,.17],[-118,40,135,.11],[166,-36,104,.09]]) {
      const h=w*cloud.height/cloud.width;
      const [u,v]=p.project(x+dx,z+dz,0);
      if(u<-w*p.scale||u>p.w+w*p.scale||v<-w*p.scale||v>p.h+w*p.scale)continue;
      painted=true;ctx.globalAlpha=a*opacity;ctx.drawImage(cloud,x+dx-w/2,z+dz-h/2,w,h);
    }
    ctx.restore();
  }
  function render() {
    clearTimeout(timer);
    if(screen())return;
    const still=motion.matches,t=still?2.36:performance.now()/1000;
    if(painted){ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);}
    painted=!still&&wet;
    if(!still) {plane();waves(t);clouds(t);}
    let active=false;
    if(p.zoom>=1.15) {
      ctx.setTransform(ratio,0,0,ratio,0,0);
      for(const e of emitters) {
        const [u,v]=p.project(e.x,e.z),m=p.scale*36;
        if(u < -m||u>p.w+m||v < -m||v>p.h+m)continue;
        painted=true;
        sprites??=[puff(2,'#262522'),puff(3,'#45403a'),puff(8,'#615a53'),flames()];
        active=smoke(ctx,p,e,t,sprites)||active;
      }
    }
    if(!still)timer=setTimeout(render,active?(phone?83:50):wet?(phone?106:74):220);
  }
  function move() {
    if(stopped)return;
    const s=[source.x,source.z,source.level,source.zoom,source.yaw,source.tilt,source.w,source.h].join('/');
    if(awake&&signature===s)return;
    awake=true;signature=s;
    Object.assign(p,source);
    ratio=Math.min(1.2,Math.sqrt((phone?495000:1450000)/(p.w*p.h)));
    const w=Math.round(p.w*ratio),h=Math.round(p.h*ratio);
    if(canvas.width!==w||canvas.height!==h) {
      canvas.width=w;canvas.height=h;
      canvas.style.width=p.w+'px';canvas.style.height=p.h+'px';
    }
    stencil();render();
  }
  Promise.all(['cover.png','wind-ripples.png','cloud-wisp.png'].map(asset)).then(images=>{
    if(stopped)return;
    [water,wave,cloud]=images;
    if(wave){
      const texture=surface(wave.width);texture.height=wave.height;
      texture.getContext('2d').drawImage(wave,0,0);
      crest=ctx.createPattern(texture,'repeat');
    }
    if(awake){stencil();render();}
  });
  const reset=()=>{if(awake){stencil();render();}};
  motion.addEventListener('change',reset);
  function sleep(){awake=false;clearTimeout(timer);}
  function destroy(){stopped=true;sleep();motion.removeEventListener('change',reset);canvas.remove();}
  return {move,sleep,destroy};
}
