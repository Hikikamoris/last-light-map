const assert = require('node:assert/strict');
const { test } = require('node:test');
const { join } = require('node:path');
const executablePath = process.env.LL_CHROMIUM_PATH;
const playwright = process.env.LL_PLAYWRIGHT_PATH;

test('a failed legacy settlement save can be retried from the mobile editor without orphaning records', {
  skip: !executablePath || !playwright, timeout: 30000
}, async t => {
  const { chromium } = require(playwright);
  const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  await page.setContent('<main id="state"></main>');
  await page.addScriptTag({ content: `
    var oldId = 'legacy:Старый форт', writes = 0;
    var D = {squads:[{id:'one',dossier:{
      buildings:[{name:'Мастерская',location:'Старый форт'}],
      combatGroups:[{name:'Дозор',settlementId:oldId}],
      resources:[{name:'Запчасти',settlementId:oldId,stock:14}]
    }}]};
    var BLD = {}, worldSyncReady = true, worldCloudExists = true;
    function esc(value) { const div=document.createElement('div'); div.textContent=String(value); return div.innerHTML.replace(/"/g,'&quot;'); }
    function isMaster(){return true}
    function toast(){} function save(){}
    function rState(){document.getElementById('state').innerHTML=LLDevelopment.render(D.squads[0],'Поселения')}
    var LLSquadDossier = {squad:()=>D.squads[0]};
    var LLAuth = {async updateSquadDossier(id, patch) {
      if (++writes===1) throw Error('Связь прервалась');
      return {...D.squads[0], ...patch, statsRevision: 1};
    }};
  ` });
  await page.addScriptTag({ path: process.env.LL_SETTLEMENT_TEST_SOURCE || join(__dirname, '..', 'squad-development.js') });
  await page.evaluate(() => rState());
  await page.getByRole('button', { name: 'Настроить поселение' }).click();
  const dialog = page.locator('dialog[open]');
  await dialog.getByLabel('Название поселения').fill('Новый форт');
  const save = dialog.getByRole('button', { name: 'Сохранить' });
  await save.click();
  await dialog.getByText('Связь прервалась').waitFor();
  assert.equal(await dialog.getByLabel('Название поселения').inputValue(), 'Новый форт');
  await save.click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByRole('heading', { name: 'Новый форт' }).waitFor();
  const dossier = await page.evaluate(() => D.squads[0].dossier);
  const id = dossier.settlements[0].id;
  assert.ok(id && !id.startsWith('legacy:'));
  assert.equal(dossier.buildings[0].settlementId, id);
  assert.equal(dossier.combatGroups[0].settlementId, id);
  assert.equal(dossier.resources[0].settlementId, id);
  assert.equal(dossier.resources[0].stock, 14);
});
