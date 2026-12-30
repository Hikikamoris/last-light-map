/* Optional map mode. No renderer, geometry, private resources or WebGL context on the 2D path. */
(() => {
  'use strict';
  if (!window.L?.Map?.addInitHook) return;
  const views=new WeakMap();
  const moduleUrl=new URL('./view.mjs',document.currentScript.src);
  const icons={
    cube:'<path d="M12 2 2 7v10l10 5 10-5V7z M2 7l10 5 10-5 M12 12v10 M7 4.5l10 5"/>',
    north:'<path d="m12 2 7 19-7-5-7 5z" fill="#e2bb66" stroke="none"/><path d="M12 2v14l-7 5z" fill="#a88243" stroke="none"/>',
    left:'<path d="M4 10a8.5 8.5 0 1 1 2 8 M4 4v6h6"/>',
    right:'<path d="M20 10a8.5 8.5 0 1 0-2 8 M20 4v6h-6"/>',
    home:'<path d="M3 21V8h7v13 M10 3h7v18 M17 12h4v9 M1 21h22 M6 12v1m0 3v1m7-10v1m0 3v1m0 3v1"/>',
    fit:'<path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6 M8 8h8v8H8z"/>',
    top:'<path d="m2 12 10-6 10 6-10 6z M2 16l10 6 10-6 M12 1v2"/>',
    info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6 M12 7v.5"/>'
  };
  const svg=key=>'<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[key]+'</svg>';
  function create(map) {
    const host=map.getContainer();
    if (!['map','emap'].includes(host.id) || views.has(map)) return;
    const bar=document.createElement('div');
    bar.className='dei-dock leaflet-control';
    bar.setAttribute('role','group');
    bar.setAttribute('aria-label','Вид карты');
    bar.innerHTML='<div class="dei-actions"></div><div class="dei-tip" role="status" hidden></div>';
    const row=bar.firstChild, tip=bar.lastChild;
    const button=(key,title,label='',show=true) => {
      const b=document.createElement('button');
      b.type='button'; b.dataset.orbit=key; b.title=title; b.setAttribute('aria-label',title);
      b.innerHTML=svg(key)+(label?'<span>'+label+'</span>':'');
      b.hidden=!show;row.append(b);
      return b;
    };
    const mode=button('cube','Включить 3D-карту','3D');
    const left=button('left','Повернуть влево (Q)','Q',false);
    const north=button('north','Ориентировать на север','',false);
    const right=button('right','Повернуть вправо (E)','E',false);
    const top=button('top','Вид сверху или под углом','Сверху',false);
    const city=button('home','Кварталы Чернолесска','Чернолесск',false);
    const fit=button('fit','Вся территория','',false);
    const info=button('info','Обозначения и управление','',false);
    const label=document.createElement('div');
    label.className='dei-scope';label.hidden=true;bar.prepend(label);
    let view=null,pending=false,cancelled=false;
    const toggle=enabled=>{
      for (const b of row.children) if (b!==mode)b.hidden=!enabled;
      mode.lastChild.textContent=enabled?'2D':'3D';
      mode.title=enabled?'Вернуть исходную карту':'Включить 3D-карту';
      mode.setAttribute('aria-label',mode.title);
      bar.classList.toggle('dei-on',enabled);
      label.hidden=!enabled;tip.hidden=true;
    };
    function feedback(s) {
      north.firstChild.style.transform='rotate('+(-s.yaw)+'deg)';
      top.lastChild.textContent=s.tilt<1?'Наклон':'Сверху';
      const text=s.missing?'Нет данных квартала · виден атлас':
        s.loading?'Загружаем участок…':s.detailed?'DEI · условные модели':'Рельеф · условная высота';
      if (text!==label.textContent) label.textContent=text;
    }
    function stop(error) {
      cancelled=true;
      const previous=view;view=null;
      try { previous?.destroy(); } finally { toggle(false); }
      if(error) {
        console.warn('3D map unavailable',error);
        tip.textContent='Не удалось запустить 3D. Открыта исходная карта. Проверьте поддержку WebGL 2.';
        tip.hidden=false;
      }
    }
    async function open(demo=false) {
      if (pending) return;
      if (view) { if (demo)view.demo();return; }
      cancelled=false;pending=true;mode.disabled=true;mode.lastChild.textContent='…';
      try {
        const {createView}=await import(moduleUrl);
        const created=await createView(map,feedback,stop);
        if (cancelled) {created.destroy();return;}
        view=created;
        toggle(true);
        view.start(demo);
      } catch(error) {stop(error);} finally {pending=false;mode.disabled=false;}
    }
    mode.onclick=()=>view?stop():open();
    left.onclick=()=>view?.turn(-30);
    right.onclick=()=>view?.turn(30);
    north.onclick=()=>view?.north();
    city.onclick=()=>view?.demo();
    fit.onclick=()=>view?.fit();
    top.onclick=()=>view?.tilt();
    info.onclick=()=>{
      tip.hidden=!tip.hidden;
      tip.innerHTML='<strong>Карта DEI · 3D</strong><p>Мышь или палец двигают карту. Колесо и щипок меняют масштаб. Q и E поворачивают вид вокруг центра.</p><p>Щёлкните по земле, чтобы выбрать центр. В редакторе используйте правую кнопку или удерживайте Shift при клике. Ластик доступен на панели инструментов.</p><p>Дома привязаны к видимым крышам атласа. Высоты, фасады, растительность и детали дворов условны. За пределами реконструкции видна исходная съёмка.</p>';
    };
    // Some mobile browsers discard the compatibility click immediately after
    // a swipe. Accept a stationary touch-up, but never a scroll, a pinch,
    // a delayed synthetic duplicate or a release outside the pressed button.
    let tap=null,lastTap=null;
    row.addEventListener('pointerdown',e=>{
      const button=e.target.closest('button');
      tap=e.pointerType==='touch'&&e.isPrimary&&button
        ? {button,id:e.pointerId,x:e.clientX,y:e.clientY}:null;
    });
    row.addEventListener('pointercancel',()=>{tap=null;});
    row.addEventListener('pointermove',e=>{
      if(tap&&Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>8)tap=null;
    });
    row.addEventListener('pointerup',e=>{
      const t=tap;tap=null;
      if(!t||t.id!==e.pointerId||t.button!==document.elementFromPoint(e.clientX,e.clientY)?.closest('button'))return;
      lastTap={button:t.button,at:performance.now()};
      t.button.click();
    });
    row.addEventListener('click',e=>{
      if(e.isTrusted&&e.detail&&lastTap&&performance.now()-lastTap.at<600
        &&e.target.closest('button')===lastTap.button) {
        e.preventDefault();e.stopImmediatePropagation();
      }
    },true);
    L.DomEvent.disableClickPropagation(bar);
    L.DomEvent.disableScrollPropagation(bar);
    host.append(bar);
    const resize=()=>bar.classList.toggle('dei-narrow',host.clientWidth<780);
    const observer=new ResizeObserver(resize);observer.observe(host);resize();
    views.set(map,{open,stop,status:()=>view?.status()||{active:false,pending}});
    map.once('unload',()=>{stop();observer.disconnect();views.delete(map);bar.remove();});
  }
  window.LLAtlas3D={
    demo:map=>views.get(map)?.open(true),
    status:map=>views.get(map)?.status()
  };
  L.Map.addInitHook(function(){this.whenReady(()=>create(this));});
})();
