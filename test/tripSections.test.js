import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayPlans } from '../src/lib/tripSections.js';

test('PDF and shared plans interleave timed items and respect section selection', () => {
  const entry = {
    attractions: [{ name: 'Walk' }, { name: 'Museum', time: '15:00' }],
    reservations: [{ name: 'Dinner', time: '19:00' }, { name: 'Breakfast', time: '09:00' }],
  };
  const names = show => dayPlans(entry, show).map(({ item }) => item.name);
  assert.deepEqual(names(() => true), ['Breakfast', 'Museum', 'Dinner', 'Walk']);
  assert.deepEqual(names(id => id === 'reservations'), ['Breakfast', 'Dinner']);
  assert.deepEqual(names(id => id === 'itinerary'), ['Museum', 'Walk']);
  assert.deepEqual(names(() => false), []);
});
