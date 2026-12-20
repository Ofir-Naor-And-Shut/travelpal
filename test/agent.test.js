import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { differenceInCalendarDays, parseISO } from "date-fns";

// Exercise the real store with scripted model replies, never a hosted account.
globalThis.document = { documentElement: {} };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const replies = [];
mock.module(new URL("../src/lib/supabase.js", import.meta.url), {
  exports: {
    hasSupabase: false,
    supabase: {
      functions: {
        async invoke(name) {
          assert.equal(name, "agent-chat");
          assert.ok(replies.length, "Unexpected extra model request");
          return { data: replies.shift() };
        },
      },
    },
  },
});
const { runPlanner, runAgent } = await import("../src/lib/agent.js");
const { createTrip, getActiveTrip, getTripRegistry, getTripById } = await import("../src/lib/store.js");

function propose(name, args) {
  replies.push({ tool_calls: [{ id: "proposal", function: { name, arguments: JSON.stringify(args) } }] });
}

test("the planner creates a route only after approval, using all the proposed nights", async () => {
  const before = getTripRegistry().trips.length;
  const trip = { title: "Japan", destinations: [
    { name: "Tokyo", lat: 35.68, lng: 139.69, nights: 4 },
    { name: "Kyoto", lat: 35.01, lng: 135.76, nights: 3 },
  ] };
  propose("build_itinerary", trip);
  const cancelled = await runPlanner("Japan", [], { confirm: () => false });
  assert.equal(cancelled.declined, true);
  assert.equal(getTripRegistry().trips.length, before);

  propose("build_itinerary", trip);
  replies.push({ content: "Done" });
  const result = await runPlanner("Japan", [], { confirm: () => true });
  const created = getTripById(result.tripId);
  assert.equal(getTripRegistry().trips.length, before + 1);
  assert.deepEqual(created.destinations.map(d => d.name), ["Tokyo", "Kyoto"]);
  assert.equal(differenceInCalendarDays(parseISO(created.endDate), parseISO(created.startDate)), 7);
});

test("an approval cannot edit a different trip opened while the assistant was waiting", async () => {
  createTrip({ title: "Original" });
  const original = getActiveTrip();
  propose("set_trip_dates", { startDate: "2034-01-01", endDate: "2034-01-08" });
  await assert.rejects(runAgent("Change dates", [], {
    confirm() {
      createTrip({ title: "Other", startDate: "2032-01-01", endDate: "2032-01-03" });
      return true;
    },
  }), /Trip changed/);
  assert.equal(getActiveTrip().startDate, "2032-01-01");
  assert.equal(getTripById(original.id).startDate, original.startDate);
});
