import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { differenceInCalendarDays, parseISO } from "date-fns";

// Exercise the real store with scripted model replies, never a hosted account.
globalThis.document = { documentElement: {} };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const replies = [];
const payloads = [];
mock.module(new URL("../src/lib/supabase.js", import.meta.url), {
  exports: {
    hasSupabase: false,
    supabase: {
      functions: {
        async invoke(name, options) {
          assert.equal(name, "agent-chat");
          assert.ok(replies.length, "Unexpected extra model request");
          payloads.push(options?.body);
          return { data: replies.shift() };
        },
      },
    },
  },
});
const googleModule = new URL("../src/lib/googlePlaces.js", import.meta.url);
const { destinationKind } = await import(googleModule);
const places = {
  Tokyo: { name: "Tokyo", country: "Japan", lat: 35.68, lng: 139.69 },
  Kyoto: { name: "Kyoto", country: "Japan", lat: 35.01, lng: 135.76 },
};
mock.module(googleModule, {
  exports: {
    hasGoogleKey: () => true,
    destinationKind,
    async autocompleteGooglePlaces(query, { language }) {
      if (query === "Kyoto, Japan" && language === "he") return [{ placeId: "Kyoto", types: ["locality"] }];
      if (query === "offline") throw new Error("Network failure");
      const city = query === "Kyotto, Japan" ? "Kyoto" : query;
      return [
        { placeId: "hotel", types: ["lodging"] },
        ...(Object.hasOwn(places, city) ? [
          { placeId: "district", types: ["neighborhood"] },
          { placeId: city, types: ["locality"] },
        ] : []),
      ];
    },
    async resolveGooglePlace(id, { language }) {
      if (id === "Kyoto" && language === "he") return { ...places.Kyoto, name: "קיוטו", country: "יפן" };
      return places[id];
    },
  },
});
const { runPlanner, runAgent, summarizeAction } = await import("../src/lib/agent.js");
const { setLanguage } = await import("../src/lib/i18n.js");
const { createTrip, getActiveTrip, getTripRegistry, getTripById } = await import("../src/lib/store.js");

function propose(name, args) {
  replies.push({ tool_calls: [{ id: "proposal", function: { name, arguments: JSON.stringify(args) } }] });
}

test("the planner creates a route only after approval, using all the proposed nights", async () => {
  const before = getTripRegistry().trips.length;
  const trip = { title: "Japan", currency: "CAD", destinations: [
    { name: "Tokyo", lat: 35.68, lng: 139.69, nights: 4 },
    { name: "Kyotto", country: "Japan", lat: 1, lng: 2, nights: 3 },
  ] };
  propose("build_itinerary", trip);
  const first = await runPlanner("Japan");
  assert.equal(first.draft.currency, 'EUR');
  assert.match(first.history.at(-1).content, /Verified draft, not saved/);
  assert.equal(getTripRegistry().trips.length, before);

  trip.destinations[1].nights = 4;
  trip.currency = ' jpy ';
  propose("build_itinerary", trip);
  const result = await runPlanner("One more night in Kyoto", first.history);
  assert.equal(getTripRegistry().trips.length, before);
  assert.equal(first.draft.destinations[1].nights, 3);
  assert.equal(result.draft.currency, 'JPY');
  const created = getTripById(result.draft.create('ILS'));
  assert.equal(created.currency, 'ILS');
  assert.equal(result.draft.create(), created.id);
  assert.equal(getTripRegistry().trips.length, before + 1);
  assert.deepEqual(created.destinations.map(d => d.name), ["Tokyo", "Kyoto"]);
  assert.equal(created.destinations[1].lat, places.Kyoto.lat);
  assert.equal(differenceInCalendarDays(parseISO(created.endDate), parseISO(created.startDate)), 8);
});

test("chat previews and saves Google's place rather than the model's label or coordinates", async () => {
  createTrip({ title: "Verified stops" });
  propose("add_destination", { name: "Kyotto", country: "Japan", lat: 1, lng: 2, nights: 3 });
  replies.push({ content: "Done" });
  await runAgent("Add Kyoto", [], { confirm([action]) {
    assert.match(summarizeAction(action, k => k), /Kyoto, Japan/);
    assert.equal(getActiveTrip().destinations.length, 0);
    return true;
  } });
  const [stop] = getActiveTrip().destinations;
  assert.equal(stop.name, "Kyoto");
  assert.equal(stop.names.en, "Kyoto");
  assert.equal(stop.lng, places.Kyoto.lng);
  assert.equal(stop.nights, 3);

  propose("update_destination", { destinationName: "Kyoto", newName: "offline" });
  const result = await runAgent("Rename", [], { confirm: assert.fail });
  assert.match(result.reply, /Google Maps/);
  assert.equal(getActiveTrip().destinations[0].name, "Kyoto");
});

test("a picker change localizes an English chat request without reloading", async (t) => {
  createTrip({ title: "Language picker" });
  setLanguage("he");
  t.after(() => setLanguage("en"));
  propose("add_destination", { name: "Kyoto", country: "Japan" });
  replies.push({ content: "Done" });
  await runAgent("Add Kyoto", [], { confirm([action]) {
    assert.match(summarizeAction(action, k => k), /קיוטו, יפן/);
    return true;
  } });
  const [stop] = getActiveTrip().destinations;
  assert.equal(stop.name, "קיוטו");
  assert.deepEqual(stop.names, { he: "קיוטו" });
});

test("AI context excludes notes, addresses, costs and document filenames", async () => {
  createTrip({
    title: "Privacy check", startDate: "2030-01-01", endDate: "2030-01-03",
    destinations: [{
      name: "Kyoto", country: "Japan", nights: 2, notes: "SECRET_NOTE",
      sleeping: { name: "Hotel Sakura", address: "SECRET_ADDRESS", cost: 12345 },
      travelDocs: [{ id: "doc-1", name: "SECRET_FILE.pdf" }],
    }],
  });
  payloads.length = 0;
  replies.push({ content: "Done" });
  await runAgent("Any tips?", [], {});
  const sent = JSON.stringify(payloads);
  assert.match(sent, /Kyoto/);
  assert.match(sent, /Hotel Sakura/);
  for (const secret of ['SECRET_NOTE', 'SECRET_ADDRESS', 'SECRET_FILE', '12345']) {
    assert.doesNotMatch(sent, new RegExp(secret));
  }
});

test("the planner corrects its own unverified stop before asking for approval", async () => {
  const before = getTripRegistry().trips.length;
  propose("build_itinerary", { destinations: [{ name: "Tokyo", nights: 2 }, { name: "Unknown", nights: 3 }] });
  propose("build_itinerary", { destinations: [{ name: "Tokyo", nights: 2 }, { name: "Kyoto", nights: 3 }] });
  const result = await runPlanner("Japan");
  assert.deepEqual(result.draft.destinations.map(d => d.name), ["Tokyo", "Kyoto"]);
  assert.match(result.history.find(m => m.role === 'tool').content, /stop numbers 2/);
  assert.equal(getTripRegistry().trips.length, before);
  result.draft.create();
  assert.equal(getTripRegistry().trips.length, before + 1);
});

test("one unresolved stop blocks the entire itinerary even with plausible model coordinates", async () => {
  const before = getTripRegistry().trips.length;
  propose("build_itinerary", { destinations: [{ name: "Tokyo" }, { name: "Unknown" }] });
  propose("build_itinerary", { destinations: [{ name: "Tokyo" }, { name: "Unknown", lat: 35, lng: 135 }] });
  const result = await runPlanner("Japan");
  assert.equal(result.draft, undefined);
  assert.match(result.reply, /different route/);
  assert.doesNotMatch(result.reply, /Unknown/);
  assert.equal(getTripRegistry().trips.length, before);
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
