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
  const cover=new T.TextureLoader().load(new URL('./cover.png?v=flow1',import.meta.url).href,()=>{
    if(!alive){cover.dispose();return;}
    coverage.value=1;changed=true;invalidate();
  });
  cover.flipY=false;cover.generateMipmaps=false;cover.minFilter=T.LinearFilter;
  const distant=new T.TextureLoader().load(new URL('./overview.png?v=flow1',import.meta.url).href,()=>{
    if(!alive){distant.dispose();return;}
    changed=true;invalidate();
  });
  distant.flipY=false;
  const fade=new T.Vector2();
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
    fade.set(1-clamp((p.zoom-2.28)/.24,0,1),1-clamp((p.zoom-3.5)/.42,0,1));
    box.w=strength;
    if(!strength)return;
    const radius=UNIT*Math.hypot(p.fullW,p.fullH/p.ct)/p.scale*.7+140;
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
  function bind(mat,survey=null,pit=false) {
    mat.customProgramCacheKey=()=>(survey?'survey':'atlas')+(pit?'-rock':'');
    mat.onBeforeCompile=shader=>{
      shader.uniforms.contactField={value:field};
      shader.uniforms.overview={value:survey?.overview||distant};
      shader.uniforms.fade={value:fade};
      shader.uniforms.contactBox={value:box};
      shader.uniforms.landGrit={value:noise};
      shader.uniforms.publicEdge={value:cover};
      shader.uniforms.surfaceZones={value:survey?.field||cover};
      shader.uniforms.sectorOrigin={value:survey?.origin||new T.Vector2()};
      shader.uniforms.zonesReady=coverage;
      shader.vertexShader='varying vec2 worldXZ;\n'+shader.vertexShader
        .replace('#include <begin_vertex>','#include <begin_vertex>\nworldXZ=position.xz;');
      shader.fragmentShader='varying vec2 worldXZ;uniform sampler2D publicEdge,contactField,landGrit,surfaceZones;uniform vec2 sectorOrigin;uniform float zonesReady;uniform vec4 contactBox;uniform sampler2D overview;uniform vec2 fade;\n'+shader.fragmentShader
        .replace('#include <map_fragment>',`
          {
            vec2 uv=(worldXZ-contactBox.xy)*contactBox.z;
            vec3 f=texture2D(contactField,uv).rgb;
            float margin=min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y));
            f*=smoothstep(0.,.04,margin)*contactBox.w;
            vec4 dirt=texture2D(landGrit,worldXZ*.052);
            vec4 wear=texture2D(landGrit,worldXZ.yx*.013);
            float fleck=(dirt.g-.5)*.51+(dirt.b-.5)*.42+(dirt.r-.5)*.38;
            vec3 tufts=texture2D(landGrit,worldXZ*.034+vec2(.44,.67)).rgb;
            float mottle=(tufts.b-.5)*.51 + (wear.r-.5)*.41;
            vec2 pavement=abs(fract(worldXZ*vec2(.172,.214))-.5);
            float joint=smoothstep(.454,.493,max(pavement.x,pavement.y))*smoothstep(.26,.65,wear.r);
            vec3 dust=vec3(.161,.143,.120)*(.73+wear.g*.54-joint*.23);
            // Replace old aerial roofs, roads, fallen branches and shadows
            // under the 3D survey. Macro colour is shared across the atlas.
            vec3 zone=texture2D(surfaceZones,worldXZ/vec2(10240.,5720.)).rgb;
            float wet=zonesReady*smoothstep(.35,.63,zone.g);
            vec3 clumps=texture2D(landGrit,worldXZ*.0054+vec2(.17,.61)).rgb;
            float meadow=smoothstep(.035,.65,zone.r+.85*(clumps.r-.5)+.52*mottle+.12);
            vec3 earth=mix(vec3(.113,.094,.069),vec3(.062,.068,.035),meadow);
            float grassBlade=smoothstep(.52,.92,dirt.b+.25*(tufts.b-.5));
            earth*=mix(.85,1.05,zone.b);
            earth*=clamp(.97+.71*mottle+.74*fleck+.44*(clumps.b-.5),.44,1.56);
            earth+=vec3(.047,.051,.023)*grassBlade*meadow;
            earth+=vec3(.042,.036,.027)*dirt.a;
            vec3 tone=earth;
            float green=meadow;
            float contact=clamp(smoothstep(.017,.13,f.g)+smoothstep(.013,.18,f.b),0.,1.);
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
            // The high-resolution excavation overrides the road overview below.
            if(fade.y>0.){
              vec3 lod=texture2D(overview,worldXZ/vec2(10240.,5720.)).rgb;
              tone=mix(tone,vec3(.033,.043,.018)*(.92+mottle),lod.r*fade.y*(1.-wet));
              tone=mix(tone,vec3(.162,.143,.126),lod.g*fade.x);
              tone=mix(tone,vec3(.209,.181,.151),lod.b*fade.x);
            }
            diffuseColor.rgb*=tone;
          }
        `);
      if(pit){
        shader.vertexShader='attribute vec4 cut;varying vec4 bench;\n'+shader.vertexShader.replace('worldXZ=position.xz;', 'worldXZ=position.xz;bench=cut;');
        shader.fragmentShader='varying vec4 bench;\n'+shader.fragmentShader.replace('diffuseColor.rgb*=tone;',`
          float altitude=bench.w;
          vec3 slope=normalize(cross(dFdx(vec3(worldXZ.x,altitude,worldXZ.y)),dFdy(vec3(worldXZ.x,altitude,worldXZ.y))));
          float face=1.-smoothstep(.48,.91,abs(slope.y));
          vec2 uvRock=vec2(dot(worldXZ,vec2(.71,.61)),altitude)*vec2(.021,.055);
          vec3 vein=texture2D(landGrit,uvRock).rgb;
          float strata=altitude+worldXZ.x*.042+sin(worldXZ.y*.046)*2.8+vein.b*3.8;
          float coal=smoothstep(.49,.99,sin(strata*.27)+.48*sin(strata*.92)+.62*(wear.r-.5));
          float crack=smoothstep(.52,.77,vein.g+.16*wear.b);
          vec3 cliff=mix(vec3(.175,.133,.094),vec3(.055,.058,.061),smoothstep(4.,56.,-altitude));
          cliff=mix(cliff,vec3(.018,.017,.017),coal*.79);
          cliff*=.52+vein.r*1.01-crack*.38+fleck+.33*(clumps.g-.5);
          cliff+=vec3(.039,.032,.024)*smoothstep(.59,.8,dirt.b+.24*vein.r);
          vec3 gravel=mix(vec3(.235,.181,.122),vec3(.095,.086,.073),smoothstep(0.,92.,-altitude));
          gravel*=.69+.45*wear.r+.29*tufts.b+fleck;
          vec3 floorTone=mix(gravel,cliff,face);
          float tracks=(1.-smoothstep(.48,1.6,abs(bench.y-3.5)))*smoothstep(10090.,10136.,worldXZ.x);
          floorTone=mix(floorTone,vec3(.195,.146,.094)*(.86+fleck+.31*wear.r-.26*tracks),1.-smoothstep(7.,10.,bench.y));
          floorTone*=1.-.39*smoothstep(0.,98.,-altitude);
          floorTone*=1.-.18*smoothstep(.24,.76,clumps.g)*smoothstep(66.,92.,-altitude);
          vec3 mineral=mix(vec3(.105,.157,.128),vec3(.008,.036,.038),smoothstep(.56,1.,bench.z));
          floorTone=mix(floorTone,mineral*(.9+.3*ripple+.22*fleck),smoothstep(.49,.8,bench.z));
          tone=mix(tone,floorTone,bench.x);
          diffuseColor.rgb*=tone;`);
      }
      if(survey)shader.fragmentShader=shader.fragmentShader
        .replaceAll('worldXZ/vec2(10240.,5720.)','(worldXZ-sectorOrigin)/vec2(1280.,1144.)')
        .replace('float wet=zonesReady*smoothstep',`
              vec2 extent=vec2(10240.,5720.);
              vec2 edge=clamp(worldXZ,vec2(0.),extent);
              float gap=length(worldXZ-edge);
              float blend=smoothstep(0.,74.+36.*wear.r,gap);
              vec3 rim=texture2D(publicEdge,edge/extent).rgb;
              zone.rb=mix(zone.rb,rim.rb,zonesReady*(1.-blend));
              zone.g=mix(zone.g,rim.g,zonesReady*(1.-smoothstep(0.,12.,gap)));
              float wet=smoothstep`)
        .replace('vec3 tone=earth;', `float trace=texture2D(surfaceZones,(worldXZ-sectorOrigin)/vec2(1280.,1144.)).a;
              vec3 tone=mix(earth,dust,.72*smoothstep(.22,.91,trace)*smoothstep(0.,44.,gap));`);
    };
  }
  return {update,bind,consume(){const flag=changed;changed=false;return flag;},reset(){covered.clear();signature='';box.w=0;},dispose(){alive=false;distant.dispose();cover.dispose();noise.dispose();field.dispose();}};
}
