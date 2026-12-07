(function(){
 'use strict';
 var kinds={food:'Еда',water:'Вода',mats:'Материалы',ammo:'Патроны',meds:'Медикаменты',fuel:'Топливо',equipment:'Снаряжение'},A=function(v){return Array.isArray(v)?v:[]},E=esc;
 function numeric(value){var number=Number(value);return Number.isFinite(number)?number:0}
 // Costs are entered as decimals. Accumulate their decimal digits, not binary-float residuals.
 function decimal(value){
  var notation=String(numeric(value)).split('e'),parts=notation[0].split('.'),fraction=parts[1]||'';
  return {digits:BigInt(parts[0]+fraction),scale:fraction.length-(Number(notation[1])||0)};
 }
 function asNumber(digits,scale){return Number(String(digits)+'e'+(-scale))}
 function total(values){
  if(!values.length)return 0;
  var terms=values.map(decimal),scale=terms.reduce(function(max,t){return Math.max(max,t.scale)},terms[0].scale);
  var sum=terms.reduce(function(acc,t){return acc+t.digits*10n**BigInt(scale-t.scale)},0n);
  return asNumber(sum,scale);
 }
 function multiply(left,right){
  var a=decimal(left),b=decimal(right);
  return asNumber(a.digits*b.digits,a.scale+b.scale);
 }
 function resourceRow(row,runs){
  row.balance=total([row.production,-row.consumption,row.adjustment]);
  if(runs!==undefined)row.nextStock=runs?total([row.stock,row.balance]):row.stock;
  return row;
 }
 function population(settlements){return total(settlements.map(function(p){return Math.max(0,numeric(p.population))}))}
 function rosterSize(s){
  var d=s.dossier||{},n=A(s.mem).filter(function(member){return member&&typeof member==='object'&&!Array.isArray(member)}).length;
  return n||d.rosterManaged?n:Math.max(0,numeric((s.r||{}).f));
 }
 function buildingProduction(buildings,key){
  return total(buildings.map(function(b){return multiply(b[key],Math.max(1,numeric(b.quantity)||1))}));
 }
 function customRow(r,i){
  return {key:'custom:'+i,name:r.name,unit:r.unit,stock:numeric(r.stock),production:numeric(r.production),
   consumption:numeric(r.consumption),adjustment:numeric(r.adjustment)};
 }
 function rows(s){
  var d=s.dossier||{},settlements=LLDevelopment.settlements(s),buildings=LLDevelopment.buildings(s).filter(Boolean);
  var consumers=Math.max(rosterSize(s),population(settlements)),runs=!s.npc;
  var out=Object.keys(kinds).map(function(key){
   var stock=['fuel','equipment'].includes(key)?(d.stock||{})[key]:(s.r||{})[key];
   return resourceRow({key:key,name:kinds[key],stock:numeric(stock),production:buildingProduction(buildings,key),
    consumption:key==='food'||key==='water'?consumers:0,
    adjustment:total([numeric((d.economy||{})[key])].concat(settlements.map(function(p){return numeric((p.economy||{})[key])})))},runs);
  });
  A(d.resources).forEach(function(r,i){if(r)out.push(resourceRow(customRow(r,i),runs))});
  return out;
 }
 function settlementRows(s,p){
  var d=s.dossier||{},settlements=LLDevelopment.settlements(s);
  var buildings=LLDevelopment.buildings(s).filter(function(b){var owner=b&&LLDevelopment.buildingSettlement(b,settlements);return owner&&String(owner.id)===String(p.id)});
  var out=Object.keys(kinds).map(function(k){
   return resourceRow({key:k,name:kinds[k],production:buildingProduction(buildings,k),
    consumption:k==='food'||k==='water'?Math.max(0,numeric(p.population)):0,adjustment:numeric((p.economy||{})[k])});
  });
  A(d.resources).forEach(function(r,i){if(r&&r.settlementId!=null&&String(r.settlementId)===String(p.id))out.push(resourceRow(customRow(r,i)))});
  return out;
 }
 var economySelection='overall';
 function cards(values,overall){return '<div class="dev-grid">'+values.map(function(r){return '<article class="dev-entry"><h3>'+E(r.name)+'</h3><strong class="dev-balance '+(r.balance<0?'negative':'')+'">'+(r.balance>0?'+':'')+E(r.balance)+'</strong>'+(overall?'<p class="ds-caption">Общий запас: '+E(r.stock)+' '+E(r.unit||'ед.')+' · После хода: '+E(r.nextStock)+' '+E(r.unit||'ед.')+'</p>':'')+'<p class="ds-caption">Производство: '+r.production+' · Потребление: '+r.consumption+' · Поправка: '+r.adjustment+'</p></article>'}).join('')+'</div>'}
 function renderEconomy(s){var d=s.dossier||{},settlements=LLDevelopment.settlements(s);if(economySelection!=='overall'&&!settlements.some(function(p){return String(p.id)===economySelection}))economySelection='overall';var current=settlements.find(function(p){return String(p.id)===economySelection}),all=rows(s),local=current?settlementRows(s,current):[];return '<section class="ds-box"><div class="ds-titlebar"><h2>Баланс за ход</h2>'+(isMaster()?'<button data-economy-edit>Редактировать общую экономику</button>':'')+'</div><p class="ds-caption">Общий баланс учитывает все поселения, постройки и бойцов. Запасы общие; баланс поселения показывает его вклад за ход.</p>'+(s.npc?'<p class="ds-caption">Запасы этого отряда не меняются автоматически. Приведён расчётный баланс.</p>':'')+'<div class="dev-settlement-picker" role="group" aria-label="Экономика поселений"><button type="button" data-economy-view="overall" class="'+(economySelection==='overall'?'on':'')+'">Вся экономика</button>'+settlements.map(function(p){return '<button type="button" data-economy-view="'+E(p.id)+'" class="'+(current&&String(current.id)===String(p.id)?'on':'')+'">'+E(p.name)+'</button>'}).join('')+'</div>'+(current?'<h3>'+E(current.name)+'</h3><p class="ds-caption">Население: '+E(current.population==null?'не указано':current.population)+' · построек: '+LLDevelopment.buildings(s).filter(function(b){var owner=LLDevelopment.buildingSettlement(b,settlements);return owner&&String(owner.id)===String(current.id)}).length+'. Поправки поселения задаёт мастер в его карточке.</p>'+cards(local,false):((d.economyNote?'<p class="ds-detail-text">'+E(d.economyNote)+'</p>':'')+cards(all,true)+(settlements.length&&rosterSize(s)>population(settlements)?'<p class="ds-caption">Вне учтённого населения: '+E(total([rosterSize(s),-population(settlements)]))+'. Их расход включён только в общий баланс.</p>':'')))+'</section>'}

 function advance(squads){return JSON.parse(JSON.stringify(squads)).map(function(s){if(s.npc)return s;s.r=s.r||{};s.dossier=s.dossier||{};rows(s).forEach(function(r){var value=r.nextStock;if(r.key.startsWith('custom:'))s.dossier.resources[Number(r.key.slice(7))].stock=value;else if(['fuel','equipment'].includes(r.key)){s.dossier.stock=s.dossier.stock||{};s.dossier.stock[r.key]=value}else s.r[r.key]=value});if(s.r.food<=0||s.r.water<=0)s.mor=Math.max(0,(Number(s.mor)||0)-10);s.statsRevision=Number(s.statsRevision||0)+1;return s})}
 var base=LLDevelopment.render;LLDevelopment.render=function(s,tab){return tab==='Экономика'?renderEconomy(s):base(s,tab)};
 document.addEventListener('click',function(e){var button=e.target.closest('[data-economy-view]');if(!button)return;economySelection=button.dataset.economyView;rState()});
 window.inc=function(s){return Object.fromEntries(rows(s).map(function(r){return[r.key,r.balance]}))};
 // Once a snapshot is sent, don't accept edits that would be discarded by close().
 function lockSave(formDialog,status){
  var controls=Array.from(formDialog.querySelectorAll('button,input,select,textarea')).map(function(el){return {el:el,disabled:el.disabled}});
  formDialog.dataset.saving='1';
  controls.forEach(function(control){control.el.disabled=true});
  status.textContent='Сохраняем…';
  return function(){
   formDialog.dataset.saving='0';
   controls.forEach(function(control){control.el.disabled=control.disabled});
  };
 }
 var dialog=document.createElement('dialog');dialog.className='ds-dialog';document.body.append(dialog);var source;
 function input(label,key,v,text){return '<label class="ds-field">'+E(label)+'<input data-ek="'+key+'" type="'+(text?'text':'number')+'" '+(text?'maxlength="100"':'step="any" min="-1000000000" max="1000000000"')+' value="'+E(v==null?'':v)+'"></label>'}
 function resource(r){return '<section class="ds-edit-section" data-resource><div class="ds-form-grid"><label class="ds-field">Поселение<select data-ek="settlementId"><option value="">Общий ресурс</option>'+LLDevelopment.settlements(source).map(function(p){return '<option value="'+E(p.id)+'" '+(String(r.settlementId||'')===String(p.id)?'selected':'')+'>'+E(p.name)+'</option>'}).join('')+'</select></label>'+input('Название','name',r.name,true)+input('Единицы','unit',r.unit,true)+input('Запас','stock',r.stock)+input('Производство за ход','production',r.production)+input('Расход за ход','consumption',r.consumption)+input('Поправка за ход','adjustment',r.adjustment)+'</div><button type="button" data-resource-remove>Убрать ресурс</button></section>'}
 document.addEventListener('click',function(e){if(!e.target.closest('[data-economy-edit]')||!isMaster())return;source=JSON.parse(JSON.stringify(LLSquadDossier.squad()));var d=source.dossier||{};dialog.innerHTML='<form><div class="ds-dialog-head"><h2>Экономика отряда</h2></div><div class="ds-dialog-body"><p>Поправки к балансу за ход: например, −3 еды из-за порчи припасов или +5 материалов от торговли. Эффекты из раздела «Модификаторы» здесь учитываются вручную один раз.</p><div class="ds-form-grid" data-adjustments>'+Object.keys(kinds).map(function(k){return input(kinds[k],k,(d.economy||{})[k])}).join('')+'</div><label class="ds-field">Причины поправок<textarea maxlength="5000" data-economy-note>'+E(d.economyNote||'')+'</textarea></label><h3>Собственные ресурсы</h3><div data-resources>'+A(d.resources).map(resource).join('')+'</div><button type="button" data-resource-add>Добавить ресурс</button><p role="status" data-economy-error></p></div><div class="ds-dialog-foot"><button type="button" data-economy-close>Отмена</button><button type="submit" class="pr">Сохранить</button></div></form>';dialog.showModal()});
 dialog.addEventListener('click',function(e){if(dialog.dataset.saving==='1')return;if(e.target.closest('[data-economy-close]'))dialog.close();if(e.target.closest('[data-resource-add]'))dialog.querySelector('[data-resources]').insertAdjacentHTML('beforeend',resource({}));var b=e.target.closest('[data-resource-remove]');if(b)b.closest('[data-resource]').remove()});
 dialog.addEventListener('cancel',function(e){if(dialog.dataset.saving==='1')e.preventDefault()});
 dialog.addEventListener('submit',async function(e){e.preventDefault();if(!isMaster()||dialog.dataset.saving==='1')return;var d=JSON.parse(JSON.stringify(source.dossier||{})),error=dialog.querySelector('[data-economy-error]');function collect(root){return Object.fromEntries(Array.from(root.querySelectorAll('[data-ek]')).map(function(el){return[el.dataset.ek,el.type==='number'?(el.value===''?0:Number(el.value)):el.value.trim()]}))}d.economy=collect(dialog.querySelector('[data-adjustments]'));d.economyNote=dialog.querySelector('textarea').value.trim();d.resources=Array.from(dialog.querySelectorAll('[data-resource]')).map(collect);if(d.resources.some(function(r){return !r.name})){error.textContent='Укажите название каждого ресурса.';return}if(d.resources.length>50){error.textContent='Допустимо до 50 собственных ресурсов.';return}var unlock=lockSave(dialog,error);try{var result=await LLAuth.updateSquadDossier(source.id,{dossier:d},{dossier:source.dossier||null}),i=D.squads.findIndex(function(q){return String(q.id)===String(source.id)});if(i>=0&&Number(D.squads[i].statsRevision||0)<=Number(result.statsRevision||0))D.squads[i]=result;save();rState();dialog.close()}catch(er){error.textContent=er.message}finally{unlock()}});
 var historyDialog=document.createElement('dialog');historyDialog.className='ds-dialog';document.body.append(historyDialog);var historySource;
 document.addEventListener('click',function(e){if(!e.target.closest('[data-squad-history]')||!isMaster())return;historySource=JSON.parse(JSON.stringify(LLSquadDossier.squad()));historyDialog.innerHTML='<form><div class="ds-dialog-head"><h2>Журнал отряда</h2></div><div class="ds-dialog-body"><p>Одна запись на строку. Можно добавлять свои записи, менять и удалять прежние.</p><textarea maxlength="30000" rows="16" style="width:100%">'+E(A((historySource.dossier||{}).squadHistory||D.log).join('\n'))+'</textarea><p role="status"></p></div><div class="ds-dialog-foot"><button type="button" data-history-close>Отмена</button><button type="submit" class="pr">Сохранить</button></div></form>';historyDialog.showModal()});
 historyDialog.addEventListener('click',function(e){if(e.target.closest('[data-history-close]')&&historyDialog.dataset.saving!=='1')historyDialog.close()});historyDialog.addEventListener('cancel',function(e){if(historyDialog.dataset.saving==='1')e.preventDefault()});
 historyDialog.addEventListener('submit',async function(e){e.preventDefault();if(!isMaster()||historyDialog.dataset.saving==='1')return;var d=JSON.parse(JSON.stringify(historySource.dossier||{}));d.squadHistory=historyDialog.querySelector('textarea').value.split('\n').map(function(v){return v.trim()}).filter(Boolean);var error=historyDialog.querySelector('[role=status]'),unlock=lockSave(historyDialog,error);try{var result=await LLAuth.updateSquadDossier(historySource.id,{dossier:d},{dossier:historySource.dossier||null}),i=D.squads.findIndex(function(q){return String(q.id)===String(historySource.id)});if(i>=0&&Number(D.squads[i].statsRevision||0)<=Number(result.statsRevision||0))D.squads[i]=result;save();rState();historyDialog.close()}catch(er){error.textContent=er.message}finally{unlock()}});
 window.LLEconomy={rows:rows,advance:advance};
})();
