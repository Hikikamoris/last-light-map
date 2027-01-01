// Loaded by preview.cjs in place of BOTH Firebase entry points, never imported from the site.
(() => {
  'use strict';
  if (location.hostname !== '127.0.0.1') throw Error('Local demonstration only');
  const params = new URLSearchParams(location.search);
  const city = {id:'sample-city', t:'city', n:'Чернолесск', x:468, y:332, c:'#d64331', caption:'Чернолесск',
    d:'Демонстрационная метка. Геометрия кварталов восстановлена по открытой части атласа DEI.',tags:'Условная реконструкция'};
  const world = {v:2,mw:1280,mh:715,turn:1,me:null,log:[],posts:[],squads:[],pts:[city],lines:[],zones:[],labels:[],zoneTypes:[]};
  if (!localStorage.getItem('lastlight')) localStorage.setItem('lastlight',JSON.stringify(world));

  const players = ['a','b'].map((id,i)=>({id,role:'player',status:'active',displayName:i?'Игрок Б':'Игрок А'}));
  const test = {id:'r-1c2',visibleTo:['a'],markers:[{
    x:400,y:-41,symbol:'post',title:'Учебный сектор',caption:'Учебный сектор',description:'Доступен по тестовому разрешению',color:'#66c8ba'
  }]};
  const personal = {id:'local-only',x:409,y:391,symbol:'post',title:'Личная метка А',caption:'Метка А',visibleTo:['a']};
  let user = 'guest', changed, receiver;
  const canRead = () => user==='master' || test.visibleTo.includes(user);
  const update = () => changed?.(canRead() ? [structuredClone(test)] : []);
  window.LLAuth = {
    listMapPreviewPlayers: async()=>players,
    listUsers: async()=>players,
    listMasterNotes: async()=>[],
    watchMapPreviewMarkers(id,callback) {
      receiver = () => callback(personal.visibleTo.includes(id)?[personal]:[]);
      receiver();
      return () => { receiver = null; };
    },
    async publishWorldMap(draft) {
      if (user !== 'master') throw Error('Only local master');
      const data=JSON.parse(localStorage.getItem('lastlight'));
      localStorage.setItem('lastlight',JSON.stringify({...data,...draft}));
    }
  };
  window.LLRecon = {
    watch(fn) { changed=fn; update(); return ()=>{changed=null;}; },
    async decrypt(id,bytes) {
      if (id!==test.id || !canRead() || new TextDecoder().decode(bytes)!=='DEI-OFFLINE-SAMPLE') throw Error('Invalid sample');
      const canvas=document.createElement('canvas');
      canvas.width=320;canvas.height=286;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#135653';ctx.fillRect(0,0,320,286);
      ctx.strokeStyle='#4f9e89';ctx.lineWidth=1;
      for(let x=-285;x<320;x+=24){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x+286,286);ctx.stroke();}
      // Isolated synthetic survey for 3D access and camera checks.
      if(window.LLAtlas3D.only){
        canvas.width=640;canvas.height=572;
        ctx.fillStyle='#504c32';ctx.fillRect(0,0,640,572);
        for(let j=0;j<572;j+=3)for(let i=0;i<640;i+=3){
          if(Math.sin(i*.07+j*.03)+Math.sin(j*.1)<.7)continue;
          ctx.fillStyle=(i+j)%2?'#606933':'#182510';ctx.fillRect(i,j,3,3);
        }
        ctx.fillStyle='#161824';ctx.fillRect(0,225,640,55);
        ctx.fillStyle='#ae9f8c';ctx.fillRect(0,192,640,6);
        for(const x of [271,300,340,364]){
          ctx.fillStyle='#989699';ctx.fillRect(x,152,16,10);
        }
      }
      const blob=await new Promise(r=>canvas.toBlob(r,'image/webp'));
      if (!canRead()) throw Error('Grant revoked');
      return blob.arrayBuffer();
    },
    async updateMarkers(id,markers,previous) {
      if(id!==test.id||user!=='master')throw Error('Доступно только мастеру демонстрации');
      if(JSON.stringify(previous)!==JSON.stringify(test.markers))throw Error('Метки изменились в другом окне.');
      test.markers=structuredClone(markers);
      update();
    },
    async setAudience(id,ids) {
      if (id!==test.id || user!=='master') throw Error('В демо доступен сектор Г1');
      test.visibleTo=ids.filter(uid=>players.some(v=>v.id===uid));update();
    }
  };
  function as(id) {
    user=id;
    const profile=id==='master'?{role:'master',status:'active',displayName:'Локальный мастер'}:players.find(v=>v.id===id);
    const state = {ready:true,configured:false,profile:profile||null,user:profile?{uid:id,displayName:profile.displayName}:null};
    update();
    window.dispatchEvent(new CustomEvent('ll:auth-state',{detail:state}));
    window.dispatchEvent(new CustomEvent('ll:private-markers',{detail:user==='master'||personal.visibleTo.includes(id)?[personal]:[]}));
    update();
  }
  window.addEventListener('load',()=>{
    const options = document.createElement('select');
    options.title='Локальный просмотр. Данные и разрешения учебные.';
    options.setAttribute('aria-label','Роль в локальной демонстрации');
    options.id='demo-role';
    options.style.cssText='max-width:145px;width:auto;font-size:12px;padding:5px 6px;border-color:#635537;color:#e2c57f';
    for (const [id,label] of [['master','Мастер'],['a','Игрок А'],['b','Игрок Б'],['guest','Гость']])
      options.add(new Option('Демо · '+label,id));
    options.onchange=()=>as(options.value);
    const target=document.getElementById('clock');
    if(target) {
      target.hidden=true;target.style.display='none';target.after(options);
      const style=document.createElement('style');
      style.textContent='body>header #demo-role {min-width:0;margin:0;min-height:33px;justify-self:end}' +
        '@media(max-width:700px){body>header:has(#demo-role){grid-template-rows:42px 33px;min-height:86px}'+
        'body>header #demo-role {grid-column:2/-1;grid-row:2;min-height:32px;max-width:100%}}'+
        '@media(min-width:701px){body>header:has(#demo-role){flex-wrap:nowrap}body>header #nav {flex:0 1 auto}}';
      document.head.append(style);
    }
    options.value=params.get('role')||'master';
    as(options.value);
    const stored=JSON.parse(localStorage.getItem('lastlight'));
    window.dispatchEvent(new CustomEvent('ll:world-data',{detail:{map:copyMapState(stored),squads:stored.squads}}));
    // The local example opens in the surveyed neighbourhood, with the real app and camera.
    if (!params.has('plain') && !params.has('default')) {
      const open = () => {
        if (!window.mapViewInitialized || !window.LLAtlas3D) return setTimeout(open,60);
        if (getComputedStyle(document.getElementById('leg')).display!=='none') document.getElementById('b-leg').click();
        window.LLAtlas3D.demo(window.map);
      };
      setTimeout(open,180);
    }
  },{once:true});
})();
