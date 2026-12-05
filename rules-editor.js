(function(){
 'use strict';
 var cloud=null,watching=false,ready=false,retryTimer=null,retryDelay=1000;
 function refresh(){if(location.hash==='#rules')rRules();if(location.hash==='#admin'&&at==='Правила')rAdm()}
 function retry(){
  if(retryTimer!==null)return;
  retryTimer=setTimeout(function(){retryTimer=null;start()},retryDelay);
  retryDelay=Math.min(retryDelay*2,20000);
 }
 function start(){
  if(watching||!window.LLAuthState?.configured||!window.LLAuth?.watchRules)return;
  if(retryTimer!==null){clearTimeout(retryTimer);retryTimer=null}
  watching=true;
  try{
   window.LLAuth.watchRules(function(sections){
    ready=true;retryDelay=1000;
    cloud=sections?sections.map(function(r){return[r.title,r.text]}):null;
    if(cloud){RS=cloud.map(function(r){return[projectName(r[0]),projectName(r[1])]});D.rules=RS;save()}
    refresh();
   },function(error){
    watching=false;ready=false;
    if(!['permission-denied','unauthenticated'].includes(error?.code))retry();
   });
  }catch(error){watching=false;ready=false;retry()}
 }
 window.addEventListener('ll:auth-state',start);window.addEventListener('online',start);start();
 async function persist(next){if(!isMaster()||!ready)throw Error('Дождитесь подключения правил к общей базе.');await LLAuth.saveRules(next,cloud);cloud=JSON.parse(JSON.stringify(next));RS=next;D.rules=RS;save();refresh()}
 document.getElementById('adm').addEventListener('click',function(ev){var el=ev.target.closest('[data-act]');if(!el||!isMaster()||at!=='Правила')return;var action=el.dataset.act;if(!['rsave','rnew','rdel'].includes(action))return;ev.preventDefault();ev.stopImmediatePropagation();
  if(action==='rsave'){var field=document.createElement('textarea');field.value=RS[ar][1];field.dataset.publicRules='1';var index=ar,base=JSON.parse(JSON.stringify(RS));LLArticles.open(field,async function(value){if(JSON.stringify(RS)!==JSON.stringify(base))throw Error('Правила изменились. Закройте редактор и откройте раздел заново.');var next=JSON.parse(JSON.stringify(base)),parsed=LLArticles.parse(value);next[index]=[parsed.title,value];await persist(next)},true,false);document.querySelector('#order-writing-dialog h2').textContent='Редактировать правила';document.querySelector('.order-title-label').firstChild.textContent='Название раздела';document.querySelector('#order-writing-title').value=RS[index][0];document.querySelector('[data-order-submit]').textContent='Сохранить раздел';document.querySelector('#order-writing-note').textContent='Изменения увидят все игроки после сохранения.';return}
  var next=JSON.parse(JSON.stringify(RS));if(action==='rnew'){next.push(['Новый раздел','Текст раздела…']);ar=next.length-1}else{if(next.length===1){toast('Нужен хотя бы один раздел.','error');return}if(!confirm('Удалить раздел?'))return;next.splice(ar,1);ar=0;rs=0}el.disabled=true;persist(next).catch(function(e){authMessage(e);el.disabled=false})
 },true);
 var base=rAdm;rAdm=function(){base();if(!isMaster()||at!=='Правила')return;var field=document.getElementById('rx'),save=document.querySelector('[data-act="rsave"]');if(field){var preview=document.createElement('div');preview.className='rules';preview.innerHTML=LLArticles.render(RS[ar][1]);field.replaceWith(preview)}var title=document.getElementById('rt');if(title){title.readOnly=true;title.setAttribute('aria-label','Название раздела')}if(save)save.textContent='Редактировать раздел'};
})();
