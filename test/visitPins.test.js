import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visitPins } from '../src/lib/visitPins.js';

test('a return visit shares the location, not the hit target, in either direction', () => {
  const stops = [
    { name: 'Milan', lat: 45.4642, lng: 9.19 },
    { name: 'Milan', lat: 42.0853, lng: -83.6824 },
    { name: 'מילאנו', lat: 45.4642, lng: 9.19 },
  ];
  const [first, other, last] = visitPins(stops);
  assert.equal(other.count, 1);
  assert.equal(other.x, 0);
  assert.equal(first.x + last.x, 0);
  assert.ok(last.x - first.x >= 44);
  const rtl = visitPins(stops, 48, true);
  assert.equal(rtl[0].x, last.x);
  assert.equal(rtl[2].x, first.x);
  assert.equal(visitPins(stops.slice(1))[1].x, 0);
});

test('successive visits wrap without overlapping or altering saved coordinates', () => {
  const stop = Object.freeze({ lat: 0, lng: 35 });
  for (const count of [2, 3, 4, 5, 8]) {
    const pins = visitPins(Array(count).fill(stop));
    for (const [i, pin] of pins.entries()) {
      for (const other of pins.slice(i + 1)) {
        assert.ok(Math.abs(pin.x - other.x) >= 44 || Math.abs(pin.y - other.y) >= 44);
      }
    }
  }
});
