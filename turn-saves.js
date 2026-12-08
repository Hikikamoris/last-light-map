(function(){
 'use strict';
 var dialog=document.createElement('dialog');dialog.className='ds-dialog';dialog.setAttribute('aria-label','Сохранённые ходы');document.body.append(dialog);
 var state=null,busy=false,opener=null,owner='',selectedPoint=null;
 function activeOwner(){return isMaster()&&LLAuthState.user?LLAuthState.user.uid:''}
 function date(c){return 'Ход '+c.turn+' · '+c.day+'.'+String(c.month).padStart(2,'0')+'.'+c.year}
 function render(message){
  var entries=state?state.entries:[];
  dialog.innerHTML='<form><div class="ds-dialog-head"><h2>Сохранённые ходы</h2><button type="button" data-close aria-label="Закрыть">×</button></div><div class="ds-dialog-body"><p>Хранятся 10 последних состояний перед сменой хода, восстановлением и удалением отряда.</p>'+(state?'<p class="ds-caption">Сейчас: '+esc(date(state.current))+'</p>':'')+'<p>Восстановятся <b>отряды, запасы, постройки, экономика, карта и игровая дата</b>. Текущие привязки игроков к отрядам сохранятся. Если в сохранении нет закреплённого отряда, восстановление будет отменено. Приказы, вердикты и аккаунты не меняются.</p><div style="display:grid;gap:8px">'+entries.map(function(e){return '<label style="display:flex;gap:12px;align-items:flex-start;padding:12px;border:1px solid var(--bd);border-radius:10px;cursor:pointer"><input type="radio" name="point" value="'+esc(e.id)+'" '+(e.id===selectedPoint?'checked':'')+' style="margin-top:5px;flex-shrink:0"><span style="min-width:0;overflow-wrap:anywhere"><b>'+esc(date(e.clock))+'</b><br><span class="ds-caption">'+(e.kind==='reset'?'Перед сбросом хода':e.kind==='restore'?'Перед восстановлением':e.kind==='squad-delete'?'Перед удалением отряда':e.kind==='legacy'?'Последний ход из прежней версии':'Перед сменой хода')+(e.kind!=='legacy'?' · '+esc(new Date(e.createdMs).toLocaleString('ru-RU')):'')+'</span></span></label>'}).join('')+'</div>'+(!entries.length&&state?'<p>Сохранений пока нет. Первое появится при переходе на следующий ход.</p>':'')+'<p>Перед восстановлением текущее состояние автоматически сохранится: к нему можно будет вернуться через это же окно.</p><p role="status" aria-live="polite">'+esc(message||'')+'</p></div><div class="ds-dialog-foot"><button type="button" data-refresh>Обновить список</button><button type="button" data-first-turn '+(!state||state.current.turn===1?'disabled':'')+'>Сбросить до первого хода</button><button type="submit" class="pr" '+(!entries.some(function(e){return e.id===selectedPoint})?'disabled':'')+'>Восстановить выбранное</button></div></form>';
 }
 function controls(value){busy=value;dialog.querySelectorAll('button,input').forEach(function(b){b.disabled=value});if(!value){if(!state?.entries.some(function(e){return e.id===selectedPoint}))dialog.querySelector('[type=submit]').disabled=true;if(!state||state.current.turn===1)dialog.querySelector('[data-first-turn]').disabled=true}}
 async function load(){
  var requester=owner;state=null;controls(true);
  try{
   var next=await LLAuth.listTurnSaves();
   if(dialog.open&&requester===activeOwner()){
    state=next;
    if(selectedPoint===null)selectedPoint=next.entries[0]?.id??null;
    var missing=selectedPoint!==null&&!next.entries.some(function(e){return e.id===selectedPoint});
    render(missing&&next.entries.length?'Выбранное сохранение больше недоступно. Выберите другое.':'');
   }
  }catch(e){if(dialog.open&&requester===activeOwner())render(e.message)}
  finally{controls(false)}
 }
 window.LLTurnSaves={open:async function(){if(!activeOwner()||busy)return;if(typeof mapDraftActive!=='undefined'&&mapDraftActive){toast('Сначала завершите работу в редакторе карты: сохраните или отмените черновик.','error');return}opener=document.activeElement;owner=activeOwner();selectedPoint=null;state=null;render('Загружаем сохранения…');dialog.showModal();await load()}};
 window.addEventListener('ll:auth-state',function(){if(dialog.open&&owner!==activeOwner()){state=null;dialog.close()}});
 dialog.addEventListener('change',function(e){
  if(!busy&&e.target.name==='point'&&e.target.checked&&state?.entries.some(function(row){return row.id===e.target.value})){
   selectedPoint=e.target.value;dialog.querySelector('[type=submit]').disabled=false;
   dialog.querySelector('[role=status]').textContent='';
  }
 });
 dialog.addEventListener('cancel',function(e){if(busy)e.preventDefault()});
 dialog.addEventListener('close',function(){if(opener&&opener.isConnected)opener.focus()});
 dialog.addEventListener('click',function(e){if(busy)return;if(e.target.closest('[data-close]'))dialog.close();else if(e.target.closest('[data-refresh]'))load();else if(e.target.closest('[data-first-turn]'))reset()});
 async function reset(){
  if(!state||busy||owner!==activeOwner()||state.current.turn===1)return;
  if(!confirm('Сбросить счётчик до хода 1?\n\nТекущая игровая дата и состояние отрядов сохранятся. Нынешний ход можно будет восстановить через сохранённые ходы.'))return;
  controls(true);try{const next=await LLAuth.resetTurnNumber(state.expectedHash);if(owner!==activeOwner()||!dialog.open)return;receiveGameClock(next);go();dialog.close();toast('Счётчик сброшен до первого хода.','ok')}catch(error){if(dialog.open&&owner===activeOwner())dialog.querySelector('[role=status]').textContent=error.message}finally{controls(false)}
 }
 dialog.addEventListener('submit',async function(e){e.preventDefault();if(busy||owner!==activeOwner()||!state)return;var id=new FormData(dialog.querySelector('form')).get('point'),entry=state.entries.find(function(v){return v.id===id});if(!entry)return;if(!confirm('Восстановить «'+date(entry.clock)+'»?\n\nОтряды, карта и дата будут заменены выбранным состоянием для всех игроков. Текущие привязки игроков сохранятся. Перед восстановлением текущее состояние сохранится в списке.'))return;var baseWorld=JSON.stringify(sharedWorldSnapshot());controls(true);try{var result=await LLAuth.restoreTurnSave(id,state.expectedHash),g=result.clock;if(owner!==activeOwner()||!dialog.open)return;if(!GAME_CLOCK||Number(g.revision||0)>=Number(GAME_CLOCK.revision||0)){if(JSON.stringify(sharedWorldSnapshot())===baseWorld)applyCloudWorld({squads:result.squads,mapJson:result.mapJson});receiveGameClock(g)}go();dialog.close();toast('Состояние восстановлено. Предыдущее доступно в сохранённых ходах.','ok')}catch(er){if(dialog.open&&owner===activeOwner())dialog.querySelector('[role=status]').textContent=er.message}finally{controls(false)}});
})();
