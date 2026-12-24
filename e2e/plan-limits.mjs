// node --test e2e/plan-limits.mjs — all accounts and provider replies are synthetic.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

const free = { name: 'free', ai_requests: 30, flight_lookups: 20, invite_emails: 10,
  active_trips: 1, activation_days: 30, collaborators_per_trip: 1, storage_mb: 100, links_per_trip: 10 };
const plus = { name: 'plus', ai_requests: 100, flight_lookups: 100, invite_emails: 50,
  active_trips: 100, activation_days: 0, collaborators_per_trip: 10, storage_mb: 2048, links_per_trip: 50 };
// `node e2e/plan-limits.mjs --preview` leaves the synthetic comparison open
// until the window closes, without touching staging or billing services.
const preview = process.argv.includes('--preview');
let browser, server;
before(async () => {
  server = await createServer({ configFile: false, envDir: false, plugins: [react(), tailwind()],
    server: { host: '127.0.0.1', port: 0 },
    define: { 'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://plans.supabase.co'),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('synthetic'),
      'import.meta.env.VITE_FLIGHT_LOOKUP': JSON.stringify('true') } });
  await server.listen();
  browser = await chromium.launch({ channel: 'chrome', headless: !preview, args: preview ? ['--start-maximized'] : [] });
});
after(async () => { await browser?.close(); await server?.close(); });

for (const lang of (preview ? ['en'] : ['en', 'he'])) test(`Free quota explains Plus, while Plus and upstream errors never upsell (${lang})`, async t => {
  const context = await browser.newContext({ reducedMotion: 'reduce', ...(preview ? { viewport: null } : {}) });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const url = server.resolvedUrls.local[0];
  const user = { id: crypto.randomUUID(), email: 'fixture@example.invalid' };
  const trip = { id: crypto.randomUUID(), title: 'Test itinerary', startDate: '2090-01-01', endDate: '2090-01-03',
    destinations: [{id:'a', name:'Rome', nights:1, transportOut:[{mode:'plane', flight:{number:'BA 117'}}]},
      {id:'b', name:'London', nights:1}] };
  let current = free, code = 'daily_limit';
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const req = route.request();
    if (req.url().startsWith(url)) return route.continue();
    const { hostname, pathname } = new URL(req.url());
    if (hostname !== 'plans.supabase.co') return route.abort();
    const reply = json => route.fulfill({ json, headers: Array.isArray(json) ? {
      'content-range': json.length ? '0-0/1' : '*/0', 'access-control-expose-headers':'content-range',
    } : {} });
    if (pathname === '/auth/v1/token') return reply({ user, access_token:'fixture', refresh_token:'fixture', expires_in:3600, token_type:'bearer' });
    if (pathname === '/auth/v1/user') return reply(user);
    if (pathname === '/rest/v1/trips') return reply([{ id:trip.id, data:trip }]);
    if (pathname.endsWith('/my_plan_comparison')) return reply({ current, plus });
    if (pathname.endsWith('/find_user_id_by_email')) return route.fulfill({body:'null',contentType:'application/json'});
    if (pathname.startsWith('/functions/v1/')) return route.fulfill({ status:429, json:{code} });
    return reply([]);
  });
  await page.addInitScript(language => {
    localStorage.setItem('project-travel:lang',language);
    localStorage.setItem('project-travel:tour-seen', JSON.stringify(['picker:1','editor:1']));
  },lang);
  await page.goto(url);
  await page.locator('input[type=email]').fill(user.email);
  await page.locator('input[type=password]').fill('fixture-only');
  await page.locator('button[type=submit]').click();
  const explore = page.getByRole('button',{name:/Explore TravelPal Plus|מידע על TravelPal Plus/});
  const compare = page.getByRole('dialog',{name:'TravelPal Plus',exact:true});
  const send = async () => {
    const field = page.locator('[data-tour=pip] input');
    await field.fill('Test trip');
    await field.press('Enter');
  };
  await send();
  await explore.click();
  await page.waitForFunction(() => {
    const dialog = document.querySelector('dialog[open]');
    return dialog && getComputedStyle(dialog).opacity === '1' && getComputedStyle(dialog).transform === 'none';
  });
  assert.match(await compare.innerText(), /100/);
  assert.equal(await compare.getByRole('rowheader').count(),8);
  assert.match(await compare.innerText(), /2 GB/);
  assert.match(await compare.innerText(), /Anytime|בכל עת/);
  if (preview) {
    await page.evaluate(() => { document.title = 'TravelPal · All Plus benefits'; });
    await page.bringToFront();
    console.log('Preview layout:', await compare.getByRole('region').evaluate(el => ({
      width: innerWidth, height: innerHeight, hiddenContentPixels: el.scrollHeight - el.clientHeight,
    })));
    await page.waitForEvent('close', { timeout: 0 });
    return;
  }
  for (const [width,height] of [[375,667],[768,820],[844,390],[1280,585],[1280,720],[1440,900]]) for (const colorScheme of ['light','dark']) {
    await page.setViewportSize({width,height});
    await page.emulateMedia({colorScheme});
    await page.evaluate(() => document.fonts.ready);
    assert.ok(await compare.evaluate(d => [...d.querySelectorAll('section,section > div,td,th')].every(el=>el.scrollWidth<=el.clientWidth+1)));
    const region = compare.getByRole('region');
    if (width >= 768 && height >= 585) {
      assert.ok(await region.evaluate(el=>el.scrollHeight<=el.clientHeight+1), `all benefits visible at ${width}x${height}`);
    }
    assert.ok(await region.evaluate(el=>{
      el.scrollTop=el.scrollHeight;
      return el.lastElementChild.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom+1;
    }), `last benefit reachable at ${width}x${height}`);
    const bounds = await compare.evaluate(el => {
      const { top, bottom } = el.getBoundingClientRect();
      return { top, bottom, viewport: innerHeight };
    });
    assert.ok(bounds.top >= -1 && bounds.bottom <= bounds.viewport + 1, `${width}x${height}: ${JSON.stringify(bounds)}`);
  }
  await compare.getByRole('button',{name:/Stay on Free|להישאר במסלול/}).click();
  await compare.waitFor({state:'detached'});
  current = plus;
  const loaded = page.waitForResponse(r=>r.url().endsWith('/my_plan_comparison'));
  await send();
  await loaded;
  await page.getByRole('alert').getByText(/UTC/).waitFor();
  assert.equal(await explore.count(),0);
  current = free;
  code = 'rate_limited';
  await send();
  await page.getByRole('alert').getByRole('button').waitFor();
  assert.equal(await explore.count(),0);
  code = 'daily_limit';
  await page.getByText(trip.title,{exact:true}).first().click();
  await page.getByRole('button',{name:/BA 117/}).click();
  await page.getByRole('button',{name:/Find flight|איתור טיסה/}).click();
  await explore.click();
  await compare.getByText(/100 times|100 פעמים/).waitFor();
  await page.keyboard.press('Escape');
  await compare.waitFor({state:'detached'});
  await page.locator('[data-tour=trip-menu] button').first().click();
  await page.getByRole('menuitem',{name:/Share trip|שיתוף הטיול/}).click();
  const sharing = page.locator('dialog').first();
  await sharing.locator('button[aria-pressed]').nth(1).click();
  await sharing.locator('input[type=email]').fill('guest@example.invalid');
  await sharing.locator('button[type=submit]').click();
  await sharing.getByRole('button',{name:/TravelPal Plus/}).click();
  await compare.getByText(/50 invitation|50 הזמנות/).waitFor();
  assert.deepEqual(errors,[]);
});
