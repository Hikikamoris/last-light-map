import {HEIGHT, clamp} from './projection.mjs';
import {paths,nearestEdge} from './paths.mjs?v=ring1';

// Adapter for one Leaflet 1.9.4 instance. Its layers, groups, draft editor,
// permissions, imagery loader and the original map CRS keep their ownership.
export function bindProjection(map, p, hooks) {
  const saved = new Map(), rasters = new Set(), vectors=paths(p);
  const host=map.getContainer();
  const oldBounds=map.options.maxBounds, max=map.options.maxZoom, min=map.options.minZoom, snap=map.options.zoomSnap;
  const oldAnim=map._zoomAnimated;
  const originalView=map.setView.bind(map);
  const originalSize=map.invalidateSize.bind(map);
  const enabled=['dragging','keyboard','boxZoom','doubleClickZoom','touchZoom','tapHold','scrollWheelZoom']
    .filter(name=>map[name]?.enabled());
  let moving=false, zooming=false, drawing=false, closed=false;
  // Remove Leaflet's bounds listener *before* stopping an in-flight pan.
  // Its synchronous moveend could otherwise start a second auto-pan which
  // would translate the pane after the first 3D frame on a narrow phone.
  map.setMaxBounds(null);
  map._stop();
  map._onZoomTransitionEnd?.();
  enabled.forEach(name=>map[name].disable());
  map._zoomAnimated=false;
  function viewport() {
    // At 360 px wide the original -1.5 minimum clips both edges of the atlas.
    const fit=Math.log2(Math.min(host.clientWidth/1600,host.clientHeight/1001)*.96);
    if(Number.isFinite(fit))map.options.minZoom=Math.min(min,fit);
  }
  map.options.maxZoom=7.25;
  viewport();
  map.options.zoomSnap=0;
  const center=map.getCenter();
  originalView(center,map.getZoom(),{reset:true,animate:false});
  const mask=host.querySelector('mask[id^="recon-mask-"]');
  const alpha=mask?.querySelector('image');
  const shape=host.querySelector('.recon-mist');
  const webglTiles=new Set();
  function attach(layer) {
    vectors.attach(layer);
    if(!(layer instanceof L.ImageOverlay))return;
    const image=layer.getElement();
    if (!image) return;
    rasters.add(layer);
    // The WebGL surface is already showing the public atlas. Do not have
    // Leaflet relayout the same large images underneath it on every move.
    // Keep private overlays completely separate and live in the DOM.
    if(image.matches('.map-base-overview,.map-base-full,.map-detail-tile,.map-zoom-public')){
      webglTiles.add(layer);
      image.classList.add('dei-public-source');
      layer.off('zoom viewreset',layer._reset,layer);
    }else image.classList.add('dei-raster');
    // Natural dimensions keep WebGL mip levels independent of Leaflet CSS zoom.
    position(layer);
    image.addEventListener('load',hooks.dirty);
    hooks.dirty();
  }
  function position(layer) {
    if(webglTiles.has(layer))return;
    const image=layer.getElement();
    if(!image)return;
    const b=layer.getBounds(),m=p.matrix(b.getWest(),HEIGHT-b.getNorth());
    const width=image.naturalWidth||1, height=image.naturalHeight||1;
    const sx=(b.getEast()-b.getWest())/width, sy=(b.getNorth()-b.getSouth())/height;
    m[0]*=sx;m[1]*=sx;m[2]*=sy;m[3]*=sy;
    image.style.setProperty('--dei-w',width+'px');
    image.style.setProperty('--dei-h',height+'px');
    image.style.setProperty('--dei-t','matrix('+m.join(',')+')');
  }
  function detach(layer) {
    vectors.detach(layer);
    if (!rasters.delete(layer))return;
    const img=layer.getElement();
    if(webglTiles.delete(layer)&&map.hasLayer(layer))layer.on('zoom viewreset',layer._reset,layer);
    if (img) {
      img.removeEventListener('load',hooks.dirty);
      img.classList.remove('dei-raster','dei-public-source');
      for(const key of ['--dei-w','--dei-h','--dei-t'])img.style.removeProperty(key);
    }
    hooks.dirty();
  }
  function added(event){attach(event.layer);}
  function syncTiles(){for(const layer of rasters)position(layer);}
  function removed(event){detach(event.layer);}
  function override(key,fn) {
    saved.set(key,Object.getOwnPropertyDescriptor(map,key));
    map[key]=fn;
  }
  // Leaflet 1.9.4 synthesises dblclick for two touch clicks within 250ms
  // even when a user taps opposite sides of the editor. Do not lose a
  // vertex or finish a route early. Keep real double-clicks and double taps.
  if(host.id==='emap') {
    const dispatch=map._fireDOMEvent;
    let previous,near=false;
    override('_fireDOMEvent',function(e,type,...rest) {
      if(type==='click') {
        near=!!previous && Math.hypot(previous.x-e.clientX,previous.y-e.clientY)<=16;
        previous={x:e.clientX,y:e.clientY};
      }
      if(type==='dblclick' && e._simulated && !near)return;
      return dispatch.call(this,e,type,...rest);
    });
  }
  override('_animateZoom',()=>{});
  override('deiNearestEdge',(ll,pts,closed)=>nearestEdge(p,ll.lng,HEIGHT-ll.lat,pts,closed));
  override('latLngToLayerPoint',value=>{
    const point=L.latLng(value);
    return L.point(...p.project(point.lng,HEIGHT-point.lat));
  });
  override('layerPointToLatLng',point=>{
    const {x,y}=L.point(point), [lon,z]=p.unproject(x,y);
    return L.latLng(HEIGHT-z,lon);
  });
  override('getBounds',()=>{
    const b=p.box();
    return L.latLngBounds([HEIGHT-b.z1,b.x0],[HEIGHT-b.z0,b.x1]);
  });
  override('setView',(latlng,z)=>{
    const point=L.latLng(latlng);
    if(!drawing)hooks.set({x:point.lng,z:HEIGHT-point.lat,zoom:z??p.zoom});
    return map;
  });
  override('setZoom',z=>{hooks.scale(z);return map;});
  override('panBy',delta=>{
    if(!drawing) {
      const d=L.point(delta),[x,z]=p.offset(p.x,p.z,d.x,d.y);
      hooks.set({x,z});
    }
    return map;
  });
  override('fitBounds',bounds=>{hooks.fit(L.latLngBounds(bounds));return map;});
  override('invalidateSize',options=>{
    originalSize({...options,pan:false,animate:false});
    if(!closed)hooks.resize();
    return map;
  });
  function alignPane() {
    // All screen coordinates already include the camera. A residual
    // PosAnimation step must never add another translation to this pane.
    if(!closed&&map._mapPane&&map._moved())L.DomUtil.setPosition(map._mapPane,L.point(0,0));
  }
  map.on('move moveend',alignPane);
  map.eachLayer(attach);
  map.on('layeradd',added);map.on('layerremove',removed);
  function paint() {
    if(closed||!p.w||!p.h)return;
    drawing=true;
    try {
      alignPane();
      if(!moving) {moving=true; map.fire('movestart');}
      if(!zooming && p.zoom!==map.getZoom()) {zooming=true;map.fire('zoomstart');}
      // Equivalent to Leaflet's own touch handler, but no second 2D pan offset.
      map._move(L.latLng(HEIGHT-p.z,p.x),p.zoom);
      map.fire('viewreset');
      if(mask&&alpha&&shape) {
        // Keep the original SVG alpha mask generated by LLFrontier. Its
        // objectBoundingBox must rotate with the world, not the viewport.
        mask.setAttribute('maskContentUnits','userSpaceOnUse');
        alpha.setAttribute('width','1600');alpha.setAttribute('height','1001');
        alpha.setAttribute('transform','matrix('+p.matrix(-160,-143).join(' ')+')');
      }
    } finally { drawing=false; }
  }
  function settle() {
    if (!moving) return;
    moving=false;
    const zoom=zooming;zooming=false;
    if(zoom)map.fire('zoomend');
    map.fire('moveend');
  }
  function destroy() {
    if (closed) return;
    closed=true;
    settle();
    map.off('move moveend',alignPane);
    map.off('layeradd',added);map.off('layerremove',removed);
    vectors.destroy();
    for(const layer of rasters)detach(layer);
    for(const [key,desc] of saved) {
      if(desc) Object.defineProperty(map,key,desc);
      else delete map[key];
    }
    if(mask&&alpha){
      alpha.removeAttribute('transform');alpha.setAttribute('width','1');alpha.setAttribute('height','1');
      mask.setAttribute('maskContentUnits','objectBoundingBox');
    }
    map._zoomAnimated=oldAnim;
    map.options.maxZoom=max;
    map.options.minZoom=min;
    map.options.zoomSnap=snap;
    enabled.forEach(name=>map[name].enable());
    if(!map._loaded)return;
    if(oldBounds)map.setMaxBounds(oldBounds);
    originalView([HEIGHT-p.z,p.x],clamp(p.zoom,map.getMinZoom(),max),{reset:true,animate:false});
  }
  return {paint,settle,destroy,rasters,syncTiles,viewport};
}
