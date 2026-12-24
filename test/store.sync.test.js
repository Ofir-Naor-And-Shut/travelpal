import { after, test, mock } from "node:test";
import assert from "node:assert/strict";

/**
 * Walks through store.js's cloud-only architecture: signed-in trips live
 * only in Supabase (never localStorage); local-only (no account) trips keep
 * using localStorage exactly as before; sign-in adopts local trips into the
 * account and wipes their local copies; sign-out falls back to local-only
 * again; and a failed cloud fetch falls back to an explicitly downloaded
 * offline copy. All against fakes — no network, no real credentials, no
 * real IndexedDB.
 *
 * Scenarios run in order and build on each other (not isolated unit tests) —
 * a scripted run-through of the feature.
 *
 * Run with: npm test
 */

// ---- fake localStorage -----------------------------------------------------
const storageMap = new Map();
globalThis.localStorage = {
  getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
  setItem: (k, v) => storageMap.set(k, String(v)),
  removeItem: (k) => storageMap.delete(k),
};

// store.js pulls in i18n.js, which touches document at import time to apply
// lang/dir attributes — stub just enough of the DOM for that (Node already
// has a read-only global `navigator`, whose `.language` being undefined is
// handled fine by i18n.js's own optional chaining).
globalThis.document = { documentElement: { lang: "", dir: "" } };
globalThis.window = new EventTarget();
let online = true;
Object.defineProperty(navigator, "onLine", { get: () => online, configurable: true });
function setOnline(value) {
  online = value;
  window.dispatchEvent(new Event(value ? "online" : "offline"));
}

// ---- fake Supabase `trips` table -------------------------------------------
const cloudRows = []; // stands in for the Postgres table
const membershipRows = [];
const updates = [];
let failNextFetch = false;
let failInsertForId = null; // simulate one trip's push failing (e.g. a blip)
let failInserts = false;
let failUpdateForId = null;
let failMembershipFetch = false;
let truncateSharedFetch = false;
let holdOwnedFetch;

function fakeSupabase() {
  return {
    from(tableName) {
      if (tableName === "trip_members") {
        return {
          select() {
            return {
              async eq(col, val) {
                if (failMembershipFetch) return { error: { message: "membership error" } };
                const data = membershipRows.filter(row => row[col] === val).map(row => ({ ...row }));
                return { data, count: data.length, error: null };
              },
            };
          },
        };
      }
      assert.equal(tableName, "trips");
      return {
        select() {
          return {
            async eq(col, val) {
              if (failNextFetch) {
                failNextFetch = false;
                return Promise.resolve({
                  data: null,
                  error: { message: "network error" },
                });
              }
              const data = cloudRows
                .filter((r) => r[col] === val)
                .map((r) => ({ ...r }));
              if (holdOwnedFetch) await holdOwnedFetch(val);
              return { data, count: data.length, error: null };
            },
            async in(col, values) {
              const data = cloudRows.filter(row => values.includes(row[col]) && canEdit(row));
              return { data: truncateSharedFetch ? [] : data, count: data.length, error: null };
            },
          };
        },
        insert(row) {
          return writeResult(() => {
            if (failInserts || row.id === failInsertForId || cloudRows.some(r => r.id === row.id)) {
              return { error: { message: "insert failed" } };
            }
            cloudRows.push({ ...row });
            return { data: { id: row.id }, error: null };
          });
        },
        update(patch) {
          return {
            eq(col, val) {
              return writeResult(() => {
                updates.push({ id: val, account: currentSession?.user.id, patch });
                if (val === failUpdateForId) return { error: { message: "update failed" } };
                const i = cloudRows.findIndex((r) => r[col] === val && canEdit(r));
                if (i < 0) return { data: null, error: null };
                cloudRows[i] = { ...cloudRows[i], ...patch };
                return { data: { id: val }, error: null };
              });
            },
          };
        },
        delete() {
          return {
            eq(col, val) {
              return pinnedWrite(() => {
                const i = cloudRows.findIndex((r) => r[col] === val);
                if (i >= 0) cloudRows.splice(i, 1);
                return { error: null };
              });
            },
          };
        },
      };
    },
  };
}

// ---- fake auth: session + local-only choice --------------------------------
let currentSession = null;
let localOnlyFlag = true; // "continue without an account", chosen from the start
const listeners = new Set();
const notify = () => listeners.forEach((l) => l());

function signIn(userId = "user-1") {
  currentSession = { user: { id: userId }, access_token: `fixture:${userId}` };
  notify();
}

function signOut() {
  currentSession = null;
  notify();
}

const pinnedWrite = (write) => ({
  async setHeader(name, value) {
    assert.equal(name, "Authorization");
    assert.equal(value, `Bearer ${currentSession.access_token}`);
    return write();
  },
});
const writeResult = (write) => ({ select: () => ({ maybeSingle: () => pinnedWrite(write) }) });
function canEdit(row) {
  const account = currentSession?.user.id;
  return row.owner_id === account || membershipRows.some(m =>
    m.trip_id === row.id && m.user_id === account && m.status === "accepted");
}

// ---- fake offline cache (stands in for IndexedDB via offlineCache.js) -----
const offlineMap = new Map();

// Must be registered before store.js (which imports these) is ever loaded.
mock.module(new URL("../src/lib/supabase.js", import.meta.url), {
  exports: { hasSupabase: true, supabase: fakeSupabase() },
});

mock.module(new URL("../src/lib/auth.js", import.meta.url), {
  exports: {
    getSession: () => currentSession,
    subscribeSession: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    getLocalOnly: () => localOnlyFlag,
    subscribeLocalOnly: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  },
});

mock.module("idb-keyval", {
  exports: {
    set: async (key, value) => offlineMap.set(key, structuredClone(value)),
    get: async (key) => structuredClone(offlineMap.get(key)),
    keys: async () => [...offlineMap.keys()],
    del: async (key) => offlineMap.delete(key),
  },
});

const cache = await import("../src/lib/offlineCache.js");
const store = await import("../src/lib/store.js");

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('saved transport normalizes a null document list without losing valid attachments', () => {
  const ticket = { id: 'ticket', name: 'Rail.pdf' };
  const trip = store.normalize({
    origin: { transportOut: { mode: 'train', documents: null } },
    destinations: [{ transportOut: [{ mode: 'bus', documents: [ticket] }] }],
  });
  assert.deepEqual(trip.origin.transportOut[0].documents, []);
  assert.deepEqual(trip.destinations[0].transportOut[0].documents, [ticket]);
});

test("local-only: creating a trip saves to localStorage, no cloud calls", async () => {
  assert.equal(store.isCloudMode(), false);
  const before = cloudRows.length;
  const id = store.createTrip({ title: "Offline-first trip" });
  await wait(20);
  assert.ok(
    localStorage.getItem(`project-travel:trip:${id}`),
    "saved to localStorage",
  );
  assert.equal(cloudRows.length, before, "no cloud row while local-only");
});

test("signing in adopts local trips into the cloud and clears localStorage", async () => {
  const { trips } = store.getTripRegistry();
  const localIds = trips.map((t) => t.id);
  assert.ok(localIds.length > 0);

  signIn();
  await wait(50);

  assert.equal(store.isCloudMode(), true);
  for (const id of localIds) {
    assert.ok(
      cloudRows.some((r) => r.id === id),
      `trip ${id} was pushed to the cloud`,
    );
    assert.equal(
      localStorage.getItem(`project-travel:trip:${id}`),
      null,
      "local copy was cleared once adopted",
    );
  }
});

test("editing while signed in pushes to the cloud, debounced, never touches localStorage", async () => {
  const { activeId } = store.getTripRegistry();
  store.updateTrip({ title: "Edited while signed in" });

  const soonAfter = cloudRows.find((r) => r.id === activeId);
  assert.notEqual(
    soonAfter?.data.title,
    "Edited while signed in",
    "push is debounced, not immediate",
  );
  assert.equal(localStorage.getItem(`project-travel:trip:${activeId}`), null);

  await wait(1700); // > the 1500ms debounce window
  const afterDebounce = cloudRows.find((r) => r.id === activeId);
  assert.equal(afterDebounce.data.title, "Edited while signed in");
  assert.equal(localStorage.getItem(`project-travel:trip:${activeId}`), null);
});

test("creating a trip while signed in goes straight to the cloud, not localStorage", async () => {
  const id = store.createTrip({ title: "Made while signed in" });
  await wait(20);
  const row = cloudRows.find((r) => r.id === id);
  assert.ok(row, "pushed immediately");
  assert.equal(row.data.title, "Made while signed in");
  assert.equal(localStorage.getItem(`project-travel:trip:${id}`), null);
});

test("deleting a trip while signed in removes the cloud row", async () => {
  const { activeId } = store.getTripRegistry();
  store.deleteTrip(activeId);
  await wait(20);
  assert.ok(!cloudRows.some((r) => r.id === activeId));
});

test("a background quote never replaces a collaborator's newer cloud edit", async t => {
  const rates = { EUR: 1, USD: 2, GBP: 0.5, JPY: 150, THB: 40, ILS: 4 };
  const id = store.createTrip({ title: 'Old', exchange: { date: '2026-12-18', rates } });
  const updatedAt = store.getActiveTrip().updatedAt;
  const row = cloudRows.find(r => r.id === id);
  row.data = { ...row.data, title: 'New remote edit' };
  t.mock.method(globalThis, 'fetch', async () => Response.json({ base: 'EUR', date: '2026-12-21', rates }));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await store.refreshRates(id);
  t.mock.timers.tick(1700);
  assert.equal(cloudRows.find(r => r.id === id).data.title, 'New remote edit');
  assert.equal(store.getActiveTrip().exchange.date, '2026-12-21');
  assert.equal(store.getActiveTrip().updatedAt, updatedAt);
});

test("signing out falls back to local-only mode", async () => {
  const cloudIds = store.getTripRegistry().trips.map((trip) => trip.id);
  assert.ok(cloudIds.length > 0);
  signOut();
  await wait(20);
  assert.equal(store.isCloudMode(), false);
  for (const id of cloudIds) {
    assert.ok(!store.getTripRegistry().trips.some((trip) => trip.id === id));
    assert.equal(localStorage.getItem(`project-travel:trip:${id}`), null);
  }
  const { activeId } = store.getTripRegistry();
  assert.ok(
    localStorage.getItem(`project-travel:trip:${activeId}`),
    "local-only trip set is persisted again",
  );
});

test("a failed cloud fetch on sign-in falls back to a downloaded offline copy", async () => {
  const offlineId = "offline-cached-trip";
  await cache.saveTripOffline("user-1", {
    id: offlineId,
    title: "Downloaded before going offline",
    destinations: [],
    days: {},
    updatedAt: new Date().toISOString(),
  });

  failNextFetch = true;
  signIn();
  await wait(50);

  assert.equal(store.isCloudMode(), true);
  const { trips } = store.getTripRegistry();
  assert.ok(
    trips.some((t) => t.id === offlineId),
    "showing the downloaded copy since the live fetch failed",
  );
});

test("adoption keeps a trip locally when its cloud push fails (no silent data loss)", async () => {
  // Back to local-only so freshly created trips live in localStorage and are
  // candidates for adoption on the next sign-in.
  signOut();
  await wait(20);
  assert.equal(store.isCloudMode(), false);

  const okId = store.createTrip({ title: "Adopts cleanly" });
  const failId = store.createTrip({ title: "Push will fail" });
  await wait(20);
  assert.ok(localStorage.getItem(`project-travel:trip:${okId}`));
  assert.ok(localStorage.getItem(`project-travel:trip:${failId}`));

  // Make exactly one trip's adoption push fail, then sign in.
  failInsertForId = failId;
  signIn();
  await wait(50);
  failInsertForId = null;

  assert.equal(store.isCloudMode(), true);

  // The trip that pushed cleanly is now cloud-only.
  assert.ok(
    cloudRows.some((r) => r.id === okId),
    "adopted trip reached the cloud",
  );
  assert.equal(
    localStorage.getItem(`project-travel:trip:${okId}`),
    null,
    "adopted trip's local copy was cleared",
  );

  // The trip whose push failed must NOT have been wiped — it never reached the
  // cloud, so localStorage is the only copy left. This is the data-loss guard.
  assert.ok(
    !cloudRows.some((r) => r.id === failId),
    "failed trip did not reach the cloud",
  );
  assert.ok(
    localStorage.getItem(`project-travel:trip:${failId}`),
    "failed trip kept in localStorage as a fallback",
  );
  // And because not everything adopted, the index is kept so a later sign-out
  // still finds the survivor.
  assert.ok(
    localStorage.getItem("project-travel:index"),
    "index kept when not all trips adopted",
  );
});

test("switching accounts loads the second account's trips and clears the first selection", async () => {
  const firstId = store.createTrip({ title: "First account itinerary" });
  assert.equal(store.getActiveTrip().id, firstId);
  await wait(20);
  assert.ok(cloudRows.some((row) => row.id === firstId));
  signOut();
  await wait(20);
  signIn("user-2");
  await wait(50);
  assert.equal(store.isCloudMode(), true);
  assert.notEqual(store.getActiveTrip().id, firstId);
  assert.ok(!store.getTripRegistry().trips.some((trip) => trip.id === firstId));
  const secondId = store.createTrip({ title: "Second account itinerary" });
  await wait(20);
  signOut();
  await wait(20);
  signIn("user-2");
  await wait(50);
  const ids = store.getTripRegistry().trips.map((trip) => trip.id);
  assert.ok(ids.includes(secondId));
  assert.ok(!ids.includes(firstId));
});

test("offline snapshots stay with the downloading account across direct switches and sign-out", async () => {
  const id = store.getActiveTrip().id;
  await store.downloadTripOffline(id);
  assert.equal(await store.checkTripDownloaded(id), true);
  offlineMap.set("offline-trip:legacy", { id: "legacy" });
  await cache.saveTripOffline("user-1", store.normalize({ id: "offline-cached-trip" }));
  failNextFetch = true;
  signIn("user-1");
  await wait(50);
  assert.equal(await store.checkTripDownloaded(id), false);
  assert.deepEqual(store.getTripRegistry().trips.map(t => t.id), ["offline-cached-trip"]);
  localOnlyFlag = false;
  signOut();
  assert.ok(!store.getTripRegistry().trips.some(t => t.id === "offline-cached-trip"));
  failNextFetch = true;
  signIn("user-2");
  await wait(50);
  assert.equal(store.getActiveTrip().id, id);
  assert.ok(offlineMap.has("offline-trip:legacy"));
  offlineMap.set('attachment:user-2:trip:test', 'mine');
  offlineMap.set('attachment:user-21:trip:test', 'other');
  offlineMap.set('doc:device-only', 'local');
  await cache.clearAccountDownloads('user-2');
  assert.equal(await store.checkTripDownloaded(id), false);
  assert.ok(!offlineMap.has('attachment:user-2:trip:test'));
  assert.ok(offlineMap.has('attachment:user-21:trip:test'));
  assert.ok(offlineMap.has('doc:device-only'));
  assert.ok(offlineMap.has('offline-trip:legacy'));
  assert.ok(await cache.isTripDownloaded('user-1', 'offline-cached-trip'));
});

test('membership refresh removes only departed trip downloads and previews', async () => {
  const account = 'departing';
  for (const id of ['left', 'kept']) {
    await cache.saveTripOffline(account, {id});
    offlineMap.set(`attachment:${account}:${id}:file`, 'preview');
  }
  offlineMap.set('attachment:peer:left:file', 'other account');
  await cache.reconcileDownloads(account, new Set(['kept']));
  assert.equal(await cache.isTripDownloaded(account, 'left'), false);
  assert.ok(!offlineMap.has('attachment:departing:left:file'));
  assert.ok(await cache.isTripDownloaded(account, 'kept'));
  assert.ok(offlineMap.has('attachment:departing:kept:file'));
  assert.ok(offlineMap.has('attachment:peer:left:file'));
  assert.ok(offlineMap.has('doc:device-only'));
});

test("reconnection refreshes active access before retries and purges only revoked downloads", async () => {
  const account = "reconnecting-editor";
  const owned = store.normalize({ id: "owned", title: "My trip" });
  const revoked = store.normalize({ id: "revoked", title: "Old shared trip" });
  const retained = store.normalize({ id: "retained", title: "Current shared trip" });
  cloudRows.push({ id: owned.id, owner_id: account, data: owned },
    ...[revoked, retained].map(trip => ({ id: trip.id, owner_id: "peer", data: trip })));
  for (const trip of [revoked, retained]) membershipRows.push({
    trip_id: trip.id, user_id: account, status: "accepted",
  });

  signIn(account);
  await wait(20);
  for (const trip of [owned, revoked, retained]) {
    await store.downloadTripOffline(trip.id);
    offlineMap.set(`attachment:${account}:${trip.id}:preview`, "account preview");
  }
  await cache.saveTripOffline("peer", revoked);
  offlineMap.set(`attachment:peer:${revoked.id}:preview`, "peer preview");
  const localBefore = [...storageMap];

  store.switchTrip(owned.id);
  store.updateTrip({ title: "Unsent owner edit" });
  store.switchTrip(retained.id);
  store.updateTrip({ title: "Unsent collaborator edit" });
  store.switchTrip(revoked.id);
  store.updateTrip({ title: "Do not replay this edit" });
  setOnline(false);
  membershipRows.splice(membershipRows.findIndex(m => m.trip_id === revoked.id), 1);

  failMembershipFetch = true;
  setOnline(true);
  await wait(20);
  failMembershipFetch = false;
  assert.equal(store.getActiveTrip().id, revoked.id, "unknown permissions cannot prove revocation");
  assert.equal(await store.checkTripDownloaded(revoked.id), true);
  assert.equal(updates.filter(update => update.account === account).length, 0);

  truncateSharedFetch = true;
  window.dispatchEvent(new Event("focus"));
  await wait(20);
  truncateSharedFetch = false;
  assert.equal(await store.checkTripDownloaded(retained.id), true);
  assert.equal(await store.checkTripDownloaded(revoked.id), true);

  window.dispatchEvent(new Event("focus"));
  await wait(20);
  assert.equal(store.getTripById(revoked.id), undefined);
  assert.equal(store.getActiveTrip().id, owned.id);
  assert.equal(await store.checkTripDownloaded(revoked.id), false);
  assert.equal(await cache.isTripDownloaded(account, revoked.id), false);
  assert.ok(!offlineMap.has(`attachment:${account}:${revoked.id}:preview`));
  assert.ok(offlineMap.has(`attachment:${account}:${retained.id}:preview`));
  assert.ok(await cache.isTripDownloaded("peer", revoked.id));
  assert.ok(offlineMap.has(`attachment:peer:${revoked.id}:preview`));
  assert.deepEqual([...storageMap], localBefore);
  const pushed = updates.filter(update => update.account === account);
  assert.deepEqual(pushed.map(({ id }) => id).sort(), [owned.id, retained.id]);
  assert.ok(pushed.every(({ patch }) => !("owner_id" in patch)));
  assert.equal(cloudRows.find(row => row.id === retained.id).owner_id, "peer");
  assert.equal(cloudRows.find(row => row.id === retained.id).data.title, "Unsent collaborator edit");
  assert.equal(cloudRows.find(row => row.id === revoked.id).data.title, "Old shared trip");
});

test("a failed cloud write survives reconnect and is never sent as a different account", async (t) => {
  const account = currentSession.user.id;
  const id = store.getActiveTrip().id;
  const firstTitle = store.getActiveTrip().title;
  failUpdateForId = id;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  store.updateTrip({ title: "Retry this edit" });
  t.mock.timers.tick(1500);
  t.mock.timers.reset();
  await wait(20);
  assert.equal(cloudRows.find(row => row.id === id).data.title, firstTitle);
  failUpdateForId = null;

  let release;
  const held = new Promise(resolve => { release = resolve; });
  holdOwnedFetch = userId => userId === account ? held : undefined;
  setOnline(false);
  setOnline(true);
  await wait(20);
  signIn("user-2");
  await wait(20);
  release();
  holdOwnedFetch = null;
  await wait(20);
  assert.equal(store.getTripById(id), undefined);
  assert.ok(!updates.some(update => update.id === id && update.account !== account));
  assert.equal(cloudRows.find(row => row.id === id).data.title, firstTitle);

  signIn(account);
  await wait(20);
  assert.equal(store.getTripById(id).title, "Retry this edit");
  assert.equal(cloudRows.find(row => row.id === id).data.title, "Retry this edit");
});

test("reconnection refreshes remote edits and retries a new trip without recreating a deleted one", async () => {
  const account = currentSession.user.id;
  const deleted = store.getActiveTrip().id;
  store.updateTrip({ title: "Edit queued before the owner trip disappeared" });

  // Create as the network starts failing, before the browser signals offline.
  let draftId;
  const before = cloudRows.length;
  failInserts = true;
  try {
    draftId = store.createTrip({ title: "My unconfirmed new trip" });
    await wait(20);
    assert.equal(cloudRows.length, before);
  } finally {
    failInserts = false;
  }
  setOnline(false);
  cloudRows.splice(cloudRows.findIndex(row => row.id === deleted), 1);
  const remote = store.normalize({ id: "new-remote-trip", title: "Created on another device" });
  cloudRows.push({ id: remote.id, owner_id: account, data: remote });
  setOnline(true);
  await wait(20);

  assert.equal(store.getTripById(deleted), undefined);
  assert.ok(!cloudRows.some(row => row.id === deleted));
  assert.equal(store.getTripById(remote.id).title, remote.title);
  assert.equal(store.getActiveTrip().id, draftId);
  assert.equal(cloudRows.find(row => row.id === draftId)?.owner_id, account);
});

after(() => {
  signOut();
  for (const { owner_id: ownerId } of cloudRows) store.forgetAccountTripChanges(ownerId);
  cloudRows.length = 0;
  membershipRows.length = 0;
  updates.length = 0;
  storageMap.clear();
  offlineMap.clear();
  assert.equal(storageMap.size + offlineMap.size + cloudRows.length + membershipRows.length + updates.length, 0);
});
