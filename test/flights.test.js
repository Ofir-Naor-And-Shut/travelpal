import test from 'node:test';
import assert from 'node:assert/strict';
import { flightOptions, lookupFlight } from '../supabase/functions/_shared/flights.js';

test('flight preview uses local calendar dates but elapsed UTC duration across midnight', () => {
  const row = {
    number: 'BA 100',
    departure: {
      airport: { iata: 'JFK', location: { lat: 40.64, lon: -73.78 } },
      scheduledTime: { local: '2027-01-04 20:30-05:00', utc: '2027-01-05 01:30Z' },
    },
    arrival: {
      airport: { iata: 'LHR' },
      scheduledTime: { local: '2027-01-05 08:30+00:00', utc: '2027-01-05 08:30Z' },
      revisedTime: { local: '2027-01-05 09:10+00:00' },
    },
  };
  const [option] = flightOptions([row], '2027-01-04');
  assert.equal(option.durationMin, 420);
  assert.equal(option.origin.lng, -73.78);
  assert.equal(option.flight.departureTime, '20:30');
  assert.equal(option.flight.arrivalDate, '2027-01-05');
  assert.equal(option.flight.arrivalTime, '08:30');
  assert.equal(option.revisedArrival.time, '09:10');
  assert.deepEqual(flightOptions([row], '2027-01-05'), []);
});

test('invalid flight numbers and impossible dates are rejected before provider access', async () => {
  assert.deepEqual(await lookupFlight({ number: '315', date: '2027-05-01' }), { error: 'invalid' });
  assert.deepEqual(await lookupFlight({ number: 'LY 315', date: '2027-02-29' }), { error: 'invalid' });
  assert.deepEqual(await lookupFlight({ number: '6h 123', date: '2027-05-01' }), { error: 'unavailable' });
});

test('far flights fall back on the same weekday, preserving overnight dates and both terminals', async t => {
  t.mock.method(Date, 'now', () => Date.parse('2026-12-20T17:00Z'));
  t.mock.method(globalThis, 'setTimeout', cb => cb());
  const requests = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const date = new URL(url).pathname.split('/').at(-1);
    requests.push(date);
    if (requests.length === 1) return Response.json({ message: 'Specified date-time must not be later than 365 day(s) ahead.' }, { status: 400 });
    if (requests.length === 2) return new Response(null, { status: 204 });
    return Response.json([{
      number: 'BA 117', status: 'Boarding',
      departure: { airport: { iata: 'LHR' }, terminal: 5, gate: 'B7', scheduledTime: { local: '2027-01-21 23:30+00:00' } },
      arrival: { airport: { iata: 'JFK' }, terminal: '8', scheduledTime: { local: '2027-01-22 02:30-05:00' } },
    }]);
  });
  const { options: [option] } = await lookupFlight({ number: 'BA0117', date: '2028-05-18' }, 'test');
  assert.deepEqual(requests, ['2028-05-18', '2027-01-07', '2027-01-21']);
  assert.equal(option.flight.referenceDate, '2027-01-21');
  assert.equal(option.flight.departureDate, '2028-05-18');
  assert.equal(option.flight.arrivalDate, '2028-05-19');
  assert.equal(option.flight.terminal, '5');
  assert.equal(option.flight.arrivalTerminal, '8');
  assert.equal(option.flight.gate, undefined);
  assert.equal(option.status, undefined);
});

test('near dates and rate limits never trigger additional lookups', async t => {
  t.mock.method(Date, 'now', () => Date.parse('2026-12-20T17:00Z'));
  const request = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }));
  assert.deepEqual(await lookupFlight({ number: 'BA117', date: '2026-12-24' }, 'test'), { options: [] });
  request.mock.mockImplementation(async () => new Response(null, { status: 429 }));
  assert.deepEqual(await lookupFlight({ number: 'BA117', date: '2028-05-18' }, 'test'), { error: 'limit' });
  assert.equal(request.mock.callCount(), 2);
});
