// Run with node --test e2e/attachments.mjs. No project credentials or network services.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer, searchForWorkspaceRoot } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const capacityPlanning = {
  name: 'capacity-fixture-planning', enforce: 'pre',
  resolveId(id, importer) {
    if (id.endsWith('/lib/planning.js') && /(capacityFixture|ShareModal|PlusOffer)\.jsx$/.test(importer)) return '\0capacity-planning';
  },
  load(id) {
    if (id === '\0capacity-planning') return `
      const plan = {name:'free', ai_requests:30, flight_lookups:20, invite_emails:10, active_trips:1,
        activation_days:30, collaborators_per_trip:1, storage_mb:100, links_per_trip:10};
      const plus = {name:'plus', ai_requests:100, flight_lookups:100, invite_emails:50, active_trips:100,
        activation_days:0, collaborators_per_trip:10, storage_mb:2048, links_per_trip:50};
      export function usePlanning() { return { plan:'free', active_ids:[], loading:false, error:false,
        usage:{storage_mb:100, links_per_trip:10, collaborators_per_trip:1}, comparison:{current:plan, plus} }; }
      export const refreshPlanning = async () => {};`;
  },
};
let server, browser, cacheDir;
before(async () => {
  cacheDir = await mkdtemp(join(tmpdir(), 'travelpal-attachments-'));
  const dependencies = await realpath('node_modules');
  server = await createServer({ configFile: false, envDir: false,
    cacheDir, plugins: [capacityPlanning, react(), tailwind()], server: { host: '127.0.0.1', port: 0, fs:{allow:[searchForWorkspaceRoot(process.cwd()), dependencies]} },
    define: { 'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://fixture.supabase.co'),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('synthetic') } });
  await server.listen();
  browser = await chromium.launch({ channel: 'chrome' });
});
after(async () => {
  try { await Promise.all([browser?.close(), server?.close()]); }
  finally { if (cacheDir) await rm(cacheDir, { recursive: true, force: true }); }
});

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');

test('sharing capacity',async t=>{
  const page=await browser.newPage({reducedMotion:'reduce'});
  t.after(()=>page.close());
  const url=server.resolvedUrls.local[0];
  await page.route('**/*',r=>{
    if(r.request().url().startsWith(url))return r.continue();
    const path=new URL(r.request().url()).pathname;
    if(path.endsWith('trip_share_links'))return r.fulfill({json:Array.from({length:10},(_,i)=>({token:String(i)}))});
    if(path.endsWith('pending_trip_invites'))return r.fulfill({json:[{id:'a',email:'a@example.org'}]});
    if(path.endsWith('list_trip_collaborators'))return r.fulfill({json:[]});
    return r.abort();
  });
  await page.goto(url);
  await page.evaluate(()=>import('/src/capacityFixture.jsx'));
  await page.getByRole('button',{name:/Explore TravelPal Plus|מידע על TravelPal Plus/}).waitFor({timeout:5000});
  for(const lang of ['en','he']) for(const theme of ['dark','light']) for(const width of [375,768,1280,420]){
    await page.setViewportSize({width,height:740});
    await page.evaluate(async([lang,theme])=>{(await import('/src/lib/i18n.js')).setLanguage(lang);document.documentElement.dataset.theme=theme},[lang,theme]);
    for(const idx of [0,1]){
      await page.locator('dialog button[aria-pressed]').nth(idx).click();
      assert.ok(await page.locator(idx?'dialog form button':'dialog footer .btn-primary').isDisabled());
      assert.equal(await page.locator('dialog section').first().evaluate(el=>el.scrollWidth-el.clientWidth),0);
    }
  }
});
const trip = { id: '46501317-90be-4715-9c25-031ec7b8664f', title: 'Test itinerary',
  startDate: '2027-02-01', endDate: '2027-02-03', destinations: [{ id: 'a', name: 'Rome', nights: 2 }] };

const replyWithCount = (route, json) => route.fulfill({ json, headers: Array.isArray(json) ? {
  'content-range': json.length ? `0-${json.length - 1}/${json.length}` : '*/0',
  'access-control-expose-headers': 'content-range',
} : {} });

for (const lang of ['en', 'he']) test(`private file lifecycle (${lang})`, async t => {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  t.after(() => context.close());
  const page = await context.newPage();
  const url = server.resolvedUrls.local[0];
  const errors = [], tripWrites = [];
  const user = { id: 'fixture', email: 'fixture@example.invalid' };
  let row, uploaded = false, failUpload = true;
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(45000);
  let quota = true;
  await page.route('**/*', async route => {
    const req = route.request();
    if (req.url().startsWith(url)) return route.continue();
    const { hostname, pathname } = new URL(req.url());
    if (hostname !== 'fixture.supabase.co') return route.abort();
    const method = req.method();
    const reply = json => replyWithCount(route, json);
    if (pathname === '/auth/v1/token') return reply({ user, access_token:'synthetic', refresh_token:'synthetic', expires_in:3600, token_type:'bearer' });
    if (pathname === '/auth/v1/user') return reply(user);
    if (pathname === '/rest/v1/trips') {
      if (method !== 'GET') tripWrites.push(req.postData());
      return reply([{ id:trip.id, data:trip }]);
    }
    if (pathname === '/rest/v1/trip_members') return reply([]);
    if (pathname === '/rest/v1/rpc/begin_attachment_upload') {
      if (quota) return route.fulfill({status:400,json:{message:'capacity.storage'}});
      const { trip: tripId, ...metadata } = req.postDataJSON();
      row = { ...metadata, trip_id: tripId, id: 'file', uploader_id: user.id, shared: false, upload_pending: true };
      return reply(row.id);
    }
    if (pathname === '/rest/v1/rpc/finish_attachment_upload') {
      if (!uploaded) return route.fulfill({ status: 406, json: { code: 'PGRST116' } });
      row.upload_pending = false;
      return reply(row);
    }
    if (pathname === '/rest/v1/trip_attachments') {
      if (method === 'GET') return reply(row && !row.upload_pending ? [row] : []);
      if (method === 'PATCH') Object.assign(row, req.postDataJSON());
      if (method === 'DELETE') { row = null; return reply({ id:'file' }); }
      return reply(row);
    }
    if (pathname.startsWith('/storage/v1/object/')) {
      if (method === 'GET') return route.fulfill({ body:png, contentType:'image/png' });
      if (method === 'POST' && failUpload) {
        failUpload = false;
        return route.fulfill({ status: 400, json: { message: 'Failed upload' } });
      }
      uploaded = method === 'POST';
      return reply(uploaded ? {Key:'trip-attachments/file'} : [{name:'file'}]);
    }
    return route.abort();
  });
  await page.addInitScript(language => {
    localStorage.setItem('project-travel:lang',language);
    localStorage.setItem('project-travel:tour-seen', JSON.stringify(['picker:1','editor:1']));
  },lang);
  await page.goto(url);
  await page.locator('input[type=email]').fill(user.email);
  await page.locator('input[type=password]').fill('fixture-only');
  await page.locator('button[type=submit]').click();
  await page.getByText(trip.title, { exact:true }).first().click();
  await page.locator('[data-tour=tab-details]').click();
  await page.getByRole('button',{name:/Other travel documents|מסמכי נסיעה נוספים/}).click();
  const modal = page.locator('dialog').first();
  const input = modal.locator('input[type=file]');
  await modal.getByText(/Only you can|קבצים חדשים פרטיים/).waitFor();
  const file = {name:'private-test.png',mimeType:'image/png',buffer:png};
  await input.setInputFiles({...file,buffer:Buffer.from('invalid')});
  await modal.getByRole('alert').waitFor();
  assert.equal(row,undefined);
  await input.setInputFiles(file);
  await modal.getByText(/Not enough space|אין מספיק מקום/).waitFor();
  assert.equal(row,undefined);
  quota = false;
  await input.setInputFiles(file);
  await modal.getByText(/Couldn’t upload|לא ניתן להעלות/).waitFor();
  assert.equal(row.upload_pending,true,'failed upload must stay unpublished until recovery');
  assert.equal(await modal.getByText(file.name,{exact:true}).count(),0);
  await input.setInputFiles(file);
  const share = modal.getByRole('button',{name:/Share with owner|שיתוף עם בעלי/});
  await share.waitFor();
  assert.equal(row.shared,false);
  assert.equal(row.slot,'travelDocs:a');
  assert.ok(uploaded);
  for (const colorScheme of ['light','dark']) {
    await page.emulateMedia({colorScheme});
    for (const width of [375,768,1440,1280]) {
      await page.setViewportSize({width,height:860});
      assert.ok(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth));
      assert.ok(await share.evaluate(el=>el.offsetHeight>=44));
    }
  }
  await share.click();
  assert.equal(row.shared,false);
  await page.locator('dialog').last().getByRole('button',{name:/Share with owner|שיתוף עם בעלי/}).click();
  await modal.getByRole('button',{name:/Make private|הפיכה לפרטי/}).click();
  await share.waitFor();
  assert.equal(row.shared,false);
  await modal.getByRole('button',{name:/Preview |תצוגה מקדימה/}).click();
  await page.locator('dialog img[src^="blob:"]').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('dialog img').waitFor({state:'detached'});
  await page.keyboard.press('Escape');
  await modal.waitFor({state:'detached'});
  await page.getByText(file.name,{exact:true}).waitFor();
  const cached = () => page.evaluate(async () => {
    const db = await new Promise(resolve => {
      const request = indexedDB.open('keyval-store');
      request.onsuccess = () => resolve(request.result);
    });
    const request = db.transaction('keyval').objectStore('keyval').getAllKeys();
    db.close();
    return new Promise(resolve => { request.onsuccess = () => resolve(request.result); });
  });
  assert.ok((await cached()).includes(`attachment:fixture:${trip.id}:file`));
  await page.locator('[data-tour=trip-menu] button').first().click();
  await page.getByRole('menuitem',{name:/Clear account downloads|ניקוי הורדות החשבון/}).click();
  await page.locator('dialog').getByRole('button',{name:/Clear account downloads|ניקוי הורדות החשבון/}).click();
  await page.getByText(/Account downloads cleared|הורדות החשבון הוסרו/).waitFor();
  assert.deepEqual(await cached(),[]);
  await page.keyboard.press('Escape');
  const saved = page.waitForResponse(r=>r.request().method()==='PATCH' && r.url().includes('/rest/v1/trips'));
  await page.locator('textarea').first().fill('Travel notes');
  assert.equal((await saved).request().postDataJSON().data.destinations[0].notes,'Travel notes');
  assert.ok(tripWrites.every(body=>!body.includes(file.name)));
  assert.ok(tripWrites.length>0);
  await page.getByRole('button',{name:/Delete private-test|מחיקת private-test/}).click();
  await page.locator('dialog').getByRole('button',{name:/Delete file|מחיקת קובץ/}).click();
  await page.getByText(file.name,{exact:true}).waitFor({state:'detached'});
  assert.equal(row,null);
  assert.equal(uploaded,false);
  // A collaborator's shared file has no delete/share controls and must not
  // populate the uploader-only cache, even in a narrow split-screen panel.
  row = { id:'other', trip_id:trip.id, uploader_id:'someone-else', slot:'sleepingDocs:a',
    filename:'shared-booking.png', size_bytes:png.length, mime_type:'image/png', shared:true };
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByText(row.filename).waitFor();
  await page.locator('[data-tour=tab-plan]').click();
  await page.getByRole('button',{name:/Add accommodation|הוספת לינה/}).click();
  const divider = page.getByRole('separator').first();
  for (let i=0;i<6;i++) await divider.press(lang==='en'?'Shift+ArrowLeft':'Shift+ArrowRight');
  const shared = page.locator('li').filter({hasText:row.filename}).last();
  await shared.waitFor();
  assert.equal(await shared.getByRole('button').count(),2);
  assert.ok(await shared.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await shared.getByRole('button',{name:/Preview |תצוגה מקדימה/}).click();
  await page.locator('dialog img[src^="blob:"]').waitFor();
  assert.deepEqual(await cached(),[]);
  assert.deepEqual(errors,[]);
});

test('reconnecting after a collaborator is removed closes the open trip and clears its snapshot', async t => {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  t.after(() => context.close());
  const page = await context.newPage();
  const url = server.resolvedUrls.local[0];
  const user = { id: 'editor', email: 'editor@example.invalid' };
  const owned = { ...trip, id: 'bfdc23a4-5576-4f70-a821-fb2ea29428be', title: 'My own trip' };
  const shared = { ...trip, title: 'Collaborative trip' };
  const file = { id: 'revoked-file', trip_id: shared.id, uploader_id: user.id, slot: 'travelDocs:a',
    filename: 'revoked-private.png', mime_type: 'image/png', size_bytes: png.length, shared: false };
  let member = true;
  page.setDefaultTimeout(10000);
  await page.route('**/*', route => {
    const requestUrl = route.request().url();
    if (requestUrl.startsWith(url)) return route.continue();
    const endpoint = new URL(requestUrl);
    if (endpoint.hostname !== 'fixture.supabase.co') return route.abort();
    const reply = json => replyWithCount(route, json);
    switch (endpoint.pathname) {
      case '/auth/v1/token': return reply({ user, access_token: 'synthetic', refresh_token: 'synthetic', expires_in: 3600, token_type: 'bearer' });
      case '/auth/v1/user': return reply(user);
      case '/rest/v1/trip_members': return reply(member ? [{ trip_id: shared.id, status: 'accepted' }] : []);
      case '/rest/v1/trips': {
        const rows = endpoint.searchParams.has('owner_id') ? [owned] : member ? [shared] : [];
        return reply(rows.map(data => ({ id: data.id, data })));
      }
      case '/rest/v1/trip_attachments': return reply(member && endpoint.searchParams.get('trip_id') === `eq.${shared.id}` ? [file] : []);
      case '/storage/v1/object/trip-attachments/revoked-file':
        return route.fulfill({ contentType: 'image/png', body: png });
      default: return route.abort();
    }
  });
  await page.addInitScript(() => {
    localStorage.setItem('project-travel:lang', 'en');
    localStorage.setItem('project-travel:tour-seen', JSON.stringify(['picker:1', 'editor:1']));
  });
  await page.goto(url);
  await page.locator('input[type=email]').fill(user.email);
  await page.locator('input[type=password]').fill('fixture-only');
  await page.locator('button[type=submit]').click();
  await page.getByText(shared.title, { exact: true }).click();
  await page.locator('[data-tour=trip-menu] button').first().click();
  await page.getByRole('menuitem', { name: 'Download for offline' }).click();
  await page.getByRole('menuitem', { name: 'Available offline' }).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('[data-tour=tab-details]').click();
  await page.getByRole('button', { name: `Preview ${file.filename}` }).click();
  await page.locator('dialog img[src^="blob:"]').waitFor();
  const cacheKeys = () => page.evaluate(() => new Promise(resolve => {
    const open = indexedDB.open('keyval-store');
    open.onsuccess = () => {
      const request = open.result.transaction('keyval').objectStore('keyval').getAllKeys();
      open.result.close();
      request.onsuccess = () => resolve(request.result);
    };
  }));
  const snapshot = `offline-trip-v2:${user.id}:${shared.id}`;
  const preview = `attachment:${user.id}:${shared.id}:${file.id}`;
  assert.ok((await cacheKeys()).includes(snapshot));
  assert.ok((await cacheKeys()).includes(preview));
  await context.setOffline(true);
  await page.waitForFunction(() => !navigator.onLine);
  member = false;
  await context.setOffline(false);
  await page.getByText(owned.title, { exact: true }).waitFor();
  assert.equal(await page.getByText(shared.title, { exact: true }).count(), 0);
  assert.equal(await page.getByText(file.filename).count(), 0);
  const keys = await cacheKeys();
  assert.ok(!keys.includes(snapshot));
  assert.ok(!keys.includes(preview));
});
