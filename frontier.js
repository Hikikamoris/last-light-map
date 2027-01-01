/* The public map contains only sector coordinates. Imagery and notes are unlocked together. */
(function () {
  'use strict';
  const columns = 'АБВГДЕЖЗИК';
  const sectors = new Map();
  const views = new Map();
  let published = new Map(), publishedScope = '';
  let unsubscribe;
  let formSnapshot, renderAudience, audienceWrite;
  let picked;
  let saving = false;
  let reconError = '';

  for (let row = -1; row <= 5; row++) {
    for (let col = -1; col <= 8; col++) {
      if (row >= 0 && row < 5 && col >= 0 && col < 8) continue;
      const id = 'r' + row + 'c' + col;
      const west = col * 160, top = row * 143;
      sectors.set(id, {id, label: columns[col+1] + (row+2), west, top,
        bounds: L.latLngBounds([715-top-143,west], [715-top,west+160])});
    }
  }
  const bounds = L.latLngBounds([-143,-160], [858,1440]);
  // The same moving cloud texture covers the entire concealed area.
  const fogTexture = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="384" height="288" viewBox="0 0 384 288">' +
    '<filter id="mist" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB">' +
    '<feTurbulence type="fractalNoise" baseFrequency=".009 .015" numOctaves="5" seed="41" stitchTiles="stitch"/>' +
    '<feColorMatrix type="matrix" values=".10 .13 .10 0 .070  .11 .14 .10 0 .083  .11 .14 .11 0 .081  0 0 0 0 1"/>' +
    '</filter><rect width="100%" height="100%" fill="#323935"/><rect width="100%" height="100%" filter="url(#mist)"/></svg>');
  const drifting = new Set();
  let driftX = 0, driftY = 0, driftVx = .17, driftVy = .06, driftFrame = 0, lastMistPaint = -Infinity;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let pendingMistFrame = null;
  let mistPaused = false;
  function mistAllowed() { return !mistPaused && !still.matches && !document.hidden; }
  // Stop the RAF loop itself during swipes and over clear inland regions.
  // The mask and the last visible texture remain mounted.
  function syncMistTargets() {
    mistPaused = true;
    for (const view of drifting) {
      if (view.ready && !view.moving && !view.mistOffscreen && view.shown) {
        mistPaused = false;
        break;
      }
    }
    syncMist();
  }
  function syncMist() {
    if (mistAllowed()) {
      if (pendingMistFrame === null) pendingMistFrame = requestAnimationFrame(moveMist);
    } else if (pendingMistFrame !== null) {
      cancelAnimationFrame(pendingMistFrame);
      pendingMistFrame = null;
    }
  }
  function moveMist(now) {
    pendingMistFrame = null;
    if (!mistAllowed()) return;
    syncMist();
    if (now - lastMistPaint < 42) return;
    lastMistPaint = now;
    driftFrame++;
    if (driftFrame % 80 === 0) {
      driftVx = Math.max(.07,Math.min(.28,driftVx+(Math.random()-.5)*.07));
      driftVy = Math.max(-.12,Math.min(.16,driftVy+(Math.random()-.5)*.06));
    }
    driftX += driftVx;
    driftY += driftVy;
    for (const view of drifting) {
      if (!view.ready || view.moving || view.mistOffscreen || !view.shown) continue;
      view.fogPattern?.setAttribute('patternTransform','translate('+driftX.toFixed(2)+' '+driftY.toFixed(2)+')');
    }
  }
  document.addEventListener('visibilitychange', syncMist);
  still.addEventListener('change', syncMist);
  syncMist();
  function shadeFog(view) {
    const shape = L.rectangle(bounds,{pane:'reconFog',interactive:false,stroke:false,
      fill:true,fillOpacity:1,fillColor:'#323935',noClip:true,className:'recon-mist'}).addTo(view.map);
    const element = shape.getElement();
    const ns = 'http://www.w3.org/2000/svg';
    const suffix = view.editor ? 'master' : 'map';
    const defs = document.createElementNS(ns,'defs');
    const pattern = document.createElementNS(ns,'pattern');
    pattern.id = 'recon-mist-' + suffix;
    pattern.setAttribute('patternUnits','userSpaceOnUse');
    pattern.setAttribute('width','384');
    pattern.setAttribute('height','288');
    const texture = document.createElementNS(ns,'image');
    texture.setAttribute('width','384');
    texture.setAttribute('height','288');
    texture.setAttribute('href',fogTexture);
    pattern.append(texture);
    const mask = document.createElementNS(ns,'mask');
    mask.id = 'recon-mask-' + suffix;
    mask.setAttribute('maskContentUnits','objectBoundingBox');
    mask.setAttribute('mask-type','alpha');
    const alpha = document.createElementNS(ns,'image');
    alpha.setAttribute('width','1');
    alpha.setAttribute('height','1');
    alpha.setAttribute('preserveAspectRatio','none');
    mask.append(alpha);
    defs.append(pattern,mask);
    element.ownerSVGElement.prepend(defs);
    // Leaflet normally clips the SVG to the viewport plus 10%. A long drag
    // moves that clip with the map until moveend. Clip at the map container
    // instead so the fog stays continuous on both sides during the gesture.
    if (element.ownerSVGElement.style) element.ownerSVGElement.style.overflow = 'visible';
    view.mist = element;
    element.setAttribute('mask','url(#'+mask.id+')');
    shape.setStyle({fillColor:'url(#'+pattern.id+') #323935'});
    view.fogPattern = pattern;
    view.fogMask = alpha;
  }
  function updateFog(view) {
    const closed = Array.from(sectors.values()).filter(({id}) => !visibleSector(view,id));
    const access = closed.map(({id}) => id).join('|');
    if (access === view.fogAccess) return;
    const canvas = document.createElement('canvas');
    const step = 2;
    const width = canvas.width = 800, height = canvas.height = 501;
    const ctx = canvas.getContext('2d');
    const data = ctx.createImageData(width,height);
    const maxFade = 40;
    // Paint the union of closed sectors. The fade extends onto visible
    // ground, so even a fully concealed corner never has a transparent seam.
    for (const {west,top} of closed) {
      const startRow = Math.max(0,Math.floor((top+143-maxFade)/step));
      const endRow = Math.min(height,Math.ceil((top+286+maxFade)/step));
      const startCol = Math.max(0,Math.floor((west+160-maxFade)/step));
      const endCol = Math.min(width,Math.ceil((west+320+maxFade)/step));
      for (let row = startRow; row < endRow; row++) {
        const y = (row+.5)*1001/height-143;
        const dy = Math.max(top-y,y-top-143,0);
        for (let col = startCol; col < endCol; col++) {
          const x = (col+.5)*step-160;
          const dx = Math.max(west-x,x-west-160,0);
          const index = (row*width+col)*4+3;
          if (data.data[index] === 255) continue;
          if (dx === 0 && dy === 0) {
            data.data[index] = 255;
            continue;
          }
          const distance = Math.sqrt(dx*dx+dy*dy);
          if (distance >= maxFade) continue;
          const fade = 29 + 6*Math.sin(x*.077+y*.043) + 4*Math.sin(x*.18-y*.105);
          const t = Math.max(0,1-distance/fade);
          data.data[index] = Math.max(data.data[index],255*t*t*(3-2*t));
        }
      }
    }
    ctx.putImageData(data,0,0);
    view.fogMask.setAttribute('href',canvas.toDataURL());
    view.closed = closed;
    view.fogAccess = access;
  }
  function sectorAt(x,y) {
    if (x >= 0 && x <= 1280 && y >= 0 && y <= 715) return null;
    return sectors.get('r' + Math.floor(y / 143) + 'c' + Math.floor(x / 160));
  }
  // The store notifies asynchronously. Never render its previous account's
  // grants while the new authentication state or profile is taking effect.
  function reconScope() {
    const {user, profile} = window.LLAuthState || {};
    if (!user?.uid) return '';
    if (['owner','master'].includes(profile?.role)) return user.uid + ':master';
    return profile?.role === 'player' && profile.status === 'active' ? user.uid + ':player' : '';
  }
  function visibleSector(view, id) {
    const scope = reconScope();
    if (!scope || scope !== publishedScope) return null;
    const data = published.get(id);
    if (!data) return null;
    const master = scope.endsWith(':master');
    if (!master) {
      return !view.editor && data.visibleTo?.includes(window.LLAuthState.user.uid) ? data : null;
    }
    const uid = !view.editor && window.LLMapPreview?.uid();
    return !uid || (window.LLMapPreview.canSeeRecon?.() && data.visibleTo?.includes(uid)) ? data : null;
  }
  // A grant can disappear while a request, a response body or a decryption
  // is pending. Recheck the live view (including the GM's player preview) at
  // every boundary. The v14 sector remains the fallback for all four quarters.
  async function readZoomSector(view, id, q, signal) {
    const current = () => !signal.aborted && visibleSector(view, id);
    if (!current()) return null;
    const response = await fetch('./assets/recon/v14/' + id + '.' + q + '.bin', {signal, priority:'low'});
    if (!current() || !response.ok) return null;
    const bytes = await response.arrayBuffer();
    if (!current()) return null;
    const image = await LLRecon.decrypt(id, bytes);
    return current() ? image : null;
  }
  function disposeImage(record) {
    if (!record) return;
    record.abort.abort();
    record.discard?.();
    if (record.overlay) {
      const image = record.overlay.getElement?.();
      record.overlay.remove();
      // Revoking a blob URL alone does not clear an already loaded image.
      image?.removeAttribute('src');
      record.overlay = null;
    }
    if (record.url) {
      URL.revokeObjectURL(record.url);
      record.url = null;
    }
  }
  function forgetImage(view,id) {
    const item = view.images.get(id);
    if (!item) return;
    view.images.delete(id);
    disposeImage(item.pending);
    disposeImage(item.shown);
  }
  const RECON_REQUEST_TIMEOUT = 45000;
  let loads = 0;
  const waiting = [];
  async function pump() {
    if (loads >= 4 || !waiting.length) return;
    const job=waiting.shift();
    loads++;
    try { await job(); } finally { loads--; pump(); }
  }
  function loadImage(view, sector, fine, inView) {
    const id = sector.id;
    let item = view.images.get(id);
    if (!item) {
      item = {shown:null,pending:null};
      view.images.set(id,item);
    }
    item.inView = inView;
    if (item.pending?.fine===fine) return;
    const previousRequest = item.pending;
    item.pending = null;
    disposeImage(previousRequest);
    if (item.shown?.fine===fine) return;
    const record = {fine,abort:new AbortController()};
    item.pending = record;
    const current=()=>view.images.get(id)===item && item.pending===record && visibleSector(view,id);
    function loadFailed() {
      if (!current()) return;
      item.pending = null;
      disposeImage(record);
      if (!item.shown) view.images.delete(id);
      if (item.inView && !view.reported) {
        view.reported=true;
        toast(item.shown?'Не удалось обновить детализацию. Переместите карту, чтобы повторить.':'Участок не загрузился. Переместите карту, чтобы повторить.','error');
      }
    }
    waiting.push(async () => {
      if (!current()) return;
      // A stalled request must release its slot for other visible sectors.
      const timeout=setTimeout(() => {
        if (current()) loadFailed();
        else record.abort.abort();
      }, RECON_REQUEST_TIMEOUT);
      try {
        const response = await fetch('./assets/recon/'+(window.LLAtlas3D?.only?'atlas1/':'v14/')+id+(fine?'':'.small')+'.bin',{signal:record.abort.signal});
        if (!response.ok) throw new Error('Не удалось загрузить участок карты.');
        const cipher=await response.arrayBuffer();
        if (!current()) return;
        const bytes=await LLRecon.decrypt(id,cipher);
        if (!current()) return;
        if(window.LLAtlas3D?.only){
          const {decode,install}=await import('./atlas3d/survey.mjs?v=pit4');
          if(!current())return;
          const terrain=await decode(bytes,sector,fine,current);
          if(!current()||!terrain)return;
          const old=item.shown;
          record.discard=install(view.map,id,terrain);
          item.pending=null;
          item.shown=record;
          disposeImage(old);
          return;
        }
        record.url=URL.createObjectURL(new Blob([bytes],{type:'image/webp'}));
        const overlay=(window.LLMapDetail?.terrainOverlay || L.imageOverlay)(record.url,sector.bounds,{pane:'reconTerrain',className:'recon-terrain',interactive:false,opacity:0,alt:''});
        record.overlay=overlay;
        overlay.once('load', () => {
          if (!current()) return;
          const previousImage = item.shown;
          item.pending = null;
          item.shown = record;
          overlay.setOpacity(1);
          disposeImage(previousImage);
        });
        overlay.once('error', loadFailed);
        overlay.addTo(view.map);
      } catch(error) {
        loadFailed();
      } finally {
        clearTimeout(timeout);
      }
    });
    pump();
  }
  function setMistHidden(view, hidden) {
    if (view.mistOffscreen === hidden) return;
    view.mistOffscreen = hidden;
    // The mask spans the entire atlas. Skip painting it over clear inland
    // areas, including while panning between two inland locations.
    if (view.mist?.style) view.mist.style.visibility = hidden ? 'hidden' : '';
  }
  function checkMist(view, viewport) {
    const south = viewport.getSouth()-40, north = viewport.getNorth()+40;
    const west = viewport.getWest()-40, east = viewport.getEast()+40;
    const clear = south>0 && north<715 && west>0 && east<1280;
    setMistHidden(view, clear || !view.closed?.some(({bounds:b}) =>
      south<=b.getNorth() && north>=b.getSouth() && west<=b.getEast() && east>=b.getWest()));
  }
  // Inside the public rectangle there is no frontier imagery to update.
  // Avoid a synchronous layout read and scanning every grant after each swipe.
  function moved(view, viewport=view.map.getBounds()) {
    if (view.shown && view.mistOffscreen && !view.images.size) {
      const area=viewport.pad(.85);
      if (area.getSouth()>40 && area.getNorth()<675 && area.getWest()>40 && area.getEast()<1240) return;
    }
    syncImages(view,viewport);
  }
  function syncImages(view, viewport=view.map.getBounds()) {
    if (!view.ready) return;
    view.shown = !!view.map.getContainer().offsetWidth;
    checkMist(view,viewport);
    syncMistTargets();
    // Start visible requests first. Keep a small, bounded margin of authorised
    // terrain mounted during reversals. These are always under the zoom tiles.
    const visible = viewport.pad(.06), nearby = view.map.getZoom() < 0 ? visible : viewport.pad(.85);
    const fine = window.LLAtlas3D?.only || view.map.getZoom()>=1.5;
    const fringe = [];
    for (const sector of sectors.values()) {
      if (!view.shown || !visibleSector(view,sector.id) || !nearby.intersects(sector.bounds)) {
        forgetImage(view,sector.id);
      } else if (visible.intersects(sector.bounds)) {
        loadImage(view,sector,fine,true);
      } else {
        const {bounds:b} = sector;
        const dx = Math.max(0,b.getWest()-viewport.getEast(),viewport.getWest()-b.getEast());
        const dy = Math.max(0,b.getSouth()-viewport.getNorth(),viewport.getSouth()-b.getNorth());
        fringe.push({sector,distance:dx*dx+dy*dy});
      }
    }
    fringe.sort((a,b)=>a.distance-b.distance);
    let hd = 0, small = 0;
    for (const {sector} of fringe) {
      const item = view.images.get(sector.id);
      if (fine && (item?.shown?.fine || item?.pending?.fine) && hd<1) {
        hd++;
        loadImage(view,sector,true,false);
      } else if (!item?.shown?.fine && small<2) {
        small++;
        loadImage(view,sector,false,false);
      } else forgetImage(view,sector.id);
    }
  }
  function onDrag(view) {
    if (!view.ready || !view.moving) return;
    const viewport = view.map.getBounds();
    // The renderer is clipped at the map viewport, so restore the pattern
    // immediately as the pan approaches concealed land. Never wait for moveend.
    if (view.mistOffscreen) checkMist(view,viewport);
    if (!published.size || view.zooming) return;
    const now = Date.now();
    if (now-view.lastSync<120) return;
    view.lastSync = now;
    moved(view,viewport);
  }
  function render(view) {
    view.zoomTiles?.accessChanged();
    if (!view.ready) return;
    updateFog(view);
    view.sectorGrid?.clearLayers();
    view.marks.clearLayers();
    for(const sector of sectors.values()){
      const data=visibleSector(view,sector.id);
      if(view.editor)L.rectangle(sector.bounds,{pane:'reconFog',interactive:false,weight:1,color:'#c4b789',
        opacity:.55,fill:false,className:data?'recon-edge':'recon-unknown'}).addTo(view.sectorGrid);
      if(!data) continue;
      for(const pin of data.markers||[]){
        if(sectorAt(pin.x,pin.y)?.id!==sector.id) continue;
        const icon=markerIconForPoint({t:pin.symbol,c:pin.color,caption:pin.caption},17);
        L.marker([715-pin.y,pin.x],{icon,title:pin.title}).bindPopup('<b>'+esc(pin.title)+'</b><p>'+esc(pin.description||'')+'</p>').addTo(view.marks);
      }
    }
    syncImages(view);
  }
  // The main raster already covers these strips. Show each transition only
  // after its image is ready, so a failed overlay cannot mask it with a box.
  function attach(map,editor) {
    if(views.has(map)) return;
    const pane=map.createPane('reconTerrain');pane.style.zIndex=409;pane.style.pointerEvents='none';
    const fog=map.createPane('reconFog');fog.style.zIndex=editor?444:655;fog.style.pointerEvents='none';
    const view={map,editor,images:new Map(),marks:L.layerGroup().addTo(map)};
    if(!window.LLAtlas3D?.only)view.zoomTiles = window.LLMapDetail?.attachZoom?.(map,
      id => !!visibleSector(view, id),
      (id, q, signal) => readZoomSector(view, id, q, signal));
    if(editor)view.sectorGrid=L.layerGroup().addTo(map);
    // The public raster now includes the approved edge artwork.
    views.set(map,view);map.whenReady(()=>{shadeFog(view);view.ready=true;render(view)});
    map.on('movestart',()=>{view.moving=true;syncMistTargets();});
    map.on('zoomstart',()=>{view.zooming=true;});
    map.on('zoomanim',e=>{
      if (!view.mistOffscreen || !view.closed?.length) return;
      // The map uses Simple CRS. Keep the full-atlas mist mask asleep when
      // both the pinch and its target rectangle are entirely inland.
      if (e?.center && map.options?.crs?.scale && map.getSize) {
        const half=map.getSize().divideBy(2*map.options.crs.scale(e.zoom));
        const {lat,lng}=e.center;
        if (lat-half.y>40 && lat+half.y<675 && lng-half.x>40 && lng+half.x<1240) return;
      }
      setMistHidden(view,false);
    });
    map.on('zoomend',()=>{view.zooming=false;});
    map.on('move',()=>onDrag(view));
    map.on('moveend',()=>{view.moving=false;moved(view);});
    map.on('resize',()=>syncImages(view));
    // The map and editor can trade visibility without a Leaflet moveend.
    const mistObserver = typeof ResizeObserver === "function" ? new ResizeObserver(()=>{
      if (view.ready && !!map.getContainer().offsetWidth !== view.shown) syncImages(view);
    }) : null;
    mistObserver?.observe(map.getContainer());
    drifting.add(view);
    syncMistTargets();
    map.once('unload',()=>{
      for (const id of view.images.keys()) forgetImage(view,id);
      mistObserver?.disconnect();
      drifting.delete(view);
      syncMistTargets();
      views.delete(map);
    });
    if(!editor){
      map.on('click', e=>{
        const sector=sectorAt(e.latlng.lng,715-e.latlng.lat);
        if(sector && !visibleSector(view,sector.id))
          L.popup().setLatLng(e.latlng).setContent('<b>Сектор '+sector.label+'</b><p>Местность ещё не разведана.</p>').openOn(map);
      });
      return;
    }
    const wrap=map.getContainer().parentElement;
    let start=null;
    wrap.addEventListener('pointerdown',e=>{start=[e.clientX,e.clientY]},{capture:true});
    wrap.addEventListener('click',e=>{
      if(!map.getContainer().contains(e.target)||e.target.closest('.leaflet-control,.leaflet-popup,button,a,input'))return;
      const ll=map.mouseEventToLatLng(e),sector=sectorAt(ll.lng,715-ll.lat);
      if(!sector)return;
      e.stopImmediatePropagation();e.preventDefault();
      if(start&&Math.hypot(e.clientX-start[0],e.clientY-start[1])>9)return;
      if(isMaster())open(sector,ll);
    },true);
  }
  const panel=document.createElement('dialog');
  panel.className='ds-dialog recon-dialog';
  panel.setAttribute('aria-label','Разведка');
  // Unsaved Recon notes stay in this tab and cannot follow an account change.
  const markerDrafts=new Map();
  let markerDraftOwner='';
  function syncDraftOwner(){
    const owner=isMaster()?(window.LLAuthState?.user?.uid||''):'';
    if(owner!==markerDraftOwner){markerDraftOwner=owner;markerDrafts.clear();}
    return owner;
  }
  function rememberMarkerDraft(){
    const owner=syncDraftOwner(),id=panel.dataset.id;
    const title=panel.querySelector('[data-title]'),description=panel.querySelector('[data-description]');
    if(!owner||owner!==panel.dataset.draftOwner||!id||!picked||!title||!description)return;
    if(!title.value&&!description.value){markerDrafts.delete(id);return;}
    markerDrafts.set(id,{point:{...picked},title:title.value,description:description.value});
  }
  function markersChanged(before,latest){
    return !!latest&&JSON.stringify(before.markers||[])!==JSON.stringify(latest.markers||[]);
  }
  function flagMarkerReview(){
    const review=panel.querySelector('[data-review-markers]');
    if(!review)return;
    review.hidden=false;
    panel.querySelectorAll('[data-add],[data-remove]').forEach(button=>{button.disabled=true});
    note('Метки изменились в другом окне. Черновик сохранён. Покажите изменения, проверьте список и повторите сохранение.');
  }
  panel.addEventListener('input',e=>{if(e.target.matches('[data-title],[data-description]'))rememberMarkerDraft();});
  function clearForm(){
    formSnapshot=null;
    renderAudience=null;
    picked=null;
    delete panel.dataset.id;
    delete panel.dataset.draftOwner;
    panel.replaceChildren();
  }
  panel.addEventListener('close',()=>{if(!panel.open)clearForm();});
  function close(){if(!saving&&panel.open)panel.close();}
  function note(message){const out=panel.querySelector('[data-recon-note]');if(out)out.textContent=message;}
  function showActivation() {
    const retry=panel.querySelector('[data-retry-activation]');
    if(!retry)return;
    const recon=window.LLRecon;
    note(reconError || recon?.activation || 'Подключаем разведку…');
    retry.hidden=!recon?.retryActivation || !(reconError || recon.canRetryActivation);
  }
  function pick(id,ll){
    const s=sectors.get(id),owner=syncDraftOwner(),draft=owner&&markerDrafts.get(id);
    picked=draft?{...draft.point}:ll?{x:Math.min(s.west+159.99,Math.max(s.west+.01,ll.lng)),y:Math.min(s.top+142.99,Math.max(s.top+.01,715-ll.lat))}:null;
    const data=published.get(id);
    formSnapshot=data?JSON.parse(JSON.stringify(data)):null;
    renderAudience=null;
    panel.dataset.id=id;panel.dataset.draftOwner=owner;
    const body=panel.querySelector('.ds-dialog-body');
    body.innerHTML='<label class="ds-field">Сектор<select data-sector>'+Array.from(sectors.values(),v=>'<option value="'+v.id+'" '+(v.id===id?'selected':'')+'>'+v.label+'</option>').join('')+'</select></label>'+
      (data?'<h3>Кому открыть сектор</h3><p class="ds-caption">Выбор игрока сохраняется сразу.</p><div class="recon-players"></div><h3>Метки разведки</h3><div class="recon-pins"></div><button type="button" data-review-markers hidden>Показать изменения</button>'+
        (picked?'<label class="ds-field">Название метки<input data-title maxlength="100"></label><label class="ds-field">Описание<textarea data-description maxlength="900"></textarea></label><button type="button" data-add>Поставить метку здесь</button> <button type="button" data-discard-marker-draft>Очистить черновик</button>':'<p class="ds-caption">Нажмите на место в этом секторе на карте, чтобы поставить метку.</p>'):
        '')+'<p data-recon-note role="status" aria-live="polite"></p>'+
      (data?'':'<button type="button" data-retry-activation hidden>Повторить подключение</button>');
    if(!data){showActivation();return;}
    if(draft){
      panel.querySelector('[data-title]').value=draft.title;
      panel.querySelector('[data-description]').value=draft.description;
      note('Восстановлен черновик метки для прежней точки этого сектора.');
    }
    const players=panel.querySelector('.recon-players');
    const current=()=>panel.open&&panel.dataset.id===id&&players.isConnected&&owner===syncDraftOwner();
    let rows;
    renderAudience=()=>{
      if(!rows||!current())return;
      const activeElement=document.activeElement;
      const focusedUid=players.contains(activeElement)?activeElement.dataset.uid:null;
      const readers=formSnapshot.visibleTo;
      const directory=new Map(rows.filter(u=>u.role==='player'&&u.id).map(u=>[
        u.id,{name:String(u.displayName||'Игрок'),active:u.status==='active',registered:true}
      ]));
      const counts=new Map();
      for(const player of directory.values())counts.set(player.name,(counts.get(player.name)||0)+1);
      for(const uid of readers){
        if(!directory.has(uid))directory.set(uid,{name:'Ранее открытый доступ · '+uid.slice(-6),active:false});
      }
      const entries=[...directory].sort((a,b)=>Number(b[1].active)-Number(a[1].active)||a[1].name.localeCompare(b[1].name,'ru'));
      players.innerHTML=entries.map(([uid,player])=>{
        const granted=readers.includes(uid);
        const name=player.name+(counts.get(player.name)>1?' ('+uid.slice(-6)+')':'');
        return '<label><input type="checkbox" data-uid="'+esc(uid)+'" '+(granted?'checked':'')+
          (!player.active&&!granted?' disabled':'')+'> '+esc(name)+(player.active||
            !player.registered?'':' · наблюдатель')+'</label>';
      }).join('')||'Пока нет зарегистрированных игроков.';
      if(entries.some(([,player])=>!player.active&&player.registered)){
        players.insertAdjacentHTML('beforeend','<p class="ds-caption">Наблюдатели не видят разведданные. Сначала назначьте отряд в окне мастера.</p>');
      }
      if(focusedUid)Array.from(players.querySelectorAll('[data-uid]')).find(el=>el.dataset.uid===focusedUid)?.focus({preventScroll:true});
    };
    async function loadPlayers(){
      players.textContent='Загружаем игроков…';
      try{
        const result=await LLAuth.listMapPreviewPlayers();
        if(!current())return;
        rows=result;
        renderAudience();
      }catch(error){
        if(!current())return;
        players.innerHTML='<p role="status">Не удалось загрузить список игроков.</p><button type="button">Повторить загрузку списка</button>';
        players.querySelector('button').onclick=()=>{if(current())void loadPlayers();};
      }
    }
    void loadPlayers();
    panel.querySelector('.recon-pins').innerHTML=(data.markers||[]).map((m,i)=>'<div><span>'+esc(m.title)+'</span><button type="button" data-remove="'+i+'">Убрать</button></div>').join('')||'Меток пока нет.';
  }
  function open(sector,ll){
    if(!isMaster()||saving)return;
    if(!panel.isConnected)document.body.append(panel);
    panel.innerHTML='<form><div class="ds-dialog-head"><h2>Разведка</h2><button type="button" data-close aria-label="Закрыть">×</button></div><div class="ds-dialog-body"></div><div class="ds-dialog-foot"><button type="button" data-close>К карте</button></div></form>';
    pick(sector?.id||sectors.keys().next().value,ll);
    if(!panel.open)panel.showModal();
  }
  panel.addEventListener('cancel',e=>{if(saving)e.preventDefault()});
  panel.addEventListener('submit',e=>e.preventDefault());
  async function edit(fn,onSuccess){
    if(saving||!isMaster())return;
    const form=panel.querySelector('form');
    saving=true;form.inert=true;note('Сохраняем…');
    try{await fn();if(onSuccess)onSuccess();if(panel.open&&form.isConnected){panel.close();toast('Разведданные сохранены.','ok');}}
    catch(e){if(form.isConnected){if(/Метки изменились в другом окне/.test(e.message||''))flagMarkerReview();else note(e.message||'Не удалось сохранить разведданные.');}}
    finally{saving=false;form.inert=false;}
  }
  function audienceKey(readers){return JSON.stringify([...readers].sort());}
  function syncAudience(latest){
    if(!latest||!formSnapshot)return false;
    const readers=latest.visibleTo;
    const key=audienceKey(readers);
    if(audienceWrite){
      if(key!==audienceWrite.key){
        audienceWrite.key=key;
        audienceWrite.latest=readers;
      }
      return false;
    }
    if(key===audienceKey(formSnapshot.visibleTo))return false;
    formSnapshot.visibleTo=[...readers];
    renderAudience?.();
    return true;
  }
  async function saveAudience(){
    if(saving||!isMaster()||!formSnapshot)return;
    const form=panel.querySelector('form'),id=panel.dataset.id,owner=panel.dataset.draftOwner;
    const before=[...formSnapshot.visibleTo];
    const selected=Array.from(panel.querySelectorAll('[data-uid]:checked'),el=>el.dataset.uid);
    const key=audienceKey(before);
    if(audienceKey(selected)===key)return;
    const write=audienceWrite={key,latest:null};
    const current=()=>panel.open&&form.isConnected&&panel.dataset.id===id&&owner===syncDraftOwner();
    saving=true;form.inert=true;note('Сохраняем доступ…');
    try{
      await LLRecon.setAudience(id,selected,before);
      if(!current())return;
      const readers=write.latest??selected;
      formSnapshot.visibleTo=[...readers];
      form.inert=false;
      renderAudience?.();
      note(audienceKey(readers)===audienceKey(selected)?'Доступ сохранён. У выбранных игроков сектор откроется автоматически.':'Показан актуальный список доступа.');
    }catch(error){
      if(!current())return;
      formSnapshot.visibleTo=[...(write.latest??before)];
      form.inert=false;
      renderAudience?.();
      const message=error.message||'Не удалось сохранить доступ. Попробуйте ещё раз.';
      note(write.latest&&message.startsWith('Другой мастер уже изменил доступ.')?
        'Доступ изменился в другой вкладке. Список обновлён, повторите выбор.':message);
    }finally{audienceWrite=null;saving=false;form.inert=false;}
  }
  panel.addEventListener('change',e=>{
    if(saving||panel.dataset.draftOwner!==syncDraftOwner())return;
    if(e.target.matches('[data-sector]')){const sector=sectors.get(e.target.value);if(window.EM)EM.panTo(sector.bounds.getCenter());pick(e.target.value);return;}
    if(e.target.matches('[data-uid]')){void saveAudience();return;}
  });
  panel.addEventListener('click',async e=>{
    const button=e.target.closest('button');
    if(!button||saving||button.disabled||panel.dataset.draftOwner!==syncDraftOwner())return;
    if(button.hasAttribute('data-close'))return close();
    if(button.hasAttribute('data-retry-activation') && isMaster()){
      button.disabled=true;
      reconError='';
      try{await LLRecon.retryActivation();}
      catch(error){reconError=error.message || 'Не удалось подключить разведку.';}
      finally{if(button.isConnected){button.disabled=false;showActivation();}}
      return;
    }
    const id=panel.dataset.id,old=formSnapshot;
    if(!old)return;
    if(button.hasAttribute('data-review-markers')){
      if(!markersChanged(old,published.get(id))){
        note('Ждём обновления списка меток. Черновик сохранён.');
        return;
      }
      rememberMarkerDraft();
      const point=picked&&{lng:picked.x,lat:715-picked.y};
      pick(id,point);
      if(formSnapshot)note('Показан актуальный список меток. Проверьте его и повторите сохранение.');
      return;
    }
    if(button.hasAttribute('data-discard-marker-draft')){
      markerDrafts.delete(id);
      pick(id,null);
      if(formSnapshot)note('Черновик очищен. Чтобы поставить новую метку, выберите точку на карте.');
      return;
    }
    const pins=old.markers||[];
    if(button.hasAttribute('data-remove'))return edit(()=>LLRecon.updateMarkers(id,pins.filter((_,i)=>i!==Number(button.dataset.remove)),pins));
    if(button.hasAttribute('data-add')&&picked){
      const title=panel.querySelector('[data-title]').value.trim();
      if(!title){note('Введите название метки.');return;}
      rememberMarkerDraft();
      const owner=markerDraftOwner,draft=markerDrafts.get(id);
      const pin={...picked,id:crypto.randomUUID(),title,description:panel.querySelector('[data-description]').value.trim(),color:'#e4bd5b',symbol:'post',caption:''};
      edit(()=>LLRecon.updateMarkers(id,pins.concat(pin),pins),()=>{
        if(syncDraftOwner()===owner&&markerDrafts.get(id)===draft)markerDrafts.delete(id);
      });
    }
  });
  function bind(){
    if(!window.LLRecon || unsubscribe)return;
    unsubscribe=LLRecon.watch(entries=>{
      reconError='';
      publishedScope = reconScope();
      published = publishedScope ? new Map(entries.map(v=>[v.id,v])) : new Map();
      for(const view of views.values())render(view);
      if(panel.open&&(!isMaster()||panel.dataset.draftOwner!==syncDraftOwner())){panel.close();clearForm();}
      const latest=published.get(panel.dataset.id);
      if(panel.open&&!saving&&!formSnapshot&&latest) {
        const point=picked && {lng:picked.x,lat:715-picked.y};
        pick(panel.dataset.id,point);
      }else if(panel.open&&formSnapshot&&latest){
        if(syncAudience(latest)&&!saving&&!markersChanged(formSnapshot,latest))note('Доступ обновился в другой вкладке.');
        if(!saving&&markersChanged(formSnapshot,latest))flagMarkerReview();
      }
    },e=>{
      const message=e.message||String(e);
      if(reconError!==message&&!isMaster())toast(message,'error');
      reconError=message;
      if(formSnapshot)note(reconError);else showActivation();
    });
  }
  window.addEventListener('ll:map-preview-perspective', () => {
    for(const view of views.values()) if(!view.editor) render(view);
  });
  window.addEventListener('ll:recon-activation',()=>{reconError='';showActivation();});
  window.addEventListener('ll:auth-state',()=>{
    const scope = reconScope();
    if (scope !== publishedScope) {
      // Purge both mounted images and detached zoom records immediately;
      // do not wait for the next recon snapshot or the end of a gesture.
      published = new Map();
      publishedScope = scope;
      for (const view of views.values()) render(view);
    }
    const owner=syncDraftOwner();
    if(panel.open&&(!isMaster()||panel.dataset.draftOwner!==owner)){panel.close();clearForm();}
    bind();
  });
  window.addEventListener('ll:recon-ready',bind);
  document.addEventListener('DOMContentLoaded',bind);
  window.addEventListener('load',bind);
  window.LLFrontier={bounds,attach,open,sectorAt};
})();
