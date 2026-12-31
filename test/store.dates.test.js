import { test, mock } from "node:test";
import assert from "node:assert/strict";

/**
 * Regression tests for the white-screen crash from editing a trip's end
 * date: typing the day segment ("01") before month/year made the date
 * input report "", which was committed and persisted; on the next load
 * `format(parseISO(""))` threw "Invalid time value" and the app rendered
 * blank on every route. `normalize` must repair such stored ranges so
 * already-bricked browsers recover, and never let an unusable range
 * through.
 *
 * Run with: npm test
 */

globalThis.localStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};
globalThis.document = { documentElement: { lang: "", dir: "" } };

// store.js imports Vite-env modules (supabase.js reads import.meta.env);
// stub the same seams store.sync.test.js stubs, before store.js loads.
mock.module(new URL("../src/lib/supabase.js", import.meta.url), {
  exports: { hasSupabase: false, supabase: null },
});
mock.module(new URL("../src/lib/auth.js", import.meta.url), {
  exports: {
    getSession: () => null,
    subscribeSession: () => () => {},
    getLocalOnly: () => true,
    subscribeLocalOnly: () => () => {},
  },
});
mock.module(new URL("../src/lib/offlineCache.js", import.meta.url), {
  exports: {
    saveTripOffline: async () => {},
    isTripDownloaded: async () => false,
    loadAllOfflineTrips: async () => [],
  },
});

const { normalize } = await import("../src/lib/store.js");

const base = { id: "t1", title: "Trip", days: {}, destinations: [] };

test("empty end date (half-typed input) is repaired to start + 1 day", () => {
  const trip = normalize({ ...base, startDate: "2026-12-30", endDate: "" });
  assert.equal(trip.startDate, "2026-12-30");
  assert.equal(trip.endDate, "2026-12-31");
});

test("end before start is repaired to start + 1 day", () => {
  const trip = normalize({ ...base, startDate: "2026-12-30", endDate: "2026-12-01" });
  assert.equal(trip.endDate, "2026-12-31");
});

test("end equal to start is repaired to start + 1 day", () => {
  const trip = normalize({ ...base, startDate: "2026-12-30", endDate: "2026-12-30" });
  assert.equal(trip.endDate, "2026-12-31");
});

test("garbage dates fall back to a valid range", () => {
  const trip = normalize({ ...base, startDate: "not-a-date", endDate: null });
  assert.match(trip.startDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(trip.endDate > trip.startDate);
});

test("impossible calendar day is rejected", () => {
  const trip = normalize({ ...base, startDate: "2026-12-30", endDate: "2027-02-31" });
  assert.equal(trip.endDate, "2026-12-31");
});

test("a valid range is left untouched", () => {
  const trip = normalize({ ...base, startDate: "2026-12-30", endDate: "2027-01-01" });
  assert.equal(trip.startDate, "2026-12-30");
  assert.equal(trip.endDate, "2027-01-01");
});
