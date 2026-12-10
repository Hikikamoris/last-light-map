/* The public map contains only sector coordinates. Imagery and notes are unlocked together. */
(function () {
  'use strict';
  const columns = 'АБВГДЕЖЗИК';
  const sectorAssetVersions = {'r-1c1':'v6', 'r5c5':'v5', 'r5c6':'v5'};
  const sectors = new Map();
  const views = new Map();
  let published = new Map();
  let unsubscribe;
  let formSnapshot;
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
  // A seamless cloud texture shared by all concealed polygons. It is generated
  // entirely from noise and contains no samples of the underlying land.
  const fogTexture = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="384" height="288" viewBox="0 0 384 288">' +
    '<filter id="mist" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB">' +
    '<feTurbulence type="fractalNoise" baseFrequency=".009 .015" numOctaves="5" seed="41" stitchTiles="stitch"/>' +
    '<feColorMatrix type="matrix" values=".10 .13 .10 0 .070  .11 .14 .10 0 .083  .11 .14 .11 0 .081  0 0 0 0 1"/>' +
    '</filter><rect width="100%" height="100%" fill="#323935"/><rect width="100%" height="100%" filter="url(#mist)"/></svg>');
  const drifting = new Set();
  let driftX = 0, driftY = 0, driftVx = .07, driftVy = .025, driftFrame = 0;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let pendingMistFrame = null;
  function mistAllowed() { return !still.matches && !document.hidden; }
  function syncMist() {
    if (mistAllowed()) {
      if (pendingMistFrame === null) pendingMistFrame = requestAnimationFrame(moveMist);
    } else if (pendingMistFrame !== null) {
      cancelAnimationFrame(pendingMistFrame);
      pendingMistFrame = null;
    }
  }
  function moveMist() {
    pendingMistFrame = null;
    if (!mistAllowed()) return;
    driftFrame++;
    if (driftFrame % 80 === 0) {
      driftVx = Math.max(-.13,Math.min(.13,driftVx+(Math.random()-.5)*.045));
      driftVy = Math.max(-.11,Math.min(.11,driftVy+(Math.random()-.5)*.04));
    }
    driftX += driftVx;
    driftY += driftVy;
    for (const view of drifting) {
      if (!view.ready || !view.map.getContainer().offsetWidth) continue;
      const svg=view.map.getPanes().reconFog.querySelector('svg');
      const pattern=svg?.querySelector('#recon-mist-' + (view.editor?'master':'map'));
      if(pattern)pattern.setAttribute('patternTransform','translate('+driftX.toFixed(2)+' '+driftY.toFixed(2)+')');
    }
    syncMist();
  }
  document.addEventListener('visibilitychange', syncMist);
  still.addEventListener('change', syncMist);
  syncMist();
  function shadeFog(view, shape) {
    const svg = shape.getElement()?.ownerSVGElement;
    if (!svg) return;
    const ns = 'http://www.w3.org/2000/svg';
    const id = 'recon-mist-' + (view.editor ? 'master' : 'map');
    if (!svg.querySelector('#' + id)) {
      const defs = document.createElementNS(ns,'defs');
      const pattern = document.createElementNS(ns,'pattern');
      pattern.id = id;
      pattern.setAttribute('patternUnits','userSpaceOnUse');
      pattern.setAttribute('width','384');
      pattern.setAttribute('height','288');
      const image = document.createElementNS(ns,'image');
      image.setAttribute('width','384');
      image.setAttribute('height','288');
      image.setAttributeNS('http://www.w3.org/1999/xlink','href',fogTexture);
      pattern.append(image); defs.append(pattern); svg.prepend(defs);
    }
    shape.setStyle({fillColor:'url(#' + id + ') #323935'});
  }
  function sectorAt(x,y) {
    if (x >= 0 && x <= 1280 && y >= 0 && y <= 715) return null;
    return sectors.get('r' + Math.floor(y / 143) + 'c' + Math.floor(x / 160));
  }
  function visibleSector(view, id) {
    const data = published.get(id);
    const uid = !view.editor && window.LLMapPreview?.uid();
    return data && (!uid || data.visibleTo?.includes(uid)) ? data : null;
  }
  function forgetImage(view,id) {
    const item = view.images.get(id);
    if (!item) return;
    item.abort.abort();
    if (item.overlay) item.overlay.remove();
    if (item.url) URL.revokeObjectURL(item.url);
    view.images.delete(id);
  }
  let loads = 0;
  const waiting = [];
  async function pump() {
    if (loads >= 4 || !waiting.length) return;
    const job=waiting.shift();
    loads++;
    try { await job(); } finally { loads--; pump(); }
  }
  function loadImage(view, sector, fine) {
    const id = sector.id;
    const item = view.images.get(id);
    if (item && item.fine===fine) return;
    forgetImage(view,id);
    const record = {fine,abort:new AbortController()};
    view.images.set(id,record);
    const current=()=>view.images.get(id)===record && visibleSector(view,id);
    function loadFailed() {
      if (!current()) return;
      forgetImage(view,id);
      if (!view.reported) {view.reported=true;toast('Участок не загрузился. Переместите карту, чтобы повторить.','error');}
    }
    waiting.push(async () => {
      if (!current()) return;
      try {
        const assetVersion=sectorAssetVersions[id]||'v4';
        const response = await fetch('./assets/recon/'+assetVersion+'/'+id+(fine?'':'.small')+'.bin',{signal:record.abort.signal});
        if (!response.ok) throw new Error('Не удалось загрузить участок карты.');
        const bytes=await LLRecon.decrypt(id,await response.arrayBuffer());
        if (!current()) return;
        record.url=URL.createObjectURL(new Blob([bytes],{type:'image/webp'}));
        const overlay=L.imageOverlay(record.url,sector.bounds,{pane:'reconTerrain',className:'recon-terrain',interactive:false,opacity:0,alt:''});
        record.overlay=overlay;
        overlay.once('load', () => {if (current()) overlay.setOpacity(1);});
        overlay.once('error', loadFailed);
        overlay.addTo(view.map);
      } catch(error) {
        loadFailed();
      }
    });
    pump();
  }
  function syncImages(view) {
    if (!view.ready) return;
    const visible=view.map.getBounds().pad(0.06);
    for(const sector of sectors.values()){
      if(visibleSector(view,sector.id) && visible.intersects(sector.bounds) && view.map.getContainer().offsetWidth)
        loadImage(view,sector,view.map.getZoom()>=1.5);
      else forgetImage(view,sector.id);
    }
  }
  function render(view) {
    if (!view.ready) return;
    view.fog.clearLayers();
    view.marks.clearLayers();
    for(const sector of sectors.values()){
      const data=visibleSector(view,sector.id);
      if(!data || view.editor){
        const shape=L.rectangle(sector.bounds,{pane:'reconFog',interactive:false,stroke:view.editor,weight:1,color:'#c4b789',opacity:.55,
          fill:true,fillColor:'#242925',fillOpacity:data?0:1,className:data?'recon-edge':'recon-unknown'}).addTo(view.fog);
        if(!data)shadeFog(view,shape);
        if(!data) {
          const fades=[];
          const r=Number(sector.id.match(/^r(-?\d+)c/)[1]);
          const c=Number(sector.id.match(/c(-?\d+)$/)[1]);
          const open=id=>!sectors.has(id)||visibleSector(view,id);
          if(open('r'+r+'c'+(c-1)))fades.push('linear-gradient(to right, transparent, black 12%)');
          if(open('r'+r+'c'+(c+1)))fades.push('linear-gradient(to left, transparent, black 12%)');
          if(open('r'+(r-1)+'c'+c))fades.push('linear-gradient(to bottom, transparent, black 12%)');
          if(open('r'+(r+1)+'c'+c))fades.push('linear-gradient(to top, transparent, black 12%)');
          const element=shape.getElement();
          if(element&&fades.length){element.style.maskImage=fades.join(',');element.style.maskComposite='intersect';}
        }
      }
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
  function addSeam(map, url, bounds) {
    let retryTimer, disposed = false;
    function stop() { disposed = true; clearTimeout(retryTimer); }
    function load(retried) {
      const source = retried ? url + '?retry=' + Date.now() : url;
      const overlay = L.imageOverlay(source,bounds,{pane:'reconSeams',interactive:false,opacity:0,alt:''});
      overlay.once('load', () => {
        if (disposed) return;
        overlay.setOpacity(1);
        map.off('unload',stop);
      });
      overlay.once('error', () => {
        if (disposed) return;
        overlay.remove();
        if (retried) map.off('unload',stop);
        else retryTimer = setTimeout(() => load(true),8000);
      });
      overlay.addTo(map);
    }
    map.once('unload',stop);
    load(false);
  }
  function attach(map,editor) {
    if(views.has(map)) return;
    const pane=map.createPane('reconTerrain');pane.style.zIndex=409;pane.style.pointerEvents='none';
    const seamPane=map.createPane('reconSeams');seamPane.style.zIndex=411;seamPane.style.pointerEvents='none';
    const fog=map.createPane('reconFog');fog.style.zIndex=editor?444:655;fog.style.pointerEvents='none';
    const view={map,editor,images:new Map(),fog:L.layerGroup().addTo(map),marks:L.layerGroup().addTo(map)};
    for (const [side,n] of [...Array.from({length:8},(_,n)=>['north',n]),...Array.from({length:8},(_,n)=>['south',n]),...Array.from({length:5},(_,n)=>['west',n]),...Array.from({length:5},(_,n)=>['east',n])]) {
      const bounds=side==='south'?L.latLngBounds([0,n*160],[27.5,(n+1)*160])
        :side==='north'?L.latLngBounds([n===1?665:687.5,n*160],[715,(n+1)*160])
        :side==='west'?L.latLngBounds([715-(n+1)*143,0],[715-n*143,27.5])
        :L.latLngBounds([715-(n+1)*143,1252.5],[715-n*143,1280]);
      const seamVersion=side==='north'&&n===1?'seams-v6':'seams-v4';
      addSeam(map,'./assets/recon/'+seamVersion+'/'+side+n+'.webp',bounds);
    }
    views.set(map,view);map.whenReady(()=>{view.ready=true;render(view)});map.on('moveend zoomend resize',()=>syncImages(view));
    drifting.add(view);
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
    picked=null;
    delete panel.dataset.id;
    delete panel.dataset.draftOwner;
    panel.replaceChildren();
  }
  panel.addEventListener('close',()=>{if(!panel.open)clearForm();});
  function close(){if(!saving&&panel.open)panel.close();}
  function note(message){const out=panel.querySelector('[role=status]');if(out)out.textContent=message;}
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
    panel.dataset.id=id;panel.dataset.draftOwner=owner;
    const body=panel.querySelector('.ds-dialog-body');
    body.innerHTML='<label class="ds-field">Сектор<select data-sector>'+Array.from(sectors.values(),v=>'<option value="'+v.id+'" '+(v.id===id?'selected':'')+'>'+v.label+'</option>').join('')+'</select></label>'+
      (data?'<h3>Кому открыть сектор</h3><p class="ds-caption">Выбор игрока сохраняется сразу.</p><div class="recon-players"></div><h3>Метки разведки</h3><div class="recon-pins"></div><button type="button" data-review-markers hidden>Показать изменения</button>'+
        (picked?'<label class="ds-field">Название метки<input data-title maxlength="100"></label><label class="ds-field">Описание<textarea data-description maxlength="900"></textarea></label><button type="button" data-add>Поставить метку здесь</button> <button type="button" data-discard-marker-draft>Очистить черновик</button>':'<p class="ds-caption">Нажмите на место в этом секторе на карте, чтобы поставить метку.</p>'):
        '')+'<p role="status" aria-live="polite"></p>'+
      (data?'':'<button type="button" data-retry-activation hidden>Повторить подключение</button>');
    if(!data){showActivation();return;}
    if(draft){
      panel.querySelector('[data-title]').value=draft.title;
      panel.querySelector('[data-description]').value=draft.description;
      note('Восстановлен черновик метки для прежней точки этого сектора.');
    }
    const players=panel.querySelector('.recon-players');
    players.textContent='Загружаем игроков…';
    function list(rows){
      if(panel.dataset.id!==id||!players.isConnected)return;
      const directory=new Map(rows.filter(u=>u.status==='active'&&u.role==='player').map(u=>[u.uid||u.id,u.displayName||'Игрок']));
      for(const uid of data.visibleTo){
        if(!directory.has(uid))directory.set(uid,'Ранее открытый доступ · '+uid.slice(-6));
      }
      players.innerHTML=Array.from(directory,([uid,name])=>'<label><input type="checkbox" data-uid="'+esc(uid)+'" '+(data.visibleTo.includes(uid)?'checked':'')+'> '+esc(name)+'</label>').join('')||'Пока нет активных игроков.';
    }
    LLAuth.listUsers().then(list).catch(e=>{if(players.isConnected)players.textContent=e.message;});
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
  async function saveAudience(){
    if(saving||!isMaster()||!formSnapshot)return;
    const form=panel.querySelector('form'),id=panel.dataset.id;
    const before=[...formSnapshot.visibleTo];
    const selected=Array.from(panel.querySelectorAll('[data-uid]:checked'),el=>el.dataset.uid);
    if(JSON.stringify([...selected].sort())===JSON.stringify([...before].sort()))return;
    saving=true;form.inert=true;note('Сохраняем доступ…');
    try{
      await LLRecon.setAudience(id,selected,before);
      formSnapshot.visibleTo=selected;
      note('Доступ сохранён. У выбранных игроков сектор откроется автоматически.');
    }catch(error){
      panel.querySelectorAll('[data-uid]').forEach(input=>{input.checked=before.includes(input.dataset.uid)});
      note(error.message||'Не удалось сохранить доступ. Попробуйте ещё раз.');
    }finally{saving=false;form.inert=false;}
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
      const next=new Map(entries.map(v=>[v.id,v]));
      published=next;
      for(const view of views.values())render(view);
      if(panel.open&&(!isMaster()||panel.dataset.draftOwner!==syncDraftOwner())){panel.close();clearForm();}
      const latest=published.get(panel.dataset.id);
      if(panel.open&&!saving&&!formSnapshot&&latest) {
        const point=picked && {lng:picked.x,lat:715-picked.y};
        pick(panel.dataset.id,point);
      }else if(panel.open&&!saving&&formSnapshot&&markersChanged(formSnapshot,latest))flagMarkerReview();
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
    const owner=syncDraftOwner();
    if(panel.open&&(!isMaster()||panel.dataset.draftOwner!==owner)){panel.close();clearForm();}
    bind();
  });
  window.addEventListener('ll:recon-ready',bind);
  document.addEventListener('DOMContentLoaded',bind);
  window.addEventListener('load',bind);
  window.LLFrontier={bounds,attach,open,sectorAt};
})();
