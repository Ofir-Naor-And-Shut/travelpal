// node --test e2e/picker-planning.mjs — isolate picker decisions from the account service.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

const fixture = {
  name: 'picker-fixture', enforce: 'pre',
  transform(_, id) {
    if (id.endsWith('/src/main.jsx')) return `
      import { createRoot } from 'react-dom/client';
      import './index.css';
      import Picker from './components/TripPicker.jsx';
      import { createTrip } from './lib/store.js';
      window.rome = createTrip({title:'Rome', startDate:'2090-01-01'});
      window.lima = createTrip({title:'Lima', startDate:'2090-02-01'});
      const root = createRoot(document.querySelector('#root'));
      window.calls = [];
      window.show = plan => {
        window.plan = plan;
        root.render(<Picker key={Math.random()} onSelect={id => window.calls.push(['open', id])} />);
      };
      window.show({plan:'legacy'});`;
  },
  resolveId(id, importer) {
    if (/\/(TripPicker|PickerPlanning)\.jsx$/.test(importer) && /\/(planning.js|PlusOffer.jsx|AgentChat.jsx)$/.test(id)) return '\0' + id;
  },
  load(id) {
    if (id === '\0../lib/planning.js') return `
      export const usePlanning = () => window.plan;
      const call = name => async (...args) => {
        window.calls.push([name,...args]);
        return {result:name === 'undo' ? 'undone' : 'active',id:name === 'create' ? 'new' : args[0]};
      };
      export const activatePlanningTrip = call('activate'), undoPlanningTrip = call('undo'), createPlanningTrip = call('create');`;
    if (id === '\0./PlusOffer.jsx') return `export default ({feature}) => 'offer:' + feature;`;
    if (id === '\0./AgentChat.jsx') return `import {createElement} from 'react';
      export default ({onCreateDraft}) => createElement('button',{onClick:()=>onCreateDraft({title:'Draft',destinations:[]},'EUR')},'Draft');`;
  },
};

let browser, server;
before(async () => {
  server = await createServer({ configFile:false, envDir:false, plugins:[fixture, react(), tailwind()],
    server:{host:'127.0.0.1', port:0}, define:{
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://picker.supabase.co'),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('synthetic'),
    } });
  await server.listen();
  browser = await chromium.launch({channel:'chrome'});
});
after(async () => { await browser?.close(); await server?.close(); });

for (const lang of ['en','he']) test(`Picker requires explicit slot changes (${lang})`, async t => {
  const page = await browser.newPage({reducedMotion:'reduce'});
  t.after(() => page.close());
  page.setDefaultTimeout(15000);
  const url = server.resolvedUrls.local[0];
  await page.route('**/*', route => route.request().url().startsWith(url) ? route.continue() : route.abort());
  await page.addInitScript(lang => {
    localStorage.setItem('project-travel:lang',lang);
    localStorage.setItem('project-travel:tour-seen','["picker:1"]');
  },lang);
  await page.goto(url, { timeout:60000, waitUntil:'domcontentloaded' });
  const add = page.locator('[data-tour=new-trip]');
  await add.waitFor();
  const [rome,lima] = await page.evaluate(() => [window.rome,window.lima]);
  const show = async plan => {
    const old = await add.elementHandle();
    await page.evaluate(plan => window.show(plan),plan);
    await old.waitForElementState('hidden');
  };
  const calls = () => page.evaluate(() => window.calls.splice(0));
  const dialog = page.locator('dialog[open]').last();
  const confirm = async () => {
    await dialog.locator('.btn-primary').click();
    await dialog.waitFor({state:'hidden'});
  };
  const choose = page.locator('li').filter({hasText:'Lima'}).locator('.btn-soft');
  const free = {plan:'free',capacity:1,active_ids:[rome],replace_id:rome};
  await show({...free,switch_at:Date.now()+86400000,undo_until:Date.now()+899000});
  const timer = page.getByText(/^14:\d\d$/);
  await timer.waitFor();
  await page.locator('li .photo-panel').filter({hasText:'Lima'}).click();
  assert.deepEqual(await calls(),[['open',lima]]);
  await choose.click();
  await dialog.getByText(/offer:switch/).waitFor();
  assert.equal(await dialog.locator('.btn-primary').count(),0);
  for (const width of [375,768,1280]) for (const theme of ['light','dark']) {
    await page.setViewportSize({width,height:640});
    await page.evaluate(theme => document.documentElement.dataset.theme = theme,theme);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('dialog[open],dialog[open] .overflow-auto')].every(el => el.scrollWidth <= el.clientWidth)),true);
  }
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await timer.click();
  assert.deepEqual(await calls(),[]);
  await confirm();
  assert.deepEqual(await calls(),[['undo',rome]]);
  await show(free);
  await choose.click();
  await dialog.getByText(/Rome/).waitFor();
  await confirm();
  assert.deepEqual(await calls(),[['activate',lima,rome],['open',lima]]);
  await show({...free,needs_selection:true,active_ids:[],replace_id:null});
  await choose.click();
  await confirm();
  assert.deepEqual(await calls(),[['activate',lima,null],['open',lima]]);
  await show({plan:'plus',capacity:1,active_ids:[rome]});
  await page.getByText('Draft',{exact:true}).click();
  assert.ok(await dialog.locator('.btn-primary').isDisabled());
  await dialog.locator('select').selectOption(rome);
  await confirm();
  assert.deepEqual(await calls(),[['create',{title:'Draft',currency:'EUR',destinations:[]},rome],['open','new']]);
  await show({plan:'plus',capacity:100,active_ids:[rome]});
  await add.click();
  await page.getByText(/of 100|מתוך 100/).waitFor();
  const created = await calls();
  assert.equal(created[0][0], 'create');
  assert.equal(created[0][2], null);
  assert.deepEqual(created[1], ['open','new']);
  assert.equal(await dialog.count(), 0);
  await show({plan:'plus',capacity:100,active_ids:[rome],replace_id:'lost'});
  await page.locator('li .photo-panel').filter({hasText:'Lima'}).click();
  assert.deepEqual(await calls(),[['activate',lima,'lost'],['open',lima]]);
  await show({plan:'guest',guestCanCreate:true});
  await add.click();
  await confirm();
  assert.deepEqual((await calls()).map(([action,,replace]) => [action,replace]),[['create',null],['open',undefined]]);
  await show({plan:'guest',active_ids:[rome]});
  await add.click();
  await dialog.getByText(/Create an account|הרשמה/).waitFor();
  assert.doesNotMatch(await page.locator('body').innerText(),/offer:/);
  assert.deepEqual(await calls(),[]);
});
