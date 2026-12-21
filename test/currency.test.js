import { mock, test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = Object.assign(new EventTarget(), { documentElement: {} });
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
mock.module(new URL('../src/lib/supabase.js', import.meta.url), {
  exports: { hasSupabase: false, supabase: null },
});
const { createTrip, destinationCost, getActiveTrip, normalize, refreshRates, tripStats, updateTrip, watchRates } = await import('../src/lib/store.js');

const exchange = { date: '2026-12-18', rates: { EUR: 1, USD: 2, GBP: 0.5, JPY: 150, THB: 40, ILS: 4 } };

test('each price converts once, including origin, night override and general expenses', () => {
  createTrip({
    currency: 'USD', exchange,
    origin: { transportOut: [{ cost: 7 }] },
    destinations: [{ id: 'stop', nights: 2, sleeping: { cost: 25, currency: 'EUR' },
      transportOut: [{ cost: 10, currency: 'GBP' }, { cost: 12 }] }],
    days: {
      'stop:0': { accommodation: { cost: 7500, currency: 'JPY' },
        attractions: [{ cost: 80, currency: 'THB' }], reservations: [{ cost: 20, currency: 'ILS' }] },
      'stop:2': { attractions: [{ cost: 1000 }] },
    },
    generalExpenses: [{ cost: 9 }],
  });
  const trip = getActiveTrip();
  assert.equal(destinationCost(trip, trip.destinations[0]), 216);
  assert.equal(tripStats(trip).total, 232);
  updateTrip({ currency: 'EUR' });
  const saved = normalize(JSON.parse(JSON.stringify(getActiveTrip())));
  assert.equal(saved.origin.transportOut[0].currency, 'USD');
  assert.equal(saved.days['stop:2'].attractions[0].currency, 'USD');
  assert.equal(saved.destinations[0].sleeping.cost, 25);
  assert.equal(tripStats(saved).total, 116);
  updateTrip({ currency: 'USD' });
  assert.equal(tripStats(getActiveTrip()).total, 232);
});

test('guest currency changes relabel every price without conversion, including after reload', () => {
  createTrip({ currency: 'EUR', exchange,
    origin: { transportOut: [{ cost: 10, currency: 'GBP' }] },
    destinations: [{ id: 'city', nights: 2, sleeping: { cost: 30, currency: 'USD' },
      transportOut: [{ cost: 12.50 }] }],
    days: { 'city:0': { accommodation: { cost: 40, currency: 'THB' },
      attractions: [{ cost: 5, currency: 'JPY' }], reservations: [{ cost: 20, currency: 'ILS' }] } },
    generalExpenses: [{ cost: 3, currency: 'GBP' }],
  });
  for (const currency of ['USD', 'ILS']) {
    updateTrip({ currency }, { convertCurrency: false });
    const saved = normalize(JSON.parse(JSON.stringify(getActiveTrip())));
    assert.equal(saved.currency, currency);
    assert.equal(saved.exchange, undefined);
    assert.equal(saved.days['city:0'].attractions[0].currency, undefined);
    assert.equal(tripStats(saved).total, 120.5);
  }
});

test('one daily request covers re-entry and switching trips, even after a partial response', async t => {
  let now = Date.UTC(2026, 11, 21);
  t.mock.method(Date, 'now', () => now);
  const id = createTrip({ currency: 'JPY', exchange, generalExpenses: [
    { cost: 1.01, currency: 'EUR' }, { cost: 1.01, currency: 'EUR' },
  ] });
  let rates = { USD: 5 };
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({ base: 'EUR', date: '2026-12-21', rates }));
  await Promise.all([refreshRates(id), refreshRates(id)]);
  assert.equal(tripStats(getActiveTrip()).total, 304);
  rates = { ...exchange.rates, JPY: 200 };
  now += 86_400_000 - 1;
  await refreshRates(id);
  assert.equal(request.mock.callCount(), 1);
  now++;
  await refreshRates(id);
  assert.equal(tripStats(getActiveTrip()).total, 404);
  const second = createTrip({ currency: 'JPY', exchange, generalExpenses: [{ cost: 2, currency: 'EUR' }] });
  await refreshRates(second);
  assert.equal(tripStats(getActiveTrip()).total, 400);
  assert.equal(request.mock.callCount(), 2);
});

test('open editor refreshes on schedule, catches up after sleep and stops on exit', async t => {
  const hour = 3_600_000;
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.UTC(2027, 0, 1) });
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({
    base: 'EUR', rates: exchange.rates, date: new Date().toISOString().slice(0, 10),
  }));
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const id = createTrip({ exchange });
  const leave = watchRates(id);
  await settle();
  leave();
  t.mock.timers.tick(6 * hour);
  const stop = watchRates(id);
  await settle();
  t.mock.timers.tick(18 * hour - 1);
  assert.equal(request.mock.callCount(), 1);
  t.mock.timers.tick(1);
  await settle();
  assert.equal(getActiveTrip().exchange.date, '2027-01-02');
  t.mock.timers.setTime(Date.UTC(2027, 0, 4));
  document.dispatchEvent(new Event('visibilitychange'));
  await settle();
  assert.equal(getActiveTrip().exchange.date, '2027-01-04');
  stop();
  t.mock.timers.tick(25 * hour);
  document.dispatchEvent(new Event('visibilitychange'));
  await settle();
  assert.equal(request.mock.callCount(), 3);
});
