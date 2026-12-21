import { del, get, keys, set } from "idb-keyval";

export const attachmentCachePrefix = (userId, tripId) => `attachment:${userId}:${tripId}:`;

/**
 * An explicit, on-demand offline copy of a cloud trip — separate from the
 * per-device localStorage store, which cloud-mode trips no longer use at all.
 * Kept in IndexedDB alongside document blobs (docs.js) for the same reason:
 * it's a client-side cache, not the source of truth.
 *
 * Only written when the user taps "download"; never refreshed automatically,
 * so it's an explicit snapshot rather than a silent background mirror.
 */

// Legacy snapshots lack a verified account. Keep those bytes untouched; a
// fresh download creates an account-specific copy instead of guessing ownership.
function prefix(userId) {
  if (!userId) throw new Error("Offline trips require an account");
  return `offline-trip-v2:${userId}:`;
}
const key = (userId, tripId) => `${prefix(userId)}${tripId}`;

export async function saveTripOffline(userId, trip) {
  await set(key(userId, trip.id), trip);
}

export async function loadOfflineTrip(userId, tripId) {
  return get(key(userId, tripId));
}

export async function isTripDownloaded(userId, tripId) {
  return Boolean(await loadOfflineTrip(userId, tripId));
}

export async function removeOfflineTrip(userId, tripId) {
  await del(key(userId, tripId));
  const files = attachmentCachePrefix(userId, tripId);
  const entries = (await keys()).filter(k => typeof k === 'string' && k.startsWith(files));
  await Promise.all(entries.map(k => del(k)));
}

// Clear only this account's downloads, including trips no longer on its list.
// Leave device-only documents and unassigned legacy downloads intact.
export async function clearAccountDownloads(userId) {
  const snapshots = prefix(userId);
  const files = `attachment:${userId}:`;
  const entries = (await keys()).filter(k => typeof k === 'string' &&
    (k.startsWith(snapshots) || k.startsWith(files)));
  await Promise.all(entries.map(k => del(k)));
}

/** Every downloaded trip — the last resort when a cloud fetch fails outright. */
export async function loadAllOfflineTrips(userId) {
  const accountPrefix = prefix(userId);
  const allKeys = await keys();
  const tripKeys = allKeys.filter(
    (k) => typeof k === "string" && k.startsWith(accountPrefix),
  );
  const trips = await Promise.all(tripKeys.map((k) => get(k)));
  return trips.filter(Boolean);
}
