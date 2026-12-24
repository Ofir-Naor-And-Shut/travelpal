// Run with node --test e2e/account-deletion.mjs. Browser contexts and all API responses are synthetic.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer, searchForWorkspaceRoot } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

let server, browser, cacheDir;
before(async () => {
  cacheDir = await mkdtemp(join(tmpdir(), 'travelpal-account-deletion-'));
  const dependencies = await realpath('node_modules');
  server = await createServer({ configFile: false, envDir: false, cacheDir,
    plugins: [react(), tailwind()], server: { host: '127.0.0.1', port: 0,
      fs: { allow: [searchForWorkspaceRoot(process.cwd()), dependencies] } },
    define: { 'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://account-fixture.supabase.co'),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('synthetic') } });
  await server.listen();
  browser = await chromium.launch({ channel: 'chrome' });
});
after(async () => {
  try {
    await Promise.all([browser?.close(), server?.close()]);
  } finally {
    if (cacheDir) await rm(cacheDir, { recursive: true, force: true });
  }
});

for (const lang of ['en', 'he']) test(`account deletion from the signed-in picker (${lang})`, async t => {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.setDefaultNavigationTimeout(30000);
  const url = server.resolvedUrls.local[0];
  const user = { id: crypto.randomUUID(), email: 'account@example.invalid' };
  const trip = { id: crypto.randomUUID(), title: 'Fixture itinerary', startDate: '2090-10-01', endDate: '2090-10-03' };
  let requests = 0;
  let signouts = 0;
  let committed = false;
  await page.route('**/*', async route => {
    const request = route.request();
    if (request.url().startsWith(url)) return route.continue();
    const { hostname, pathname } = new URL(request.url());
    if (hostname !== 'account-fixture.supabase.co') return route.abort();
    if (pathname === '/auth/v1/token') return route.fulfill({ json: {
      user, access_token: 'synthetic', refresh_token: 'synthetic', expires_in: 3600, token_type: 'bearer',
    } });
    if (pathname === '/auth/v1/user') return route.fulfill({ json: user });
    if (pathname === '/rest/v1/trips') return route.fulfill({
      headers: { 'access-control-expose-headers': 'content-range', 'content-range': '0-0/1' },
      json: [{ id: trip.id, owner_id: user.id, data: trip }],
    });
    if (pathname === '/rest/v1/trip_members') return route.fulfill({
      headers: { 'access-control-expose-headers': 'content-range', 'content-range': '*/0' }, json: [],
    });
    if (pathname === '/rest/v1/rpc/delete_my_account') {
      requests++;
      assert.deepEqual(request.postDataJSON(), { expected_user_id: user.id });
      assert.equal(request.headers().authorization, 'Bearer synthetic');
      if (!committed) {
        // Simulate a committed deletion whose response is lost.
        committed = true;
        return route.abort();
      }
      if (lang === 'en') await page.evaluate(() => {
        const getAllKeys = IDBObjectStore.prototype.getAllKeys;
        IDBObjectStore.prototype.getAllKeys = function () {
          IDBObjectStore.prototype.getAllKeys = getAllKeys;
          throw new DOMException('Fixture cache unavailable', 'InvalidStateError');
        };
      });
      return route.fulfill({ json: true });
    }
    if (pathname === '/auth/v1/logout') {
      signouts++;
      return route.fulfill({ status: 404, json: { code: 'user_not_found' } });
    }
    return route.fulfill({ json: [] });
  });
  await page.addInitScript(language => {
    localStorage.setItem('project-travel:lang', language);
    localStorage.setItem('project-travel:tour-seen', JSON.stringify(['picker:1', 'editor:1']));
  }, lang);
  await page.goto(url);
  const email = page.locator('input[type=email]');
  const password = page.locator('input[type=password]');
  const title = /^(Delete account|מחיקת החשבון)$/;
  assert.equal(await page.getByRole('button', { name: title }).count(), 0);
  await email.fill(user.email);
  await password.fill('fixture-only');
  await page.locator('button[type=submit]').click();

  const entry = page.getByRole('button', { name: title });
  const dialog = page.getByRole('dialog', { name: title });
  const confirm = dialog.getByRole('button', { name: title });
  await entry.waitFor();
  await page.getByText(trip.title, { exact: true }).waitFor();
  const fixtureKeys = [`offline-trip-v2:${user.id}:${trip.id}`, `attachment:${user.id}:${trip.id}:file`,
    `offline-trip-v2:other:${trip.id}`, `attachment:other:${trip.id}:file`, 'doc:local'];
  const withStore = (mode, keys = []) => page.evaluate(({ mode, keys }) => new Promise((resolve, reject) => {
    const open = indexedDB.open('keyval-store');
    open.onupgradeneeded = () => open.result.createObjectStore('keyval');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('keyval', mode);
      tx.onerror = () => { db.close(); reject(tx.error); };
      const store = tx.objectStore('keyval');
      for (const key of keys) store.put('fixture', key);
      const read = store.getAllKeys();
      tx.oncomplete = () => { db.close(); resolve(read.result); };
    };
  }), { mode, keys });
  await withStore('readwrite', fixtureKeys);

  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    for (const width of [375, 768, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await entry.click();
      await dialog.waitFor();
      assert.equal(await page.locator('html').getAttribute('dir'), lang === 'he' ? 'rtl' : 'ltr');
      assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
      assert.ok(await confirm.evaluate(el => el.offsetHeight >= 44));
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
    }
  }
  assert.equal(requests, 0);
  await entry.click();
  await context.setOffline(true);
  await dialog.getByText(/Connect to the internet|יש להתחבר לאינטרנט/).waitFor();
  assert.equal(await confirm.isDisabled(), true);
  await context.setOffline(false);
  // Reconnection re-verifies trip access and remounts the picker.
  await dialog.waitFor({ state: 'detached' });
  await entry.click();
  await confirm.click();
  await dialog.getByRole('alert').waitFor();
  assert.equal(signouts, 0);
  assert.deepEqual(await withStore('readonly'), fixtureKeys.toSorted());
  await confirm.click();
  if (lang === 'en') {
    await dialog.getByText('Your account was deleted, but', { exact: false }).waitFor();
    assert.equal(signouts, 0);
    await dialog.getByRole('button', { name: 'Retry browser cleanup' }).click();
  }
  await email.waitFor();
  assert.equal(requests, 2);
  assert.equal(signouts, 1);
  assert.deepEqual(await withStore('readonly'), fixtureKeys.slice(2).toSorted());
});
