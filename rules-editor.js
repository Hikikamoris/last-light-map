(function(){
 'use strict';
 var cloud=null,watching=false,ready=false,retryTimer=null,retryDelay=1000;
 var busy=null,draftsByOwner=new Map();
 function refresh(){if(location.hash==='#rules')rRules();if(location.hash==='#admin'&&at==='Правила')rAdm()}
 function clone(value){return JSON.parse(JSON.stringify(value))}
 function same(a,b){return JSON.stringify(a)===JSON.stringify(b)}
 function owner(){return typeof isMaster==='function'&&isMaster()?window.LLAuthState?.user?.uid||'':''}
 function readerIndex(before,next,index){
  var current=before[index];
  if(!current)return 0;
  if(same(before,next))return index;
  // Older saves have no section IDs. Prefer unique title and text, then
  // a unique title if only the contents changed. Don't guess between twins.
  function uniqueIndex(list,match){
   var first=list.findIndex(match);
   return first!==-1&&!list.some(function(row,i){return i>first&&match(row)})?first:-1;
  }
  var exact=function(row){return row[0]===current[0]&&row[1]===current[1]};
  var title=function(row){return row[0]===current[0]};
  var candidate=uniqueIndex(next,exact);
  if(candidate!==-1&&uniqueIndex(before,exact)===index)return candidate;
  candidate=uniqueIndex(next,title);
  return candidate!==-1&&uniqueIndex(before,title)===index?candidate:0;
 }
 function accept(sections){
  cloud=sections;
  if(sections?.length){
   var next=sections.map(function(r){return[projectName(r[0]),projectName(r[1])]});
   rs=readerIndex(RS,next,rs);
   RS=next;D.rules=RS;save();
  }
 }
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
    var wasReady=ready;ready=true;retryDelay=1000;
    var incoming=sections?sections.map(function(r){return[r.title,r.text]}):null;
    if(!same(incoming,cloud)){accept(incoming);refresh()}
    else if(!wasReady)refresh();
   },function(error){
    watching=false;ready=false;
    if(!['permission-denied','unauthenticated'].includes(error?.code))retry();
    refresh();
   });
  }catch(error){watching=false;ready=false;retry()}
 }
 function draftStorageKey(uid){return 'lastlight_rules_drafts_v1:'+encodeURIComponent(uid)}
 function drafts(uid){
  if(!draftsByOwner.has(uid)){
   var rows=[];try{var stored=JSON.parse(sessionStorage.getItem(draftStorageKey(uid))||'[]');if(Array.isArray(stored))rows=stored.filter(function(r){return r&&typeof r.id==='string'&&typeof r.value==='string'&&Array.isArray(r.section)})}catch(e){}
   draftsByOwner.set(uid,rows);
  }
  return draftsByOwner.get(uid);
 }
 function writeDraft(uid,id,entry){
  var rows=drafts(uid).filter(function(r){return r.id!==id});
  if(entry)rows.unshift(entry);
  draftsByOwner.set(uid,rows);
  try{if(rows.length)sessionStorage.setItem(draftStorageKey(uid),JSON.stringify(rows));else sessionStorage.removeItem(draftStorageKey(uid));return true}catch(e){return false}
 }
 async function persist(next,uid,onApplied){
  if(!uid||owner()!==uid||!ready)throw Error('Дождитесь подключения правил к общей базе.');
  if(busy)throw Error('Сохранение уже выполняется.');
  var action={},observed=cloud;busy=action;
  try{
   await LLAuth.saveRules(next,observed);
   if(owner()!==uid)return;
   // A listener can receive a more recent master edit before this save resolves.
   if(cloud===observed){accept(clone(next));if(onApplied)onApplied()}
   else if(same(cloud,next)&&onApplied)onApplied();
  }finally{if(busy===action){busy=null;refresh()}}
 }
 function showDrafts(){
  var uid=owner(),rows=uid?drafts(uid):[],host=document.getElementById('rule-drafts');
  if(!host||!rows.length)return;
  host.hidden=false;
  rows.forEach(function(row){
   var details=document.createElement('details'),summary=document.createElement('summary'),body=document.createElement('div'),discard=document.createElement('button'),parsed=LLArticles.parse(row.value);
   summary.textContent='Черновик: '+(parsed?.title||row.section[0]||'без названия');
   body.className='rules';body.innerHTML=LLArticles.render(row.value);
   discard.type='button';discard.dataset.ruleDraftDiscard=row.id;discard.textContent='Удалить только черновик';
   details.append(summary,body,discard);host.append(details);
  });
 }
 function openSection(uid){
  var index=ar,base=clone(RS),baseCloud=cloud,section=base[index],field=document.createElement('textarea');
  if(!section)return;
  var savedDrafts=drafts(uid),sectionUnique=base.filter(function(row){return same(row,section)}).length===1;
  var record=savedDrafts.find(function(r){return r.index===index&&same(r.section,section)});
  // Section indices can change when a different chapter is deleted. Resume
  // only an exact, unambiguous draft; changed chapters still need review.
  if(!record&&sectionUnique){
   var matches=savedDrafts.filter(function(r){return same(r.section,section)});
   if(matches.length===1&&matches[0].sectionUnique===true)record=matches[0];
  }
  var id=record?.id||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  field.value=record?.value||section[1];field.dataset.publicRules='1';
  field.addEventListener('input',function(){
   if(owner()!==uid)return;
   var saved=writeDraft(uid,id,{id:id,index:index,section:section,sectionUnique:sectionUnique,value:field.value});
   var note=document.getElementById('order-writing-note');
   if(note)note.textContent=saved?'Черновик сохранён в этой вкладке.':'Черновик в памяти. Не обновляйте вкладку.';
  });
  if(!LLArticles.open(field,async function(value){
   if(owner()!==uid)throw Error('Сеанс мастера изменился.');
   if(!same(RS,base)||!same(cloud,baseCloud))throw Error('Правила изменились. Ваш текст сохранён в «Черновиках правил»; сверьте его с новой версией.');
   var next=clone(base),parsed=LLArticles.parse(value);next[index]=[parsed.title,value];
   await persist(next,uid);
   var stored=drafts(uid).find(function(r){return r.id===id});
   if(stored?.value===value)writeDraft(uid,id,null);
   if(owner()===uid)refresh();
  },true,false))return;
  document.querySelector('#order-writing-dialog h2').textContent='Редактировать правила';
  document.querySelector('.order-title-label').firstChild.textContent='Название раздела';
  document.querySelector('#order-writing-title').value=LLArticles.parse(record?.value)?.title??section[0];
  document.querySelector('[data-order-submit]').textContent='Сохранить раздел';
  document.querySelector('#order-writing-note').textContent=record?'Черновик восстановлен.':'Изменения увидят все игроки после сохранения.';
  var dialog=document.getElementById('order-writing-dialog');
  dialog.addEventListener('close',function(){if(owner()===uid)refresh()},{once:true});
 }
 window.addEventListener('ll:auth-state',start);window.addEventListener('online',start);start();
 document.getElementById('adm').addEventListener('click',function(ev){
  var uid=owner(),discard=ev.target.closest('[data-rule-draft-discard]');
  if(discard&&uid&&at==='Правила'){
   if(!busy&&confirm('Удалить локальный черновик? Общие правила не изменятся.')){writeDraft(uid,discard.dataset.ruleDraftDiscard,null);refresh()}return;
  }
  var el=ev.target.closest('[data-act]');if(!el||!uid||at!=='Правила')return;
  var action=el.dataset.act;if(!['rsave','rnew','rdel'].includes(action))return;
  ev.preventDefault();ev.stopImmediatePropagation();
  if(busy)return;
  if(action==='rsave'){openSection(uid);return}
  var index=ar,next=clone(RS);
  if(action==='rnew')next.push(['Новый раздел','Текст раздела…']);
  else{
   if(next.length===1){toast('Нужен хотя бы один раздел.','error');return}
   if(!confirm('Удалить раздел?'))return;
   next.splice(index,1);
  }
  el.disabled=true;
  persist(next,uid,function(){
   if(ar===index)ar=action==='rnew'?next.length-1:Math.min(index,next.length-1);
  }).catch(function(e){if(owner()===uid)authMessage(e);el.disabled=false});
 },true);
 var base=rAdm;rAdm=function(){
  base();if(!isMaster()||at!=='Правила')return;
  var field=document.getElementById('rx'),button=document.querySelector('[data-act="rsave"]');
  if(field){var preview=document.createElement('div');preview.className='rules';preview.innerHTML=LLArticles.render(RS[ar][1]);field.replaceWith(preview)}
  var title=document.getElementById('rt');if(title){title.readOnly=true;title.setAttribute('aria-label','Название раздела')}
  if(button)button.textContent='Редактировать раздел';
  var host=document.createElement('div');host.id='rule-drafts';host.className='card';host.hidden=true;
  host.innerHTML='<h3>Черновики правил</h3><p>Хранятся в этой вкладке. Если исходный раздел изменился, откройте черновик и скопируйте нужный текст вручную.</p>';
  document.getElementById('adm').append(host);showDrafts();
  if(busy)document.querySelectorAll('#adm [data-act="rsave"],#adm [data-act="rnew"],#adm [data-act="rdel"]').forEach(function(el){el.disabled=true});
 };
})();
