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
export function landscape(p,phone,invalidate) {
  let alive=true,changed=false;
  const coverage={value:0};
  const cover=new T.TextureLoader().load(new URL('./cover.png',import.meta.url).href,()=>{
    if(!alive){cover.dispose();return;}
    coverage.value=1;changed=true;invalidate();
  });
  cover.flipY=false;cover.generateMipmaps=false;cover.minFilter=T.LinearFilter;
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
  gradient.addColorStop(0,'#d0004f');gradient.addColorStop(.24,'#78006dca');
  gradient.addColorStop(.72,'#3a005a71');gradient.addColorStop(1,'#21003500');
  ctx.fillStyle=gradient;ctx.fillRect(0,0,48,48);
  let signature='';
  const covered=new Map();
  function update(cells) {
    const strength=clamp((p.zoom-3.16)/.89,0,1);
    box.w=strength;
    if(!strength)return;
    const radius=UNIT*Math.hypot(p.w,p.h/p.ct)/p.scale*.7+140;
    const extent=2**Math.ceil(Math.log2(Math.max(512,radius*2)));
    const hop=extent/8;
    const x=Math.round(p.x*UNIT/hop)*hop-extent*.5;
    const z=Math.round(p.z*UNIT/hop)*hop-extent*.5;
    // Turning in place only changes which cells are visible. Reuse
    // contacts for the same snapped square until new objects enter it.
    const next=[x,z,extent].join('/');
    if(signature!==next){covered.clear();signature=next;}
    else if(cells.every(c=>covered.has(c.id)))return;
    for(const c of cells)covered.set(c.id,c);
    cells=[...covered.values()];
    box.set(x,z,1/extent,strength);
    g.setTransform(1,0,0,1,0,0);
    g.fillStyle='black';g.fillRect(0,0,size,size);
    const ratio=size/extent;
    g.setTransform(ratio,0,0,ratio,-x*ratio,-z*ratio);
    // A soft gravel verge replaces photographic highlights below modelled
    // kerbs. Group by width, so a busy crossing only needs a few strokes.
    const roads=new Map();
    for(const cell of cells)for(const [width,a,b,u,v,,,,,dirt] of cell.streets) {
      if(dirt||width<=5)continue;
      if(!roads.has(width))roads.set(width,new Path2D());
      const road=roads.get(width);
      road.moveTo(a,b);road.lineTo(u,v);
    }
    g.save();g.lineCap='round';g.globalCompositeOperation='lighten';
    for(const [w,path] of roads)for(const [extra,color] of [[17,'#020a02'],[13,'#0c2104'],[10,'#163d03'],[7,'#235404']]){
      g.lineWidth=w+extra;g.strokeStyle=color;g.stroke(path);
    }
    g.restore();
    for(const c of cells)for(const [a,b,h] of c.trees) {
      const r=h*.64;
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
      for(const [kind,a,b,angle,depth,rot] of c.details) {
        if(kind==='yard'){
          g.save();g.globalCompositeOperation='lighten';
          for(const [r,color] of [[4.8,'#12860031'],[2.8,'#259400b4'],[.93,'#20ff06']]){
            g.fillStyle=color;
            g.fillRect(a-angle*.5-r,b-depth*.5-r,angle+2*r,depth+2*r);
          }
          g.restore();continue;
        }
        if(['ward','canvas','tent','crate','excavator','haul','logs','switchyard','plane'].includes(kind)) {
          const item=kind==='plane'?[42,38]:[angle,depth];
          const rotation=rad(rot||0);
          g.save();g.translate(a,b);g.rotate(rotation);
          const w=item[0]*.5,h=item[1]*.5;
          for(const [d,shade] of [[4,'#1b28142b'],[2.2,'#275e1d78'],[.87,'#442d31da'],[0,'#641a3bee']]) {
            g.fillStyle=shade;g.fillRect(-w-d,-h-d,2*(w+d),2*(h+d));
          }
          g.restore();continue;
        }
        if(kind==='rubble'||kind==='shell'){
          const wreck=kind==='shell',r=wreck?angle*.94:angle*.59;
          g.save();g.translate(a,b);g.rotate(rad(rot));g.scale(1,(depth+(wreck?5:3))/angle);
          const shade=g.createRadialGradient(0,0,r*.26,0,0,r);
          shade.addColorStop(0,wreck?'#d8ec09':'#a3680d');
          shade.addColorStop(.64,wreck?'#a1f111fe':'#9a5706da');
          shade.addColorStop(1,wreck?'#64fd1100':'#6b4c1100');
          g.fillStyle=shade;g.fillRect(-r,-r,r*2,r*2);g.restore();continue;
        }
        if(kind==='wreck') {
          // A single wreck is part of the survey. Replace the old rotor
          // silhouette on the terrain with feathered, churned earth.
          g.save();g.translate(a,b);g.rotate(rad(rot));g.scale(1.05,1);
          const wash=(x,z,r)=>{
            const shade=g.createRadialGradient(x,z,r*.72,x,z,r);
            shade.addColorStop(0,'#1bffff');shade.addColorStop(1,'#00ffff00');
            g.fillStyle=shade;g.fillRect(x-r,z-r,r*2,r*2);
          };
          wash(0,0,66);wash(43,2,38);wash(62,2,22);
          g.restore();continue;
        }
        if(kind==='mast') {
          // Remove the leaning silhouette baked into the old public island photograph.
          // Blue values over .55 mark a displacement inside this same public tile.
          g.save();g.translate(a,b);g.globalCompositeOperation='lighten';
          g.strokeStyle='#0000ff';g.lineCap='round';
          for(const [x,z,u,v,width] of [[-.7,-140,-.7,-88,14],[1,-87,1,-6,27],
              [-5,-81,-46,-7,7],[4,-81,46,-11,7],[-1,-37,-43,-7,4],
              [-71,-120,-70,-66,6],[-46,-9,-46,-7,16]]) {
            g.beginPath();g.moveTo(x,z);g.lineTo(u,v);g.lineWidth=width;g.stroke();
          }
          g.restore();continue;
        }
        if(kind==='dish'||kind==='tank') {
          g.save();g.fillStyle='#267620';g.beginPath();g.arc(a,b,angle+1.4,0,2*Math.PI);g.fill();
          g.restore();continue;
        }
        if(kind!=='bus'&&kind!=='car')continue;
        g.save();g.translate(a,b);g.rotate(rad(angle));
        const w=kind==='bus'?11:6;
        const edge=g.createRadialGradient(0,0,.4,0,0,1.22);
        edge.addColorStop(0,'#5de501');edge.addColorStop(.68,'#32da01f0');edge.addColorStop(1,'#2fd10100');
        g.save();g.scale(w,4.62);g.fillStyle=edge;g.fillRect(-1.22,-1.22,2.44,2.44);g.restore();
        g.scale(kind==='bus'?3.3:1.85,1);g.drawImage(shadow,-5,-5,10,10);
        g.restore();
      }
    }
    field.needsUpdate=true;
  }
  function bind(mat,tile) {
    mat.onBeforeCompile=shader=>{
      shader.uniforms.contactField={value:field};
      shader.uniforms.atlasStep={value:new T.Vector2(1/(tile.width*UNIT),-1/(tile.depth*UNIT))};
      shader.uniforms.contactBox={value:box};
      shader.uniforms.landGrit={value:noise};
      shader.uniforms.surfaceZones={value:cover};
      shader.uniforms.zonesReady=coverage;
      shader.vertexShader='varying vec2 worldXZ;\n'+shader.vertexShader
        .replace('#include <begin_vertex>','#include <begin_vertex>\nworldXZ=position.xz;');
      shader.fragmentShader='varying vec2 worldXZ;uniform sampler2D contactField,landGrit,surfaceZones;uniform float zonesReady;uniform vec4 contactBox;uniform vec2 atlasStep;\n'+shader.fragmentShader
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
            if(f.b>.01 && f.g>.012 && distance(worldXZ,vec2(2115.,3751.))<94.){
              float soot=1.-smoothstep(8.,49.,distance(worldXZ,vec2(2115.,3751.))+wear.b*13.);
              vec3 churn=mix(vec3(.093,.083,.061),vec3(.022,.019,.016),soot)*(.63+.62*wear.r+fleck);
              tone=mix(tone,churn,smoothstep(.03,.72,f.b));
              f=vec3(.14*soot,.0,.02);
            } else if(f.b>.40) {
              float shore=worldXZ.y-4935.-.33*(worldXZ.x-6697.)+8.*(dirt.r-.5);
              float water=1.-smoothstep(-2.,1.,shore);
              vec3 dry=texture2D(map,clamp(vMapUv-atlasStep*vec2(127.,127.),.002,.998)).rgb;
              vec3 wet=texture2D(map,clamp(vMapUv+atlasStep*vec2(64.,-36.),.002,.998)).rgb;
              dry=min(dry,vec3(.113,.122,.069))*(.9+.14*dirt.g);
              vec3 repaired=mix(dry,wet,water);
              tone=mix(tone,repaired,smoothstep(.40,.85,f.b));
              f.b=.09*(1.-water);
            }
            // Tree bases already have real shadows. Lift the deepest old
            // photographic silhouettes only next to measured vegetation.
            float grove=smoothstep(.014,.131,f.b)*(1.-smoothstep(.19,.42,f.b));
            float green=smoothstep(.001,.036,tone.g-tone.b);
            f.b*=smoothstep(.016,.043,max(tone.r,tone.g));
            vec3 soil=mix(vec3(.051,.052,.035),vec3(.155,.121,.078),wear.r)
              +vec3(.023,.037,.015)*(wear.b-.5);
            // Fine, world-locked dry blades and loose ballast break the
            // low-frequency photographic shadows without changing coastlines.
            float turf=smoothstep(.011,.044,tone.g-tone.b)*smoothstep(.013,.035,tone.g);
            vec3 tufts=texture2D(landGrit,worldXZ*.034+vec2(.44,.67)).rgb;
            float mottle=(tufts.b-.5)*.51 + (wear.r-.5)*.41;
            tone=mix(tone,vec3(.084,.083,.045)*(.91+mottle+fleck),turf*.31);
            tone+=turf*max(0.,tufts.g-.62)*vec3(.094,.088,.054);
            vec2 pavement=abs(fract(worldXZ*vec2(.172,.214))-.5);
            float joint=smoothstep(.454,.493,max(pavement.x,pavement.y))*smoothstep(.26,.65,wear.r);
            vec3 dust=vec3(.161,.143,.120)*(.73+wear.g*.54-joint*.23);
            // Replace old aerial roofs, roads, fallen branches and shadows
            // under the 3D survey. Macro colour is shared across the atlas.
            vec3 zone=texture2D(surfaceZones,worldXZ/vec2(10240.,5720.)).rgb;
            float coverage=zonesReady;
            float wet=zonesReady*smoothstep(.35,.63,zone.g);
            vec3 clumps=texture2D(landGrit,worldXZ*.0054+vec2(.17,.61)).rgb;
            float meadow=smoothstep(.035,.65,zone.r+.85*(clumps.r-.5)+.52*mottle+.12);
            vec3 earth=mix(vec3(.113,.094,.069),vec3(.062,.068,.035),meadow);
            float grassBlade=smoothstep(.52,.92,dirt.b+.25*(tufts.b-.5));
            earth*=mix(.85,1.05,zone.b);
            earth*=clamp(.97+.71*mottle+.74*fleck+.44*(clumps.b-.5),.44,1.56);
            earth+=vec3(.047,.051,.023)*grassBlade*meadow;
            earth+=vec3(.042,.036,.027)*dirt.a;
            tone=mix(tone,earth,coverage);
            green=mix(green,meadow,coverage);
            float nearBuilt=smoothstep(.017,.13,f.g)+smoothstep(.013,.18,f.b);
            float contact=clamp(nearBuilt,0.,1.);
            // Recover the ground beneath the old overhead shadows. Mask tiny
            // bright car roofs only next to surveyed surfaces, leaving other
            // ground features legible (and open water unchanged).
            float luminance=dot(tone,vec3(.27,.58,.15));
            float highlight=smoothstep(.19,.51,luminance)*contact;
            vec3 gravel=mix(soil,dust,clamp(.24+f.g+wear.b*.25,.0,1.));
            tone=mix(tone,gravel,highlight);
            float shelter=contact*(1.-smoothstep(.012,.065,luminance));
            tone=mix(tone,soil,clamp(green*.27+f.b+shelter*.38,0.,.74));
            vec3 moss=mix(vec3(.045,.054,.023),vec3(.103,.087,.049),wear.b);
            moss*=.85+mottle*.5+fleck*.78;
            tone=mix(tone,moss,grove*.88*(1.-smoothstep(.024,.084,luminance)));
            tone=mix(tone,dust,min(1.,f.g*1.128));
            tone+=vec3(.052,.042,.032)*dirt.a*max(f.g,green);
            tone+=mottle*vec3(.038,.037,.032)*max(f.g,contact*.4);
            tone*=(1.+fleck*mix(.19,1.06,max(contact,max(f.g,green))))*(1.-f.r*.78);
            // The shoreline includes the narrow industrial canal. Distrust
            // isolated bright marks, retaining dark water and animated ripples.
            vec3 waterTone=vec3(.010,.016,.018)*(.84+.21*wear.b+.36*fleck);
            float ripple=texture2D(landGrit,worldXZ*vec2(.029,.24)).g;
            waterTone+=vec3(.014,.019,.019)*smoothstep(.52,.78,ripple)*(.4+wear.b);
            tone=mix(tone,waterTone,wet);
            diffuseColor.rgb=mix(diffuseColor.rgb,tone,contactBox.w);
          }
        `);
    };
  }
  return {update,bind,consume(){const flag=changed;changed=false;return flag;},reset(){covered.clear();signature='';box.w=0;},dispose(){alive=false;cover.dispose();noise.dispose();field.dispose();}};
}
