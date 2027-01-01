import * as T from '../vendor/three-0.180.0/three.module.min.js';
import {atmosphere} from './atmosphere.mjs';
import {sunVector} from './ranges.mjs';
import {Projection,UNIT} from './projection.mjs?v=flow1';
import {terrain} from './terrain.mjs?v=flow1';
import {districts} from './districts.mjs?v=flow1';
import {perimeter} from './perimeter.mjs?v=flow1';

export function makeScene(map,view,dirty,fail) {
  // Orthographic translation is independent of depth. Keep the last public
  // frame in the compositor and move it exactly, including the altitude
  // difference between the two pivots. Fog and markers never enter this cache.
  const p=new Projection(view.ground);
  let invalid=true,rendered=0,reused=0,stamp='',force=false;
  function invalidate(){invalid=true;dirty();}
  const host=map.getContainer();
  const phone=matchMedia('(pointer:coarse)').matches || (navigator.deviceMemory||8)<=3;
  const canvas=document.createElement('canvas');
  canvas.className='dei-gl';
  canvas.setAttribute('aria-hidden','true');
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:phone?'default':'high-performance',preserveDrawingBuffer:false});
  if(!gl)throw Error('WebGL 2 unavailable');
  const info=gl.getExtension('WEBGL_debug_renderer_info');
  const software=!!info&&/swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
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
  let tiles=terrain(scene,p,renderer,phone,invalidate,host.classList.contains("dei-only"));
  const city=districts(scene,p,invalidate,phone,tiles.ground,fail);
  const ring=perimeter(map,scene,p,phone,tiles.ground,city);
  function surveyChange({id,removed}){
    // A translated framebuffer must never outlive a permission revocation.
    if(removed)canvas.style.visibility='hidden';
    ring.reset(id);previous='';force=true;invalidate();
  }
  map.on('dei:survey',surveyChange);
  function lost(e){e.preventDefault();if(active)fail(Error('WebGL context lost'));}
  canvas.addEventListener('webglcontextlost',lost);
  map.getPane('mapPane').append(canvas);
  const air=atmosphere(map,view,phone);
  canvas.style.transformOrigin='0 0';
  canvas.style.willChange='transform';
  let lastShadow=-Infinity,deferredShadow=false;
  function shade(diagonal,season,changed,moving,time) {
    // Stable texel placement while panning and rotating, only refresh when needed.
    const range=Math.pow(2,Math.ceil(Math.log2(Math.max(105,diagonal*.64))));
    const x=Math.round(target.x/(range*.25))*range*.25,z=Math.round(target.z/(range*.25))*range*.25;
    const shadows=range<=(phone?1024:2048) && (city.stats().detailed||city.stats().trees>0||ring.stats().surveyTrees>0||ring.stats().surveyBuildings>0);
    const key=[range,x,z,season,shadows].join('/');
    if(previous===key){
      if(!changed&&!deferredShadow)return;
      if(moving&&time-lastShadow<.075){deferredShadow=true;return;}
    }
    lastShadow=time;deferredShadow=false;previous=key;
    sun.castShadow=shadows;
    sky.intensity=season==='winter'?2.23:1.88;
    sun.intensity=season==='winter'?2.12:3.47;
    sun.target.position.set(x,0,z);
    sun.position.set(x+sunVector[0]*range,sunVector[1]*range,z+sunVector[2]*range);
    Object.assign(sun.shadow.camera,{left:-range,right:range,top:range,bottom:-range,near:.1,far:range*5});
    sun.shadow.camera.updateProjectionMatrix();
    renderer.shadowMap.needsUpdate=shadows;
  }
  let pendingScale=false,cropped=false,queued=false,lastPaint=-Infinity;
  function draw(layers,time,animate,scaling) {
    const season=host.dataset.season;
    const dpr=Math.min(devicePixelRatio||1,phone?2:2.5,Math.sqrt((phone?2400000:5500000)/(view.w*view.h)));
    // Budget the extra border separately. Never shrink the visible buffer
    // to buy overscan. Limit the cost on high-DPI and large displays.
    const extra=Math.max(0,Math.min(1,((phone?2800000:6500000)/(view.w*view.h*dpr*dpr)-1)/(phone?1.18:.57)));
    const padX=Math.floor(Math.min(phone?128:220,view.w*.34)*extra);
    const padY=Math.floor(Math.min(phone?88:120,view.h*.17)*extra);
    const visible=view.box();
    const publicFrame=visible.x0<1280&&visible.z0<715&&visible.x1>0&&visible.z1>0;
    const key=[view.w,view.h,dpr,view.yaw,view.tilt,season,publicFrame].join('/');
    const k=view.scale/p.scale;
    let redraw=force||key!==stamp||!(k===1||scaling&&k>0.82&&k<1.17);
    let dx=-padX,dy=-padY;
    if(!redraw) {
      const [x,y]=view.project(p.x,p.z,p.level);
      dx=x-w*k*.5;dy=y-h*k*.5;
      // During an orbit only the inner viewport was drawn. Never expose
      // blank margins when returning to a pan, including a one-finger drag.
      redraw=Math.abs(x-view.w/2)>(p.w*k-view.w)/2+.0001||
        Math.abs(y-view.h/2)>(p.h*k-view.h)/2+.0001;
    }
    if(redraw){
      // Overscan pays for itself on a pan, but every new azimuth needs
      // a fresh frame. Keep the backing store and pixel density fixed.
      const orbit=scaling&&!!stamp&&(p.yaw!==view.yaw||p.tilt!==view.tilt);
      const left=orbit?Math.max(0,padX-3):0,top=orbit?Math.max(0,padY-3):0;
      cropped=!!(left||top);
      p.fullW=view.w+2*padX;p.fullH=view.h+2*padY;
      p.set(view.x,view.z,view.zoom,view.yaw,view.tilt,p.fullW-2*left,p.fullH-2*top);
      p.publicFrame=publicFrame;
      if(w!==p.fullW||h!==p.fullH||res!==dpr) {
        w=p.fullW;h=p.fullH;
        if(res!==dpr)renderer.setPixelRatio(dpr);
        res=dpr;renderer.setSize(w,h,true);
      }
      renderer.setViewport(left,top,p.w,p.h);
      dx=-padX;dy=-padY;stamp=key;force=false;
    }
    const scale=redraw?1:k;
    pendingScale=scale!==1;
    canvas.style.transform='translate3d('+dx+'px,'+dy+'px,0) scale('+scale+')';
    air.move();
    if(!redraw&&!invalid){reused++;return 0;}
    invalid=false;
    const halfW=p.w*UNIT/(2*p.scale), halfH=p.h*UNIT/(2*p.scale);
    Object.assign(camera,{left:-halfW,right:halfW,top:halfH,bottom:-halfH});
    target.set(p.x*UNIT,p.level*UNIT,p.z*UNIT);
    camera.position.set(p.s*p.st,p.ct,p.c*p.st).multiplyScalar(20000).add(target);
    camera.up.set(-p.s*p.ct,p.st,-p.c*p.ct);
    camera.lookAt(target);camera.updateProjectionMatrix();
    const refreshed=tiles.show(publicFrame?layers:[],season);
    const step=city.show(time,animate,season);
    if(ring.show(season))step.changed=true;
    // Workers and tile loads can finish many times within a frame. Avoid
    // drawing each partial district and its shadow pass before the batch
    // finishes. Still allow partial results if the connection is slow.
    if(!redraw&&!refreshed&&!step.changed&&!queued){reused++;return 0;}
    const batchTime=software?1.2:phone?.13:.085;
    if(!redraw&&city.stats().loading&&time-lastPaint<batchTime&&(!refreshed||software&&tiles.count())){
      queued=true;invalid=true;
      return Math.ceil(1000*(batchTime-(time-lastPaint)));
    }
    shade(Math.hypot(w,h/p.ct)*UNIT/p.scale,season,step.changed||queued,scaling,time);
    queued=false;lastPaint=time;
    renderer.render(scene,camera);
    canvas.style.visibility='';
    rendered++;
    return step.repeat;
  }
  function settle(){if(cropped||pendingScale||deferredShadow){force=true;dirty();}}
  function sleep(){stamp='';invalid=true;air.sleep();ring.reset();tiles.clear();tiles.ground.reset();city.sleep();previous='';}
  function destroy(){
    active=false;
    canvas.removeEventListener('webglcontextlost',lost);
    map.off('dei:survey',surveyChange);ring.destroy();
    air.destroy();tiles.clear();tiles.ground.dispose();city.destroy();sun.shadow.dispose();
    renderer.dispose();
    renderer.forceContextLoss();canvas.remove();
  }
  return {draw,sleep,destroy,invalidate,settle,software,retry:city.retry,stats:()=>({...city.stats(),...ring.stats(),detailed:city.stats().detailed||ring.stats().surveyTiles>0,loading:city.stats().loading||tiles.loading(),software,rendered,reused,textures:renderer.info.memory.textures,
    tiles:tiles.count(),triangles:renderer.info.render.triangles,draws:renderer.info.render.calls})};
}
