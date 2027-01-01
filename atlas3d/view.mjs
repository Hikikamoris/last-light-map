import {Ground,Projection,HEIGHT,clamp} from './projection.mjs?v=flow1';
import {bindProjection} from './leaflet.mjs?v=air1';
import {input} from './controls.mjs';
import {makeScene} from './scene.mjs?v=flow1';
import {localGround} from './perimeter.mjs?v=flow1';

const views = {
  clearing: [265.7,468.2,5.88,1,51],
  viaduct: [631,161,5.08,-30,57],
  wood: [1191,628,4.94,-42,54],
  camp: [234.5,615,5.25,-34,53],
  lane: [834,29,5.32,-22,57],
  mine: [1251,301,4.87,-21,56],
  forest: [116,92,4.87,-36,56],
  dam: [244,10,5.78,46,49],
  radio: [837.5,632,5.08,-31,53],
  port: [592,465,5.48,1,55],
  rural: [1058,356,4.95,-18,52],
  park: [416,398,5.2,-24,51],
  yards: [392,392,4.82,-24,51],
  factory: [421,339,5.52,-24,51],
  canal: [509,328,4.7,-24,51],
  rail: [185,275,5.42,-27,48],
  air: [161,375,5.26,-29,46]
};
let sharedGround;
export async function createView(map,feedback,fail) {
  const ground=localGround(map,await (sharedGround??=Ground.publicAtlas()));
  const host=map.getContainer(), c=map.getCenter();
  const p=new Projection(ground).set(c.lng,HEIGHT-c.lat,map.getZoom(),0,46,host.clientWidth,host.clientHeight);
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const focal=document.createElement('span');
  focal.className='dei-focal';focal.setAttribute('aria-hidden','true');
  let closed=false,adapter,stopInput,raf=0,timer=0,settler=0,change=true,last=0;
  let tween=null,observing=false,fitted=null;
  const scene=makeScene(map,p,dirty,fail);
  function updateSurvey(){
    ground.revision=(ground.revision||0)+1;
    p.level=ground.height(p.x,p.z);change=true;dirty();
  }
  map.on('dei:survey',updateSurvey);
  const observer=new ResizeObserver(resize);
  const season=new MutationObserver(scene.invalidate);
  const visible=()=>!closed && !document.hidden && host.clientWidth && host.clientHeight;
  const pose=()=>({x:p.x,z:p.z,zoom:p.zoom,yaw:p.yaw,tilt:p.tilt});
  function limited(q) {
    q.zoom=clamp(q.zoom,map.getMinZoom(),map.getMaxZoom());
    q.x=clamp(q.x,-160,1440);q.z=clamp(q.z,-143,858);
    q.tilt=clamp(q.tilt,0,61);
    return q;
  }
  function apply(q) {
    p.set(q.x,q.z,q.zoom,q.yaw,q.tilt,host.clientWidth,host.clientHeight);
    change=true;
  }
  function dirty() {
    if(!closed&&!raf&&visible()) {
      clearTimeout(timer);
      raf=requestAnimationFrame(frame);
    }
  }
  function resize() {
    if(!visible()) {
      clearTimeout(timer);
      cancelAnimationFrame(raf);raf=0;
      if(observing)scene.sleep();
      return;
    }
    if(!observing)return;
    adapter.viewport();
    if(fitted) {fit(fitted);return;}
    if(tween)tween.to=limited(tween.to);
    apply(limited(pose()));dirty();
  }
  function frame(now) {
    raf=0;
    if(!visible()||!adapter)return;
    try {
      if(tween){
        const t=clamp((now-tween.begin)/tween.duration,0,1);
        const q={}, k=1-(1-t)**3;
        for(const [name,n] of Object.entries(tween.to)) q[name]=t===1?n:tween.from[name]+(n-tween.from[name])*k;
        apply(q);
        if(t===1)tween=null;
      }
      if(change) {
        adapter.paint(); change=false;
        clearTimeout(settler);
        settler=setTimeout(()=>{if(!closed) {adapter.settle();scene.settle();host.classList.remove('dei-aim');}},110);
      }
      adapter.syncTiles();
      const repeat=scene.draw(adapter.rasters,now/1000,!reduce.matches,!!tween||host.classList.contains("dei-drag"));
      feedback(status());
      if(tween)dirty();
      else if(repeat)timer=setTimeout(dirty,repeat);
      last=now;
    } catch (e) {fail(e);}
  }
  const goal=()=>tween?.to||pose();
  function set(next) {
    fitted=null;tween=null;
    const target=limited({...pose(),...next});
    apply(target);dirty();
  }
  function animate(next) {
    fitted=null;
    const target=limited({...goal(),...next});
    if(reduce.matches||scene.software) {set(target);return;}
    host.classList.add('dei-aim');
    tween={from:pose(),to:target,begin:performance.now(),duration:next.tilt==null?220:350};
    dirty();
  }
  function turn(deg) { animate({yaw:goal().yaw+deg}); }
  function north() {animate({yaw:360*Math.round(goal().yaw/360)});}
  function tilt() {animate({tilt:goal().tilt<1?51:0});}
  function scale(zoom) {animate({zoom});}
  function fit(bounds=window.LLFrontier.bounds){
    if(!visible())return;
    adapter?.viewport();
    const center=bounds.getCenter();
    const zoom=Math.log2(Math.min(host.clientWidth/(bounds.getEast()-bounds.getWest()),host.clientHeight/(bounds.getNorth()-bounds.getSouth()))*.96);
    set({x:center.lng,z:HEIGHT-center.lat,tilt:0,yaw:0,zoom});
    fitted=bounds;
  }
  function demo(name='park') {
    // All viewpoints are public. They do not select or reveal game objects.
    const [x,z,zoom,yaw,tilt]=views[name]||views.park;
    map.closePopup();
    // The skyline of the island is taller than a typical block. Fit it
    // above the controls even on a short, landscape-oriented phone.
    const fitHeight=name==='radio'?990:680;
    const fitWidth=name==='park'?546:620;
    const adjustment=Math.min(0,Math.log2(Math.min(host.clientHeight/fitHeight,host.clientWidth/fitWidth)));
    set({x,z,yaw,tilt,zoom:zoom+adjustment});
  }
  function start(openDemo) {
    host.classList.add('dei3d-active');
    host.append(focal);
    adapter=bindProjection(map,p,{set,scale,fit,resize,dirty:scene.invalidate});
    stopInput=input(map,p,{set,animate,turn,scale,goal,cancelMotion(){tween=null;}});
    observer.observe(host);
    season.observe(host,{attributes:true,attributeFilter:['data-season']});
    observing=true;
    document.addEventListener('visibilitychange',resize);
    if(openDemo)demo();
    else dirty();
  }
  function destroy() {
    if(closed)return;
    closed=true;
    clearTimeout(settler);clearTimeout(timer);cancelAnimationFrame(raf);
    observer.disconnect();season.disconnect();
    document.removeEventListener('visibilitychange',resize);
    stopInput?.();
    host.classList.remove('dei3d-active','dei-aim');
    focal.remove();
    map.off('dei:survey',updateSurvey);
    scene.destroy();adapter?.destroy();
  }
  function status() {
    return {active:!closed,...pose(),...scene.stats(),moving:!!tween||change,lastFrame:last};
  }
  return {start,status,destroy,fit,demo,turn,north,tilt,retry:scene.retry,incline:value=>set({tilt:value})};
}
