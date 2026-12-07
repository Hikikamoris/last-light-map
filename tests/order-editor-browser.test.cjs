'use strict';
const assert = require('node:assert/strict');
const {join} = require('node:path');
const {test} = require('node:test');
const chromiumPath=process.env.LL_CHROMIUM_PATH;
const playwrightPath=process.env.LL_PLAYWRIGHT_PATH;

test('order editor regressions in Chromium', {skip:!chromiumPath||!playwrightPath}, async t=>{
  const {chromium}=require(playwrightPath);
  const browser=await chromium.launch({executablePath:chromiumPath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(()=>browser.close());
  function script(page,name){return page.addScriptTag({path:join(__dirname,'..',name+'.js')})}
  async function pageFor(html){
    const page=await browser.newPage({viewport:{width:360,height:800}});
    page.setDefaultTimeout(2500);
    await page.route('**/*',r=>r.abort());
    await page.setContent('<!doctype html><meta charset="utf-8">'+html);
    await page.evaluate(()=>{
      window.esc=s=>String(s??'').replace(/[<>"&]/g,k=>({'<':'&lt;','>':'&gt;','"':'&quot;','&':'&amp;'}[k]));
      window.toast=(message)=>{window.note=message};
      window.isMaster=()=>true;
      window.LLAuthState={user:{uid:'master'}};
    });
    return page;
  }
  const plain='<table><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr><tr><td>E</td><td>F</td></tr></table>';
  async function tableCase(label,html,index,check) {
    await t.test(label,async lab=>{
      const page=await pageFor('<style>[hidden]{display:none!important}.table-edge-layer>button{position:absolute}</style><dialog style="width:230px"><div class="order-writing-top"></div><div contenteditable>'+html+'</div></dialog>');
      lab.after(()=>page.close());
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await script(page,'order-tables');
      await page.evaluate(i=>{
        const dialog=document.querySelector('dialog'), body=dialog.querySelector('[contenteditable]');
        dialog.showModal();window.changes=0;LLOrderTables.install(dialog,body,()=>changes++);
        const el=body.querySelectorAll('td')[i];body.focus();getSelection().collapse(el.firstChild,0);
      },index);
      await page.waitForFunction(()=>!document.querySelector('.table-edge-layer').hidden);
      const click=selector=>page.locator(selector).evaluate(node=>node.click());
      const action=id=>click('.order-table-tools button[data-table-action="'+id+'"]');
      const axis=async (label,operation)=>{
        await click('[aria-label="'+label+'"]');if(operation)await click('[data-edge-action="'+operation+'"]');
      };
      await check({page, action, axis});
      assert.deepEqual(errors,[]);
    });
  }
  const merged='<table><tr><td rowspan="2">A</td><td>B</td></tr><tr><td>C</td></tr><tr><td>D</td><td>E</td></tr></table>';
  await tableCase('row menu deletes the selected axis under a rowspan',merged,1,async({page,axis})=>{
    await axis('Меню строки 2','delete');
    assert.deepEqual(await page.locator('tr').allTextContents(),['AB','DE']);
  });
  await tableCase('deleting a column with a remaining rowspan restores focus and persists',merged,2,async({page,action})=>{
    await action('col-delete');
    assert.equal(await page.evaluate(()=>changes),1);
    assert.deepEqual(await page.locator('tr').allTextContents(),['A','','D']);
    assert.equal(await page.locator('td').first().getAttribute('rowspan'),'2');
  });
  await tableCase('column insertion preserves the existing width ratio',plain.replace('<table>','<table data-column-widths="75,25">'),0,async({page,action})=>{
    await action('col-after');
    const v=(await page.locator('table').getAttribute('data-column-widths')).split(',').map(Number);
    assert.equal(v.length,3); assert.ok(Math.abs(v[0]/v[2]-3)<0.001);
  });
  await tableCase('row height follows its row on insertion',plain.replace('<tr>','<tr data-row-height="100" style="height:100px">'),0,async({page,action})=>{
    await action('row-before');
    assert.deepEqual(await page.locator('tr[data-row-height="100"]').allTextContents(),['AB']);
  });
  await tableCase('merging a different column retains manual cell width',plain.replace('<td>A</td>','<td data-cell-width="190" style="width:190px">A</td>'),1,async({page,action})=>{
    await action('merge-down');
    assert.equal(await page.locator('td').first().getAttribute('data-cell-width'),'190');
  });
  await tableCase('native undo and redo treat merge as a separate step from typing',plain+'<p>Конец</p>',0,async({page,action})=>{
    await page.evaluate(()=>getSelection().collapse(document.querySelector('[contenteditable]>p').firstChild,5));
    await page.keyboard.type('!!!');
    await page.evaluate(()=>getSelection().collapse(document.querySelector('td').firstChild,0));
    await page.waitForFunction(()=>document.querySelector('.table-cell-selected')?.textContent==='A');
    await action('merge-right');
    assert.equal(await page.locator('tr').first().locator('td').count(),1);
    await page.keyboard.press('Control+z');
    assert.equal(await page.locator('tr').first().locator('td').count(),2);
    assert.equal(await page.locator('[contenteditable]>p').textContent(),'Конец!!!');
    await page.keyboard.press('Control+z');
    assert.equal(await page.locator('[contenteditable]>p').textContent(),'Конец');
    await page.keyboard.press('Control+Shift+z');
    await page.keyboard.press('Control+Shift+z');
    assert.equal(await page.locator('tr').first().locator('td').count(),1);
    assert.equal(await page.locator('[contenteditable]>p').textContent(),'Конец!!!');
    assert.ok(await page.evaluate(()=>changes)>=3);
  });
  await tableCase('deleting the table or moving outside closes edge controls',plain+'<p>Далее</p>',0,async({page,action,axis})=>{
    await axis('Меню строки 1');
    await page.evaluate(()=>getSelection().collapse(document.querySelector('[contenteditable]>p').firstChild,0));
    await page.waitForFunction(()=>document.querySelector('.table-axis-menu').hidden);
    await page.evaluate(()=>getSelection().collapse(document.querySelector('td').firstChild,0));
    await page.waitForFunction(()=>!document.querySelector('.table-edge-layer').hidden);
    await action('delete-table');
    assert.equal(await page.locator('.table-edge-layer').evaluate(x=>x.hidden&&x.childElementCount===0),true);
  });
  await t.test('native table undo and redo write corresponding article drafts',async lab=>{
    const page=await pageFor('<style>[hidden]{display:none!important}.table-edge-layer>button{position:absolute}</style>');lab.after(()=>page.close());
    await script(page,'order-tables');await script(page,'order-articles');
    await page.evaluate(html=>{
      const f=document.createElement('textarea');f.dataset.publicRules='1';f.value='LLARTICLE1\n'+JSON.stringify({title:'Доклад',html});
      window.draft=f;LLArticles.open(f,()=>{},true,false);
      const body=document.querySelector('#order-writing-body');body.focus();getSelection().collapse(body.querySelector('td').firstChild,0);
    },plain);
    await page.waitForFunction(()=>!document.querySelector('.table-edge-layer').hidden);
    await page.locator('[data-table-action="merge-right"]').evaluate(node=>node.click());
    assert.match(await page.evaluate(()=>LLArticles.parse(draft.value).html),/colspan="2"/);
    await page.keyboard.press('Control+z');
    assert.doesNotMatch(await page.evaluate(()=>LLArticles.parse(draft.value).html),/colspan="2"/);
    await page.keyboard.press('Control+Shift+z');
    assert.match(await page.evaluate(()=>LLArticles.parse(draft.value).html),/colspan="2"/);
  });
  await t.test('ordered list numbering and semantic table headers survive sanitization and reopening',async lab=>{
    const page=await pageFor('');lab.after(()=>page.close());await script(page,'order-articles');
    const result=await page.evaluate(()=>{
      const html='<ol start="4" reversed><li value="8">Пункт</li></ol><table><thead><tr><th scope="col">Склад</th></tr></thead><tbody><tr><td>12</td></tr></tbody></table>';
      return LLArticles.parse('LLARTICLE1\n'+JSON.stringify({title:'Доклад',html})).html;
    });
    assert.match(result,/<ol start="4" reversed=""><li value="8">/);
    assert.match(result,/<thead><tr><th scope="col">Склад<\/th><\/tr><\/thead><tbody>/);
  });
  await t.test('delayed attachment leaves live typing and independent fields focused',async lab=>{
    const page=await pageFor('');lab.after(()=>page.close());await script(page,'order-articles');
    await page.evaluate(()=>{
      window.LLAuth={uploadRuleMedia:()=>new Promise(r=>window.finishUpload=r),readArticleMedia:async()=>new Blob()};
      const f=document.createElement('textarea');f.dataset.publicRules='1';f.value='LLARTICLE1\n'+JSON.stringify({title:'Доклад',html:'<p>Исходный</p>'});
      window.draft=f;LLArticles.open(f,()=>{},true,false);
      window.pasteFile=()=>{
        const body=document.getElementById('order-writing-body');body.focus();
        const p=body.querySelector('p');getSelection().collapse(p.firstChild,p.firstChild.length);
        const clip=new DataTransfer();clip.items.add(new File(['x'],'photo.png',{type:'image/png'}));
        body.dispatchEvent(new ClipboardEvent('paste',{clipboardData:clip,bubbles:true,cancelable:true}));
      };
      window.dispatchEvent(new Event('ll:auth-state'));pasteFile();
    });
    await page.keyboard.type('!!!');
    await page.evaluate(()=>finishUpload({id:'1234567890',mime:'image/png',name:'photo.png'}));
    await page.waitForFunction(()=>document.querySelectorAll('#order-writing-body img').length===1);
    await page.keyboard.type('NEXT');
    assert.equal(await page.locator('#order-writing-body').textContent(),'Исходный!!!NEXT');
    assert.match(await page.evaluate(()=>draft.value),/Исходный!!!NEXT.*photo\.png/);
    await page.evaluate(()=>{pasteFile();document.getElementById('order-writing-title').focus()});
    await page.evaluate(()=>finishUpload({id:'0987654321',mime:'image/png',name:'second.png'}));
    await page.waitForFunction(()=>document.querySelectorAll('#order-writing-body img').length===2);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'order-writing-title');
  });
  await t.test('order reference retains keyboard focus on the rebuilt category and item',async lab=>{
    const page=await pageFor('<dialog><textarea id="ref"></textarea></dialog>');lab.after(()=>page.close());
    await page.evaluate(()=>{window.D={squads:[]};window.me=()=>({n:'Тест',mem:[{n:'Лена'},{n:'Марк'}],r:{food:10}});document.querySelector('dialog').showModal()});
    await script(page,'order-reference');
    await page.evaluate(()=>LLOrderReference.install(document.querySelector('dialog'),document.querySelector('#ref')));
    await page.locator('[data-or-toggle]').click();
    await page.locator('[data-or-category=resources]').focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.orCategory),'resources');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.orCategory),'groups');
    await page.locator('[data-or-category=people]').click();
    await page.locator('[data-or-item="1"]').focus();await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.orItem),'1');
  });
});
