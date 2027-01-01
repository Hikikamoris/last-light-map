import {clamp,HEIGHT,Projection} from './projection.mjs';

export function input(map,p,api) {
  const host=map.getContainer(),editor=host.id==='emap';
  const events=new AbortController(), pointers=new Map();
  function on(el,key,fn,capture=false) { el.addEventListener(key,fn,{signal:events.signal,passive:false,capture}); }
  let drag=null, blockClick=false, horizontal=0, vertical=0;
  const keys=new Set();
  const ignore='.leaflet-control,.leaflet-popup,.leaflet-marker-icon,button,input,textarea,select,a,summary,[contenteditable="true"]';
  const visible=()=>!!host.clientWidth && !document.hidden && !document.querySelector('dialog[open]');
  function point(e) {
    const b=host.getBoundingClientRect();
    return [(e.clientX-b.left)*host.clientWidth/b.width,(e.clientY-b.top)*host.clientHeight/b.height];
  }
  // Solve the pinch anchor in the NEW camera basis. Reusing the previous
  // azimuth here would make the point between the fingers orbit the centre.
  const next=new Projection(p.ground);
  function metrics() {
    const [[ax,ay],[bx,by]=[ax,ay]]=[...pointers.values()];
    return [(ax+bx)/2,(ay+by)/2,Math.max(1,Math.hypot(ax-bx,ay-by)),Math.atan2(by-ay,bx-ax)];
  }
  function origin(orbit=false) {
    const [u,v,span,angle]=metrics();
    const [x,z]=p.unproject(u,v);
    drag={u,v,span,x,z,zoom:p.zoom,yaw:p.yaw,angle:span>10?angle:null,twist:0,orbit};
  }
  function capture(id) {
    if(!host.hasPointerCapture(id)) {
      try {host.setPointerCapture(id);} catch {/* Synthetic accessibility pointer. */}
    }
  }
  function down(e) {
    const orbit=e.button===1&&e.pointerType==='mouse';
    if(!visible()||e.target.closest(ignore)||(!orbit&&e.button!==0)||pointers.size>=2||e.shiftKey||e.ctrlKey)return;
    if(pointers.size&&(orbit||drag.orbit||e.pointerType!=='touch'))return;
    if(!pointers.size){blockClick=false;api.cancelMotion();}
    if(orbit){
      e.preventDefault(); // suppress native middle-button auto-scroll
      capture(e.pointerId);
    }
    pointers.set(e.pointerId,point(e));
    if(pointers.size===2||orbit)blockClick=true;
    origin(orbit);
  }
  function move(e) {
    if(!drag||!pointers.has(e.pointerId))return;
    pointers.set(e.pointerId,point(e));
    const [u,v,span,angle]=metrics();
    if(!blockClick && Math.hypot(drag.u-u,drag.v-v)<4)return;
    blockClick=true;
    capture(e.pointerId);
    host.classList.add('dei-drag');
    if(drag.orbit){
      api.set({yaw:drag.yaw+(u-drag.u)*.35});
      return;
    }
    if(pointers.size===2){
      // Accumulate the shortest arc, including crossings of +/-180 degrees.
      // Ignore unstable angles when the two contacts almost coincide.
      const delta=angle-drag.angle;
      if(span>10&&drag.angle!=null)drag.twist+=Math.atan2(Math.sin(delta),Math.cos(delta));
      drag.angle=span>10?angle:null;
    }
    const yaw=drag.yaw+(Math.abs(drag.twist)>.025?drag.twist*180/Math.PI:0);
    const zoom=clamp(drag.zoom+Math.log2(span/drag.span),map.getMinZoom(),map.getMaxZoom());
    const basis=next.set(drag.x,drag.z,zoom,yaw,p.tilt,p.w,p.h);
    const [x,z]=basis.offset(drag.x,drag.z,p.w/2-u,p.h/2-v);
    api.set({zoom,yaw,x,z});
  }
  function up(e) {
    if(!pointers.delete(e.pointerId))return;
    if(pointers.size)origin();
    else {drag=null;host.classList.remove('dei-drag');}
  }
  function click(e) {
    if(!host.contains(e.target) || e.target.closest(ignore))return;
    if(blockClick) { blockClick=false;e.preventDefault();e.stopImmediatePropagation();return; }
    if (e.target.closest('.leaflet-interactive') || (editor && !e.shiftKey))return;
    if (!editor) {
      const [x,z]=p.unproject(...point(e));
      if (window.LLFrontier.sectorAt(x,z))return; // Preserve the original fog click / popup.
      map.closePopup();
    }
    e.stopImmediatePropagation();e.preventDefault();
    focus(e);
  }
  function focus(e) {
    const [x,z]=p.unproject(...point(e));api.animate({x,z});
  }
  function context(e) {
    if(e.target.closest(ignore))return;
    e.preventDefault();e.stopImmediatePropagation();
    focus(e);
  }
  function wheel(e) {
    if(e.target.closest('.leaflet-control,.leaflet-popup,select,input,textarea') || e.ctrlKey&&!host.contains(e.target))return;
    e.preventDefault();e.stopPropagation();
    const delta=e.deltaY*(e.deltaMode===1?18:e.deltaMode===2?p.h:1);
    api.scale(api.goal().zoom-clamp(delta*.0035,-.88,.88));
  }
  function key(e) {
    if(e.metaKey||e.ctrlKey||e.altKey||!visible()||e.target.closest?.('input,textarea,select,[contenteditable="true"],[role="textbox"]'))return;
    const k=e.code;
    const delta=k==='KeyQ'?-1:k==='KeyE'?1:0;
    if (delta) {
      e.stopImmediatePropagation();e.preventDefault();
      if(!e.repeat)api.turn(20*delta);
      else api.turn(4*delta);
    } else if(k==='Minus'||k==='Equal'||k==='NumpadAdd'||k==='NumpadSubtract') {
      e.preventDefault();api.scale(api.goal().zoom+(k==='Minus'||k==='NumpadSubtract'?-.5:.5));
    } else if(k.startsWith('Arrow') && host.contains(document.activeElement)) {
      e.preventDefault();
      keys.add(k);
      horizontal=Number(keys.has('ArrowRight'))-Number(keys.has('ArrowLeft'));
      vertical=Number(keys.has('ArrowDown'))-Number(keys.has('ArrowUp'));
      const [x,z]=p.offset(p.x,p.z,horizontal*100,vertical*100);
      api.animate({x,z});
    }
  }
  function cancel() {
    for(const id of pointers.keys())if(host.hasPointerCapture(id))host.releasePointerCapture(id);
    drag=null;pointers.clear();keys.clear();blockClick=false;
    host.classList.remove('dei-drag');
  }
  // Centre on a visible point without changing the saved marker, its
  // location, or the user's scale. The standard popup still owns its content.
  let action;
  function detachButton() {
    action?.remove();action=null;
  }
  function onPopup({popup}) {
    detachButton();
    const marker=popup._source,content=popup.getElement()?.querySelector('.leaflet-popup-content');
    if(!(marker instanceof L.Marker)||!content)return;
    action=document.createElement('button');
    action.type='button'; action.className='dei-focus-point';
    action.textContent='В центр обзора';
    action.onclick=()=>{
      if(!map.hasLayer(marker)||!map.hasLayer(popup))return;
      const ll=marker.getLatLng();
      map.closePopup(popup);api.animate({x:ll.lng,z:HEIGHT-ll.lat});
    };
    content.append(action);
    popup._updateLayout();popup._updatePosition();
  }
  map.on('popupopen',onPopup);map.on('popupclose',detachButton);
  if(map._popup)onPopup({popup:map._popup});
  on(host,'pointerdown',down,true);
  on(host,'lostpointercapture',e=>{if(e.target===host)up(e);});
  on(host,'auxclick',e=>{if(e.button===1&&!e.target.closest(ignore))e.preventDefault();});
  on(window,'pointermove',move,true);
  on(window,'pointerup',up,true);on(window,'pointercancel',up,true);
  on(window,'click',click,true);on(host,'contextmenu',context,true);
  on(host,'wheel',wheel,true);on(window,'keydown',key,true);
  on(window,'keyup',e=>keys.delete(e.code),true);on(window,'blur',cancel);
  on(document,'visibilitychange',cancel);
  return ()=>{
    map.off('popupopen',onPopup);map.off('popupclose',detachButton);
    detachButton();events.abort();cancel();
  };
}
