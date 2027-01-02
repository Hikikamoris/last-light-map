(function(){
 'use strict';
 var dialog=document.createElement('dialog'),editing=null;dialog.className='ds-dialog squad-settings-dialog';dialog.setAttribute('aria-labelledby','squad-settings-title');document.body.append(dialog);
 var identityKeys=['n','l','c','x','y','territoryRadius','set','lvl','ownerUid'];
 function snapshot(s){var out={};identityKeys.forEach(function(k){out[k]=s[k]===undefined?null:s[k]});return out}
 function field(label,name,value,type,extra){return '<label class="ds-field">'+esc(label)+'<input name="'+name+'" type="'+(type||'text')+'" value="'+esc(value==null?'':value)+'" '+(extra||'')+'></label>'}
 async function open(create,id){
  if(!isMaster())return;var s=create?{id:Date.now(),n:'',l:'',c:COLORS[D.squads.length%COLORS.length],x:W/2,y:H/2,territoryRadius:TERRITORY_RADIUS_DEFAULT,set:false,lvl:1}:id!=null?D.squads.find(function(q){return String(q.id)===String(id)}):LLSquadDossier.squad();if(!s||dialog.open)return;
  var originalRadius=Number(s.territoryRadius),radius=effectiveTerritoryRadius(s.territoryRadius);
  var legacyRadius=!create&&Number.isFinite(originalRadius)&&originalRadius>=1&&originalRadius<=10000&&originalRadius!==radius;
  editing={source:JSON.parse(JSON.stringify(s)),create:create,usersReady:false,applicationReviews:new Map(),legacyRadius:legacyRadius?originalRadius:null,radiusChanged:false,reviewer:LLAuthState.user?.uid};var current=editing;
  dialog.innerHTML='<form><div class="ds-dialog-head"><h2 id="squad-settings-title">'+(create?'Создать отряд':'Настройки отряда')+'</h2><button type="button" data-settings-close aria-label="Закрыть">×</button></div><div class="ds-dialog-body"><div class="ds-form-grid">'+field('Название отряда / общины','n',s.n,'text','required maxlength="100"')+field('Глава / позывной','l',s.l,'text','maxlength="100"')+'<div class="ds-field squad-color-field">Цвет отряда<div>'+field('Выбрать цвет','c',s.c,'color')+'<span>Цвет территории и обозначений на карте</span></div></div><label class="ds-field">Закреплённый игрок<select name="playerUid" disabled><option>Загружаю аккаунты…</option></select></label></div><p class="ds-caption" data-player-note>Без игрока отряд остаётся под управлением мастеров. Назначение открывает игроку доступ к его отряду.</p><details class="settings-map-details"><summary>Дополнительные настройки</summary><div class="ds-form-grid">'+field('X на карте','x',s.x,'number','required min="-10000" max="10000" step="any"')+field('Y на карте','y',s.y,'number','required min="-10000" max="10000" step="any"')+field('Радиус территории ('+TERRITORY_RADIUS_MIN+'–'+TERRITORY_RADIUS_MAX+')','territoryRadius',radius,'number','required step="any" min="'+TERRITORY_RADIUS_MIN+'" max="'+TERRITORY_RADIUS_MAX+'"')+field('Уровень общины','lvl',s.lvl||1,'number','required min="1" max="1000"')+'</div><label class="settings-checkbox"><input name="set" type="checkbox" '+(s.set?'checked':'')+'> Поселения открыты</label><p class="ds-caption">Нарисованный контур территории сохраняется. Координаты и радиус используются для отряда без контура.'+(legacyRadius?' На карте применяется радиус '+radius+'; прежнее значение '+originalRadius+' сохранится, если не изменить это поле.':'')+'</p></details></div><div class="ds-dialog-foot"><span data-settings-error role="status"></span>'+(create?'':'<button type="button" class="squad-delete" data-settings-delete disabled>Удалить отряд</button>')+'<button type="button" data-settings-close>Отмена</button><button type="submit" class="pr" disabled>'+(create?'Создать отряд':'Сохранить')+'</button></div></form>';
  dialog.showModal();dialog.querySelector('[name=n]').focus();
  try{var results=await Promise.all([LLAuth.listUsers(),LLAuth.listApplications(),LLAuth.listMasterNotes?LLAuth.listMasterNotes().catch(function(){return []}):[]]);if(editing!==current||!dialog.open)return;
   var apps=results[1],notes=results[2],select=dialog.querySelector('[name=playerUid]'),available=results[0].filter(function(u){return ['player','master','owner'].includes(u.role)&&(u.id===s.ownerUid||(!D.squads.some(function(q){return q.ownerUid===u.id})&&apps.some(function(a){return a.id===u.id&&['pending','approved'].includes(a.status)})))});
   current.applicationReviews=new Map(apps.map(function(app){return [app.id,LLAuth.applicationReviewSnapshot(app)]}));
   select.innerHTML='<option value="">Без игрока</option>'+available.map(function(u){var note=notes.find(function(n){return n.uid===u.id});return '<option value="'+esc(u.id)+'" '+(s.ownerUid===u.id?'selected':'')+'>'+esc((note&&note.alias)||u.displayName||u.email||u.id)+'</option>'}).join('');
   if(s.ownerUid&&!available.some(function(u){return u.id===s.ownerUid})){var option=new Option('Текущий игрок · '+s.ownerUid,s.ownerUid,true,true);select.add(option)}
   current.usersReady=true;select.disabled=false;dialog.querySelector('[type=submit]').disabled=false;var remove=dialog.querySelector('[data-settings-delete]');if(remove)remove.disabled=false;
   dialog.querySelector('[data-player-note]').textContent='Для назначения доступны свободные игроки с заявкой. Выберите «Без игрока», чтобы снять текущую привязку. Состав персонажей отряда при назначении сохраняется.';
  }catch(error){if(editing===current&&dialog.open){dialog.querySelector('[data-settings-error]').textContent='Не удалось загрузить игроков. '+error.message;dialog.querySelector('[name=playerUid]').innerHTML='<option value="'+esc(s.ownerUid||'')+'">'+(s.ownerUid?'Текущий игрок':'Без игрока')+'</option>';current.usersReady=true;dialog.querySelector('[type=submit]').disabled=false;var remove=dialog.querySelector('[data-settings-delete]');if(remove)remove.disabled=false;}}
 }
 async function deleteCurrent(){
  var ed=editing,status=dialog.querySelector('[data-settings-error]');
  if(!ed||ed.create||!ed.usersReady||dialog.dataset.saving==='1'||!ed.reviewer||!isMaster()||LLAuthState.user?.uid!==ed.reviewer)return;
  if(!worldSyncReady||!worldCloudExists){status.textContent='Дождитесь подключения общей базы.';return}
  if(mapDraftActive&&mapDraftDirty){status.textContent='Сначала сохраните или отмените открытый черновик карты.';return}
  var name=String(ed.source.n||'Без названия');
  if(!confirm('Удалить отряд «'+name+'» из общей игры?\n\nЕго территория исчезнет с карты. Аккаунт игрока и приказы сохранятся, игрок потеряет привязку к этому отряду. В архиве сохранится копия всей игры перед удалением.'))return;
  var base=cloudWorldFingerprint(sharedWorldSnapshot());
  var controls=Array.from(dialog.querySelectorAll('button,input,select')).map(function(el){return [el,el.disabled]});
  dialog.dataset.saving='1';controls.forEach(function(row){row[0].disabled=true});status.textContent='Удаляю отряд…';
  try{
   var result=await LLAuth.deleteSquad(ed.source.id,ed.source);
   if(editing!==ed||LLAuthState.user?.uid!==ed.reviewer||!isMaster())return;
   if(base===cloudWorldFingerprint(sharedWorldSnapshot()))applyCloudWorld(result);
   dialog.close();toast('Отряд «'+name+'» удалён. Копия игры сохранена в архиве.','ok');
  }catch(error){if(editing===ed&&dialog.open)status.textContent=error.message||'Не удалось удалить отряд.'}
  finally{dialog.dataset.saving='0';controls.forEach(function(row){row[0].disabled=row[1]})}
 }
 dialog.addEventListener('click',function(ev){if(ev.target.closest('[data-settings-delete]'))deleteCurrent();else if(ev.target.closest('[data-settings-close]')&&dialog.dataset.saving!=='1')dialog.close()});dialog.addEventListener('cancel',function(ev){if(dialog.dataset.saving==='1')ev.preventDefault()});dialog.addEventListener('close',function(){editing=null});
 dialog.addEventListener('input',function(ev){if(editing&&ev.target.name==='territoryRadius')editing.radiusChanged=true});
 dialog.addEventListener('submit',async function(ev){ev.preventDefault();if(!editing||!editing.usersReady||dialog.dataset.saving==='1')return;var ed=editing,form=dialog.querySelector('form'),payload={id:ed.source.id};new FormData(form).forEach(function(v,k){payload[k]=['x','y','territoryRadius','lvl'].includes(k)?Number(v):String(v).trim()});payload.set=form.elements.set.checked;payload.playerUid=payload.playerUid===undefined?ed.source.ownerUid||'':payload.playerUid;
  if(!ed.reviewer||!isMaster()||LLAuthState.user?.uid!==ed.reviewer){dialog.close();return}
  if(!Number.isFinite(payload.territoryRadius)||payload.territoryRadius<TERRITORY_RADIUS_MIN||payload.territoryRadius>TERRITORY_RADIUS_MAX){dialog.querySelector('[data-settings-error]').textContent='Допустимый радиус: '+TERRITORY_RADIUS_MIN+'–'+TERRITORY_RADIUS_MAX+'.';return}
  if(!ed.radiusChanged&&ed.legacyRadius!==null)payload.territoryRadius=ed.legacyRadius;
  var old=ed.source.ownerUid||'';if(old&&old!==payload.playerUid&&!confirm('Снять текущего игрока с отряда? Отряд и его данные сохранятся.'))return;
  dialog.dataset.saving='1';dialog.querySelectorAll('button,input,select').forEach(function(el){el.disabled=true});
  try{if(!worldSyncReady||!worldCloudExists)throw Error('Дождитесь подключения общей базы.');var result=await LLAuth.manageSquad(payload,ed.create?null:snapshot(ed.source),ed.create,ed.applicationReviews.get(payload.playerUid));var i=D.squads.findIndex(function(s){return String(s.id)===String(result.id)});if(i<0)D.squads.push(result);else if(Number(D.squads[i].statsRevision||0)<=Number(result.statsRevision||0))D.squads[i]=result;LLSquadDossier.select(result.id);save();drawMap();drawFeat();drawLeg();rState();dialog.close();toast(ed.create?'Отряд создан.':'Настройки отряда сохранены.','ok');}
  catch(error){dialog.querySelector('[data-settings-error]').textContent=error.message}
  finally{dialog.dataset.saving='0';dialog.querySelectorAll('button,input,select').forEach(function(el){el.disabled=false})}
 });
 var territoryPending=new Set();
 async function changeTerritory(id){
  var uid=LLAuthState.user?.uid,squad=D.squads.find(function(q){return String(q.id)===id});
  if(!uid||!isMaster()||!squad||territoryPending.has(id))return;
  if(!worldSyncReady||!worldCloudExists){toast('Дождитесь подключения общей базы.','error');return}
  var current=squad.territoryHidden!==true,name=String(squad.n||'Без названия');
  if(current&&!confirm('Убрать территорию отряда «'+name+'» с карты? Отряд и его данные останутся в игре, а контур можно будет вернуть.'))return;
  var base=cloudWorldFingerprint(sharedWorldSnapshot());
  territoryPending.add(id);
  try{
   var result=await LLAuth.setSquadTerritoryVisible(id,!current,current);
   if(!isMaster()||LLAuthState.user?.uid!==uid)return;
   if(base===cloudWorldFingerprint(sharedWorldSnapshot()))applyCloudWorld(result);
   toast(current?'Территория убрана с карты. Отряд не удалён.':'Территория снова видна на карте.','ok');
  }catch(error){if(LLAuthState.user?.uid===uid)authMessage(error)}
  finally{territoryPending.delete(id)}
 }
 document.addEventListener('click',function(ev){
  if(!isMaster())return;
  var territory=ev.target.closest('[data-squad-territory-visibility]');
  if(territory){changeTerritory(territory.dataset.squadTerritoryVisibility);return}
  var el=ev.target.closest('[data-squad-settings]');
  if(el)open(el.dataset.squadSettings==='create',el.dataset.squadId);
 });
 window.addEventListener('ll:auth-state',function(){if(dialog.open&&(!isMaster()||editing?.reviewer!==LLAuthState.user?.uid))dialog.close()});
 window.LLSquadSettings={open:open};
})();
