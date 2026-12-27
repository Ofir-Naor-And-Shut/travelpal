// node --test e2e/editor-readonly.mjs — simulated planning state, local trips only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

const fixture = {
  name: 'editor-readonly-fixture', enforce: 'pre',
  transform(code, id) {
    if (id.endsWith('/src/App.jsx')) return code.replace(
      'const cloudMode = useCloudMode();',
      'const cloudMode = window.testPlan?.plan !== "guest" || useCloudMode();');
  },
  resolveId(id, importer) {
    if (/\/(App|PlusOffer)\.jsx$/.test(importer) && /(^|\/)lib\/planning\.js$/.test(id)) return '\0planning';
    if (/\/App\.jsx$/.test(importer) && /(^|\/)components\/PlusOffer\.jsx$/.test(id)) return '\0plus-offer';
  },
  load(id) {
    if (id === '\0planning') return `
      export function usePlanning() { return window.testPlan; }
      export const refreshPlanning = async () => {};
      export const activatePlanningTrip = async () => ({ result: 'active' });
      export const undoPlanningTrip = async () => ({ result: 'undone' });
      export const createPlanningTrip = async () => ({ result: 'active' });`;
    if (id === '\0plus-offer') return `export default ({feature}) => 'offer:' + feature;`;
  },
};
const id = '46501317-90be-4715-9c25-031ec7b8664f';
const other = '46501317-90be-4715-9c25-031ec7b8664a';
const trip = {id,title:'Road trip',startDate:'2027-03-01',endDate:'2027-03-03',
  destinations:[{id:'a',name:'Oxford',nights:1,notes:'Old notes',sleeping:{name:'Hotel'},transportOut:[{mode:'plane',flight:{number:'BA 117',departureTime:'08:20'}}]},{id:'b',name:'London',nights:1}],
  days:{'a:0':{attractions:[{name:'Museum',time:'10:00'}],reservations:[{name:'Dinner',time:'20:00'}]}}};
let server, browser;
before(async () => {
  server = await createServer({ configFile:false, envDir:false, plugins:[fixture, react(), tailwind()],
    server:{host:'127.0.0.1',port:0} });
  await server.listen();
  browser = await chromium.launch({channel:'chrome'});
});
after(async () => { await browser?.close(); await server?.close(); });

for(const [plan,lang,active,reason] of [['guest','en',false],['guest','he',false],['guest','en',true],['legacy','en',true],['free','en',false],['plus','he',false],['plus','en',true],['free','en',true,'error'],['free','en',true,'loading'],['free','en',true,'offline']]) {
  test(`editor is ${active && !reason ? 'editable' : 'read-only'}: ${plan}/${lang}${reason ? '/' + reason : ''}`, async t => {
    const context = await browser.newContext({ reducedMotion:'reduce' });
    t.after(() => context.close());
    const page = await context.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(8000);
    const url=server.resolvedUrls.local[0];
    await page.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());
    await page.addInitScript(({trip,other,lang,plan,active,reason})=>{
      if(reason==='offline') Object.defineProperty(navigator,'onLine',{value:false});
      window.testPlan={plan,active_ids:active?[trip.id]:[other],loading:reason==='loading',error:reason==='error'};
      const put=(k,v)=>localStorage.setItem('project-travel:'+k,typeof v==='string'?v:JSON.stringify(v));
      put('lang',lang);put('local-only','1');put('tour-seen',['picker:1','editor:1']);
      put('index',{activeId:trip.id,ids:active?[trip.id,other]:[other,trip.id]});put('trip:'+trip.id,trip);put('trip:'+other,{...trip,id:other,title:'Other'});
    },{trip,other,lang,plan,active,reason});
    await page.goto(url+'#/trip/'+id);
    const pass=page.getByRole('button',{name:/BA 117/});
    await pass.waitFor();
    const locked=!active||!!reason;
    const check=async()=>assert.deepEqual(await page.locator('main input:enabled:not([readonly]):not([type=file]), main textarea:enabled:not([readonly]), main select:enabled, main [draggable=true]').evaluateAll(es=>es.map(e=>e.outerHTML.slice(0,100))),[]);
    assert.equal(await page.locator('div.flex > p[role=status]').count(),Number(locked));
    if(locked){
      if(reason)assert.match(await page.locator('p[role=status]').first().innerText(),reason==='error'?/couldn’t|לא הצלחנו/:reason==='offline'?/offline|לא מקוון|אין חיבור/:/while|בזמן/);
      for(const colorScheme of ['light','dark'])for(const width of [375,768,1440,1280]){
        await page.emulateMedia({colorScheme});await page.setViewportSize({width,height:850});
        if(width===1280)for(let i=0;i<6;i++)await page.getByRole('separator').first().press(lang==='he'?'Shift+ArrowRight':'Shift+ArrowLeft');
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }
      await pass.click();await check();
      await page.locator('[data-tour=tab-details]').click();await page.locator('textarea').waitFor();await check();
      assert.equal(await page.locator('textarea').inputValue(),'Old notes');
      await page.locator('[data-tour=tab-view]').click();
      const day=page.locator('main button[aria-expanded]').filter({hasNot:page.locator('svg.lucide-menu')});
      if(!await page.locator('input[value=Museum]').count())await day.last().evaluate(el=>el.closest('main').querySelector('div.overflow-y-auto button[aria-expanded]').click());
      await page.locator('input[value=Museum]').waitFor();await check();
      await page.locator('input[value="10:00"]').press('ArrowUp');assert.equal(await page.locator('input[value="10:00"]').inputValue(),'10:00');
      await page.locator('[data-tour=tab-budget]').click();await check();
      await page.locator('[data-tour=trip-menu] button').first().click();await page.getByRole('menuitem',{name:/PDF/}).click();await page.locator('dialog[open]').first().waitFor();
      await page.keyboard.press('Escape');
      if(!reason){await page.locator('div:has(> p[role=status]) > button').first().click();await page.locator('main [data-tour=trip-menu]').waitFor({state:'detached'});}
    }else assert.ok(await page.locator('input:not([readonly])').count());
    assert.deepEqual(errors,[]);
  });
}
