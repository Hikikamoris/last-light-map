'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const app=fs.readFileSync(path.join(__dirname,'..','app.html'),'utf8').replace(/\r\n/g,'\n');
const clip=(a,b)=>app.slice(app.indexOf(a),app.indexOf(b,app.indexOf(a)+a.length));

function profile(){
 const button={disabled:false},h={uid:'m',button,callbacks:[],errors:[],draws:0};
 const source=clip('var turnAdvancePending=false;','function bindClockEditor(base){');
 const state=new Function('h',`
 var GAME_CLOCK={turn:10,revision:10},D={squads:[{id:1,n:'Первый'}]};
 const $=()=>h.button,visibleClockOwner=()=>h.uid,legacyGameClock=()=>({turn:10}),go=()=>h.draws++;
 const authMessage=e=>h.errors.push(e);
 const receiveGameClock=g=>{GAME_CLOCK=g};
 const LLAuth={advanceGameClock:base=>new Promise((resolve,reject)=>h.callbacks.push({resolve,reject,base}))};
 `+source+`
 return {D,advanceTurnFromProfile, clock(){return GAME_CLOCK}, tick:receiveGameClock};
 `)(h);
 return {...state,h};
}

test('a late successful turn response does not restore an older clock or world',async()=>{
 const p=profile(),pending=p.advanceTurnFromProfile(p.h.button),fresh=[{id:1,n:'Новый отряд'}];
 p.tick({turn:12,revision:12});p.D.squads=fresh;
 p.h.callbacks[0].resolve({clock:{turn:11,revision:11},squads:[{id:1,n:'Старый отряд'}]});
 await pending;
 assert.equal(p.clock().turn,12);
 assert.equal(p.D.squads,fresh);
 assert.equal(p.h.draws,0);
 assert.equal(p.h.button.disabled,false);
});

test('same-clock response advances local date as needed but preserves a fresher world',async()=>{
 const p=profile(),pending=p.advanceTurnFromProfile(p.h.button),fresh=[{id:1,n:'Свежая правка'}];
 p.tick({turn:11,revision:11});p.D.squads=fresh;
 p.h.callbacks[0].resolve({clock:{turn:11,revision:11},squads:[{id:1,n:'Старый отряд'}]});
 await pending;
 assert.equal(p.clock().turn,11);
 assert.equal(p.D.squads,fresh);
});

test('one request survives a replaced button, and its normal result updates both state values',async()=>{
 const p=profile(),pending=p.advanceTurnFromProfile(p.h.button);
 p.h.button={disabled:true};
 await p.advanceTurnFromProfile(p.h.button);
 assert.equal(p.h.callbacks.length,1);
 const result={clock:{turn:11,revision:11},squads:[{id:1,n:'Итог хода'}]};
 p.h.callbacks[0].resolve(result);await pending;
 assert.equal(p.clock(),result.clock);
 assert.equal(p.D.squads,result.squads);
 assert.equal(p.h.button.disabled,false);
});

test('a turn response for an old master does not apply after the account changes',async()=>{
 const p=profile(),pending=p.advanceTurnFromProfile(p.h.button);
 p.h.uid='another';
 p.h.callbacks[0].resolve({clock:{turn:11,revision:11},squads:[]});await pending;
 assert.equal(p.clock().turn,10);
 assert.equal(p.D.squads.length,1);
});

test('local reset accurately describes what it deletes and retains templates and other drafts',()=>{
 assert.match(app,/Сбросить локальную копию игры и черновики карты<\/button>/);
 const source=clip("$('rst').onclick=function()",'};\n// окно мастера');
 const control={},deleted=[],notices=[];
 new Function('$','confirm','localStorage','MAP_DRAFT_KEY','OLD_MAP_DRAFT_KEY','mapDraftKeys','location',source)(
   ()=>control,q=>{notices.push(q);return true},{removeItem:key=>deleted.push(key)},'map','old-map',()=>['map:one'],{reload(){}});
 control.onclick();
 assert.deepEqual(deleted,['lastlight','map','old-map','map:one']);
 assert.match(notices[0],/шаблоны значков и другие черновики не изменятся/);
});
