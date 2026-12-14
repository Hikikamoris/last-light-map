'use strict';
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {test}=require('node:test');
const chromiumPath=process.env.LL_CHROMIUM_PATH;
const playwrightPath=process.env.LL_PLAYWRIGHT_PATH;

test('a blank rules draft restores blank after reloading the same tab',
  {skip:!chromiumPath||!playwrightPath,timeout:15000},async t=>{
  const {chromium}=require(playwrightPath);
  const browser=await chromium.launch({executablePath:chromiumPath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:360,height:800}});
  const content='<main id="adm"><button type="button" data-act="rsave">Редактировать</button></main>';
  await page.route('https://lastlight-fixture.test/',route=>route.fulfill({contentType:'text/html;charset=utf-8',body:content}));
  await page.goto('https://lastlight-fixture.test/');
  async function mount(){
    await page.addScriptTag({content:`
      var RS=[['Экономика','Старые правила']], D={rules:RS}, at='Правила', ar=0, rs=0;
      function isMaster(){return true}
      function projectName(text){return text}
      function save(){}
      function rAdm(){}
      function rRules(){}
      function esc(text){return String(text??'')}
      var LLAuthState={configured:true,user:{uid:'master-fixture'}};
      var LLAuth={watchRules(receive){receive([{title:'Экономика',text:'Старые правила'}])}};
    `});
    for(const name of ['order-articles.js','rules-editor.js'])await page.addScriptTag({path:join(__dirname,'..',name)});
    await page.getByRole('button',{name:'Редактировать',exact:true}).click();
  }
  await mount();
  assert.equal(await page.locator('#order-writing-title').inputValue(),'Экономика');
  await page.locator('#order-writing-title').fill('');
  await page.locator('#order-writing-body').fill('');
  assert.match(await page.locator('#order-writing-note').textContent(),/Черновик сохранён/);
  await page.reload();
  await mount();
  assert.equal(await page.locator('#order-writing-title').inputValue(),'');
  assert.equal(await page.locator('#order-writing-body').textContent(),'');
  assert.deepEqual(await page.evaluate(()=>RS),[['Экономика','Старые правила']]);
});
