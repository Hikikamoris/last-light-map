import * as T from '../vendor/three-0.180.0/three.module.min.js';
import {random} from './finish.mjs';
import {UNIT,rad,clamp} from './projection.mjs';

// Seamless detail in local metric space. No screenshots, hidden atlas or photo
// resampling here. Channels represent soil, aggregate, lichen and debris.
function grit() {
  const size=256,n=size*size,seed=random(7012);
  const bytes=new Uint8Array(4*n),lattice=new Float32Array(n);
  for(let i=0;i<n;i++)lattice[i]=seed()-.5;
  function noise(x,z,period) {
    const u=x*period/size,v=z*period/size;
    const i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j;
    const sample=(x,z)=>lattice[x%period+(z%period)*size];
    return (sample(i,j)*(1-a)+sample(i+1,j)*a)*(1-b)+
      (sample(i,j+1)*(1-a)+sample(i+1,j+1)*a)*b;
  }
  for(let i=0;i<n;i++) {
    const x=i%size,z=Math.floor(i/size);
    const v=noise(x,z,4)*.69+noise(x,z,8)*.46+noise(x,z,16)*.28+noise(x,z,32)*.17;
    bytes[i*4]=clamp(128+190*v,0,255);
    bytes[i*4+1]=clamp(124+(seed()+seed()-1)*125+noise(x,z,88)*55,0,255);
    bytes[i*4+2]=clamp(127+noise(x,z,48)*105+noise(x,z,97)*142+lattice[i]*85,0,255);
    bytes[i*4+3]=seed()<.047?Math.floor(69+seed()*185):3;
  }
  const tex=new T.DataTexture(bytes,size,size);
  tex.minFilter=T.LinearMipmapLinearFilter;tex.magFilter=T.LinearFilter;
  tex.wrapS=tex.wrapT=T.RepeatWrapping;
  tex.generateMipmaps=true;tex.needsUpdate=true;
  return tex;
}

// Snapped, camera-independent contact field. Each mesh only sees this small
// near-field texture, never an additional full-resolution copy of the atlas.
export function landscape(p,phone) {
  const image=document.createElement('canvas'),size=phone?768:1024;
  image.width=image.height=size;
  const g=image.getContext('2d',{alpha:false});
  const field=new T.CanvasTexture(image);
  field.flipY=false;field.generateMipmaps=false;field.minFilter=T.LinearFilter;
  const noise=grit(),box=new T.Vector4(0,0,.001,0);
  const shadow=document.createElement('canvas');
  shadow.width=shadow.height=48;
  const ctx=shadow.getContext('2d');
  const gradient=ctx.createRadialGradient(24,24,1,24,24,24);
  gradient.addColorStop(0,'#ff003e');gradient.addColorStop(.24,'#ae005bd1');
  gradient.addColorStop(.72,'#69005161');gradient.addColorStop(1,'#34003a00');
  ctx.fillStyle=gradient;ctx.fillRect(0,0,48,48);
  let signature='';
  function update(cells) {
    const strength=clamp((p.zoom-3.52)/.67,0,1);
    box.w=strength;
    if(!strength)return;
    const radius=UNIT*Math.hypot(p.w,p.h/p.ct)/p.scale*.7+140;
    const extent=2**Math.ceil(Math.log2(Math.max(512,radius*2)));
    const hop=extent/8;
    const x=Math.round(p.x*UNIT/hop)*hop-extent*.5;
    const z=Math.round(p.z*UNIT/hop)*hop-extent*.5;
    const next=[x,z,extent,...cells.map(c=>c.id).sort()].join('/');
    if(signature===next)return;
    signature=next;
    box.set(x,z,1/extent,strength);
    g.setTransform(1,0,0,1,0,0);
    g.fillStyle='black';g.fillRect(0,0,size,size);
    const ratio=size/extent;
    g.setTransform(ratio,0,0,ratio,-x*ratio,-z*ratio);
    for(const c of cells)for(const [a,b,h] of c.trees) {
      const r=h*.51;
      if(a<x-r||a>x+extent+r||b<z-r||b>z+extent+r)continue;
      g.drawImage(shadow,a-r,b-r,r*2,r*2);
    }
    for(const c of cells){
      for(const [a,b,w,d,,kind,cut,rotation] of c.buildings) {
        g.save();g.translate(a,b);g.rotate(rad(rotation||0));
        const apron=kind==='M'||kind==='F'?6.5:3.85;
        for(const [r,color] of [[apron+3,'#20180355'],[apron,'#288005a2'],[2.4,'#598002db'],[1.16,'#a69200'],[.47,'#ee9700']]) {
          g.fillStyle=color;
          g.fillRect(-w*.5-r,-d*.5-r,w+2*r,d+2*r);
        }
        g.restore();
      }
      for(const [kind,a,b,angle,depth] of c.details) {
        if(kind==='yard'){
          g.save();g.globalCompositeOperation='lighten';
          for(const [r,color] of [[4.8,'#12860031'],[2.8,'#259400b4'],[.93,'#20ff06']]){
            g.fillStyle=color;
            g.fillRect(a-angle*.5-r,b-depth*.5-r,angle+2*r,depth+2*r);
          }
          g.restore();continue;
        }
        if(kind!=='bus'&&kind!=='car')continue;
        g.save();g.translate(a,b);g.rotate(rad(angle));
        const w=kind==='bus'?11:6;
        g.fillStyle='#387c01e8';g.fillRect(-w,-3.3,2*w,6.6);
        g.scale(kind==='bus'?3.3:1.85,1);g.drawImage(shadow,-5,-5,10,10);
        g.restore();
      }
    }
    field.needsUpdate=true;
  }
  function bind(mat) {
    mat.onBeforeCompile=shader=>{
      shader.uniforms.contactField={value:field};
      shader.uniforms.contactBox={value:box};
      shader.uniforms.landGrit={value:noise};
      shader.vertexShader='varying vec2 worldXZ;\n'+shader.vertexShader
        .replace('#include <begin_vertex>','#include <begin_vertex>\nworldXZ=position.xz;');
      shader.fragmentShader='varying vec2 worldXZ;uniform sampler2D contactField,landGrit;uniform vec4 contactBox;\n'+shader.fragmentShader
        .replace('#include <map_fragment>',`
          #include <map_fragment>
          if (contactBox.w > .001) {
            vec2 uv=(worldXZ-contactBox.xy)*contactBox.z;
            vec3 f=texture2D(contactField,uv).rgb;
            float margin=min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y));
            f*=smoothstep(0.,.04,margin);
            vec4 dirt=texture2D(landGrit,worldXZ*.052);
            vec4 wear=texture2D(landGrit,worldXZ.yx*.013);
            float fleck=(dirt.g-.5)*.51+(dirt.b-.5)*.42+(dirt.r-.5)*.38;
            vec3 tone=diffuseColor.rgb;
            float green=smoothstep(.001,.036,tone.g-tone.b);
            vec3 soil=mix(vec3(.051,.052,.035),vec3(.155,.121,.078),wear.r)
              +vec3(.023,.037,.015)*(wear.b-.5);
            vec2 pavement=abs(fract(worldXZ*vec2(.172,.214))-.5);
            float joint=smoothstep(.454,.493,max(pavement.x,pavement.y));
            vec3 dust=vec3(.161,.143,.120)*(.73+wear.g*.54-joint*.23);
            tone=mix(tone,soil,clamp(green*.26+f.b,0.,.72));
            tone=mix(tone,dust,min(1.,f.g*1.135));
            tone+=vec3(.052,.042,.032)*dirt.a*max(f.g,green);
            tone*=(1.+fleck*mix(.19,1.05,max(f.g,green)))*(1.-f.r*.81);
            diffuseColor.rgb=mix(diffuseColor.rgb,tone,contactBox.w);
          }
        `);
    };
  }
  return {update,bind,reset(){signature='';box.w=0;},dispose(){noise.dispose();field.dispose();}};
}
