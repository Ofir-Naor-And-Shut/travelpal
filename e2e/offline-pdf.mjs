// npm run test:offline uses a local Chrome installation and a fresh guest profile.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

let server, browser;
before(async () => {
  server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } });
  browser = await chromium.launch({ channel: 'chrome' });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const trip = {
  id: 'fe7345b9-3844-4091-aecd-167128c50dd7', title: 'Offline trip',
  startDate: '2026-12-21', endDate: '2026-12-22',
  destinations: [{ id: 'stop', name: 'London', nights: 1 }],
};

for (const entry of ['picker', 'direct editor', 'picker after reconnect']) {
  test(`first offline PDF download: ${entry}`, async t => {
    const context = await browser.newContext({ locale: 'en-US' });
    t.after(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    await page.addInitScript(trip => {
      localStorage.setItem('project-travel:local-only', '1');
      localStorage.setItem('project-travel:tour-seen', JSON.stringify(['picker:1', 'editor:1']));
      localStorage.setItem('project-travel:index', JSON.stringify({ activeId: trip.id, ids: [trip.id] }));
      localStorage.setItem(`project-travel:trip:${trip.id}`, JSON.stringify(trip));
    }, trip);

    const url = server.resolvedUrls.local[0];
    const direct = entry === 'direct editor';
    const exporter = /\/exportPdf-.*\.js$/;
    if (entry === 'picker after reconnect') {
      // Interrupt the initial preload. Reconnect without leaving the picker.
      await page.route(exporter, route => route.abort('internetdisconnected'), { times: 1 });
      await Promise.all([page.waitForEvent('requestfailed', r => exporter.test(r.url())), page.goto(url)]);
      await context.setOffline(true);
      await page.waitForFunction(() => !navigator.onLine);
    }
    const [chunk] = await Promise.all([
      page.waitForResponse(exporter),
      entry === 'picker after reconnect' ? context.setOffline(false) :
        page.goto(direct ? `${url}#/trip/${trip.id}` : url),
    ]);
    assert.ok(chunk.ok());
    await chunk.finished();
    const card = page.getByText(trip.title, { exact: true }).first();
    const menu = page.getByRole('button', { name: 'Menu', exact: true }).first();
    await (direct ? menu : card).waitFor();
    await context.setOffline(true);
    if (!direct) await card.click();
    await menu.click();
    await page.getByText('Export PDF', { exact: true }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByText('Download PDF', { exact: true }).click(),
    ]);
    const pdf = await readFile(await download.path());
    assert.equal(pdf.toString('ascii', 0, 5), '%PDF-');
  });
}
