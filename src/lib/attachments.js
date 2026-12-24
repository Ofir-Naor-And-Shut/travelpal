import { del, get, set } from 'idb-keyval';
import { supabase } from './supabase.js';
import { getSession } from './auth.js';
import { attachmentCachePrefix } from './offlineCache.js';
import { getTripById } from './store.js';

const bucket = () => supabase.storage.from('trip-attachments');
const table = () => supabase.from('trip_attachments');
const cacheKey = doc => attachmentCachePrefix(doc.uploader_id, doc.trip_id) + doc.id;
const formats = {
  'application/pdf': [37, 80, 68, 70, 45],
  'image/jpeg': [255, 216, 255],
  'image/png': [137, 80, 78, 71, 13, 10, 26, 10],
};
export const attachmentTypes = Object.keys(formats).join(',');

export async function validAttachment(file) {
  const signature = formats[file.type];
  if (!Array.isArray(signature) || !file.size || file.name.length > 255) return false;
  const bytes = new Uint8Array(await file.slice(0, signature.length).arrayBuffer());
  return signature.every((value, i) => bytes[i] === value);
}

function requireAccount(account) {
  if (!account || getSession()?.user.id !== account) throw new Error('Account changed');
}

function descriptor(row) {
  return { ...row, attachment: true, name: row.filename, size: row.size_bytes, type: row.mime_type };
}

export async function listAttachments(tripId) {
  const { data, error } = await table().select('*').eq('trip_id', tripId).order('created_at');
  if (error) throw error;
  return data.map(descriptor);
}

export async function uploadAttachment(account, tripId, slot, file) {
  requireAccount(account);
  const { data: id, error: registrationError } = await supabase.rpc('begin_attachment_upload', {
    trip: tripId, slot, filename: file.name, mime_type: file.type, size_bytes: file.size,
  });
  if (registrationError) throw registrationError;
  requireAccount(account);
  const upload = await bucket().upload(id, file, { contentType: file.type }).catch(error => ({ error }));
  requireAccount(account);
  // A lost Storage response can still mean the bytes arrived. Finalization
  // checks Storage on the server; the scheduler handles abandoned attempts.
  const { data, error } = await supabase.rpc('finish_attachment_upload', { attachment_id: id }).single();
  if (error) throw upload.error ?? error;
  requireAccount(account);
  return descriptor(data);
}

export async function changeSharing(doc, shared) {
  requireAccount(doc.uploader_id);
  const { data, error } = await table().update({ shared }).eq('id', doc.id).select().single();
  if (error) throw error;
  return descriptor(data);
}

export async function removeAttachment(doc) {
  requireAccount(doc.uploader_id);
  // Storage checks the metadata row for authorization; delete the bytes first.
  const { error } = await bucket().remove([doc.id]);
  if (error) throw error;
  await del(cacheKey(doc));
  requireAccount(doc.uploader_id);
  await table().delete().eq('id', doc.id).select('id').single().throwOnError();
}

export async function attachmentUrl(doc) {
  const account = getSession()?.user.id;
  requireAccount(account);
  if (!getTripById(doc.trip_id)) throw new Error('Trip no longer available');
  // Other people's files always require a fresh authorized download, even
  // if the editor has previously previewed this file on the same device.
  const own = account === doc.uploader_id;
  let blob = own && await get(cacheKey(doc)).catch(() => null);
  if (!blob) {
    const { data, error } = await bucket().download(doc.id, undefined, { cache: 'no-store' });
    if (error) throw error;
    blob = data;
    requireAccount(account);
    if (!getTripById(doc.trip_id)) throw new Error('Trip no longer available');
    if (own) {
      await set(cacheKey(doc), blob).catch(() => {});
      // Reconciliation can clear the trip while the IndexedDB write is open.
      if (getSession()?.user.id === account && !getTripById(doc.trip_id)) {
        await del(cacheKey(doc)).catch(() => {});
      }
    }
  }
  requireAccount(account);
  if (!getTripById(doc.trip_id)) throw new Error('Trip no longer available');
  return URL.createObjectURL(blob);
}

// Only the editor's render model joins these rows. The serializable trip,
// exports and shared JSON never receive private filenames or attachment IDs.
export function withAttachments(trip, attachments) {
  if (!attachments.length) return trip;
  const slots = new Map();
  for (const doc of attachments) {
    if (!slots.has(doc.slot)) slots.set(doc.slot, []);
    slots.get(doc.slot).push(doc);
  }
  function add(list, slot) {
    const extra = slots.get(slot);
    slots.delete(slot);
    return extra ? [...(list ?? []), ...extra] : list;
  }
  const attach = (item, slot) => ({ ...item, documents: add(item.documents, slot) });
  const stop = d => ({ ...d,
    travelDocs: add(d.travelDocs, `travelDocs:${d.id}`),
    sleepingDocs: add(d.sleepingDocs, `sleepingDocs:${d.id}`),
    transportOut: d.transportOut.map(s => attach(s, `segment:${s.id}`)),
  });
  const destinations = trip.destinations.map(stop);
  const origin = trip.origin && stop(trip.origin);
  const days = { ...trip.days };
  for (const d of destinations) {
    for (let i = 0; i < d.nights; i++) {
      const key = `${d.id}:${i}`;
      const day = days[key];
      if (!day) continue;
      days[key] = { ...day,
        accommodation: day.accommodation && attach(day.accommodation, `night:${key}`),
        reservations: day.reservations.map(r => attach(r, `reservation:${r.id}`)),
      };
    }
  }
  const generalExpenses = trip.generalExpenses.map(e => attach(e, `expense:${e.id}`));
  // Removing a reservation or stop must not silently strand its private files.
  return { ...trip, destinations, origin, days, generalExpenses, unfiled: [...slots.values()].flat() };
}
