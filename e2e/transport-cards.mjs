// Run against the production bundle with npm run test:transport.
import assert from 'node:assert/strict';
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
  id: '46501317-90be-4715-9c25-031ec7b8664f', title: 'Guest itinerary',
  startDate: '2027-03-01', endDate: '2027-03-04',
  destinations: [
    { id: 'a', name: 'Oxford', names: { en: 'Oxford', he: 'אוקספורד' }, nights: 1,
      transportOut: [{ mode: 'train', distanceKm: 93, documents: null }] },
    { id: 'b', name: 'London', names: { en: 'London', he: 'לונדון' }, nights: 1, transportOut: [{
      mode: 'plane', origin: { name: 'LHR' }, destination: { name: 'JFK' },
      flight: { number: 'BA 117', departureTime: '08:20', arrivalTime: '11:20',
        arrivalDate: '2027-03-02', terminal: '5', arrivalTerminal: '8', boarding: '07:40', gate: 'C42', seat: '14A' },
    }] },
    { id: 'c', name: 'New York', names: { en: 'New York', he: 'ניו יורק' }, nights: 1 },
  ],
};

for (const lang of ['en', 'he']) {
  test(`guest sees a single-leg route and compact boarding pass (${lang})`, async t => {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    t.after(() => context.close());
    const page = await context.newPage();
    const url = server.resolvedUrls.local[0];
    await page.route('**/*', route => route.request().url().startsWith(url) ? route.continue() : route.abort());
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(({ trip, lang }) => {
      localStorage.setItem('project-travel:lang', lang);
      localStorage.setItem('project-travel:local-only', '1');
      localStorage.setItem('project-travel:tour-seen', JSON.stringify(['picker:1', 'editor:1']));
      localStorage.setItem('project-travel:index', JSON.stringify({ activeId: trip.id, ids: [trip.id] }));
      localStorage.setItem(`project-travel:trip:${trip.id}`, JSON.stringify(trip));
    }, { trip, lang });
    await page.goto(`${url}#/trip/${trip.id}`, { waitUntil: 'domcontentloaded' });
    const train = page.getByRole('button', { name: /93/ });
    const pass = page.getByRole('button', { name: /BA 117/ });
    await pass.waitFor();
    await page.evaluate(() => document.fonts.ready);
    assert.match(await train.innerText(), lang === 'he' ? /אוקספורד[\s\S]*לונדון/ : /Oxford[\s\S]*London/);
    for (const value of ['LHR', 'JFK', '08:20', '11:20', '07:40', 'C42', '14A']) {
      assert.ok((await pass.innerText()).includes(value), value);
    }
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme });
      for (const width of [375, 768, 1440, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        if (width === 1280) {
          const divider = page.getByRole('separator').first();
          for (let i = 0; i < 6; i++) await divider.press(lang === 'en' ? 'Shift+ArrowLeft' : 'Shift+ArrowRight');
        }
        const height = await pass.evaluate(el => el.offsetHeight);
        assert.ok(height >= 44 && height < 200, `pass height ${height} at ${width}`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
    }
    await train.press('Enter');
    assert.equal(await train.getAttribute('aria-expanded'), 'true');
    await train.press('Enter');
    assert.equal(await train.getAttribute('aria-expanded'), 'false');
    assert.deepEqual(errors, []);
  });
}
