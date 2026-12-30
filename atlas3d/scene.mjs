import * as T from '../vendor/three-0.180.0/three.module.min.js';
import {atmosphere} from './atmosphere.mjs';
import {sunVector} from './ranges.mjs';
import {UNIT} from './projection.mjs';
import {terrain} from './terrain.mjs';
import {districts} from './districts.mjs';

export function makeScene(map,p,dirty,fail) {
  const host=map.getContainer();
  const phone=matchMedia('(pointer:coarse)').matches || (navigator.deviceMemory||8)<=3;
  const canvas=document.createElement('canvas');
  canvas.className='dei-gl';
  canvas.setAttribute('aria-hidden','true');
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'default',preserveDrawingBuffer:false});
  if(!gl)throw Error('WebGL 2 unavailable');
  const renderer=new T.WebGLRenderer({canvas,context:gl,alpha:true,antialias:true});
  renderer.setClearColor(0x000000,0);
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate=false;
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.1,42000);
  const target=new T.Vector3(), sky=new T.HemisphereLight(0xfffaff,0xb7ad9e,1.78);
  const sun=new T.DirectionalLight(0xffedd5,2.9);
  scene.add(sky,sun,sun.target);
  const shadowResolution=Math.min(renderer.capabilities.maxTextureSize,phone?1024:2048);
  sun.shadow.mapSize.set(shadowResolution,shadowResolution);
  // Scale depth offset with the texel footprint, including 1K mobile shadows.
  sun.shadow.bias=-.305/shadowResolution;
  sun.shadow.normalBias=.095;
  let previous='',w,h,res,active=true;
  let tiles=terrain(scene,p,renderer,phone);
  const city=districts(scene,p,dirty,phone,tiles.ground,fail);
  function lost(e){e.preventDefault();if(active)fail(Error('WebGL context lost'));}
  canvas.addEventListener('webglcontextlost',lost);
  map.getPane('mapPane').append(canvas);
  const air=atmosphere(map,p,phone);
  function shade(diagonal,season,changed) {
    // Stable texel placement while panning and rotating, only refresh when needed.
    const range=Math.pow(2,Math.ceil(Math.log2(Math.max(105,diagonal*.64))));
    const x=Math.round(target.x/(range*.25))*range*.25,z=Math.round(target.z/(range*.25))*range*.25;
    const shadows=range<=(phone?1024:2048) && (city.stats().detailed||city.stats().trees>0);
    const key=[range,x,z,season,shadows].join('/');
    if(!changed&&previous===key)return;
    previous=key;
    sun.castShadow=shadows;
    sky.intensity=season==='winter'?2.23:1.88;
    sun.intensity=season==='winter'?2.12:3.47;
    sun.target.position.set(x,0,z);
    sun.position.set(x+sunVector[0]*range,sunVector[1]*range,z+sunVector[2]*range);
    Object.assign(sun.shadow.camera,{left:-range,right:range,top:range,bottom:-range,near:.1,far:range*5});
    sun.shadow.camera.updateProjectionMatrix();
    renderer.shadowMap.needsUpdate=shadows;
  }
  function draw(layers,time,animate) {
    const dpr=Math.min(devicePixelRatio||1,phone?2:2.5,Math.sqrt((phone?2400000:5500000)/(p.w*p.h)));
    if(w!==p.w||h!==p.h||res!==dpr) {
      w=p.w;h=p.h;res=dpr;renderer.setPixelRatio(dpr);renderer.setSize(w,h,true);
    }
    const halfW=w*UNIT/(2*p.scale), halfH=h*UNIT/(2*p.scale);
    Object.assign(camera,{left:-halfW,right:halfW,top:halfH,bottom:-halfH});
    target.set(p.x*UNIT,p.level*UNIT,p.z*UNIT);
    camera.position.set(p.s*p.st,p.ct,p.c*p.st).multiplyScalar(20000).add(target);
    camera.up.set(-p.s*p.ct,p.st,-p.c*p.ct);
    camera.lookAt(target);camera.updateProjectionMatrix();
    const season=host.dataset.season;
    tiles.show(layers,season);
    const step=city.show(time,animate,season);
    shade(2*Math.hypot(halfW,halfH/p.ct),season,step.changed);
    renderer.render(scene,camera);
    air.move();
    return step.repeat;
  }
  function sleep(){air.sleep();tiles.clear();tiles.ground.reset();city.sleep();previous='';}
  function destroy(){
    active=false;
    canvas.removeEventListener('webglcontextlost',lost);
    air.destroy();tiles.clear();tiles.ground.dispose();city.destroy();sun.shadow.dispose();
    renderer.dispose();
    renderer.forceContextLoss();canvas.remove();
  }
  return {draw,sleep,destroy,retry:city.retry,stats:()=>({...city.stats(),textures:renderer.info.memory.textures,
    tiles:tiles.count(),triangles:renderer.info.render.triangles,draws:renderer.info.render.calls})};
}
