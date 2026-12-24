// The caller cannot choose the bucket or filenames. Only committed DB
// deletions enter this queue. Allow in-flight uploads to settle first.
export async function cleanAttachments(admin) {
  const queue = () => admin.from('attachment_deletions');
  const cutoff = new Date(Date.now() - 5 * 60_000).toISOString();
  const { data, error } = await queue().select('object_id')
    .lt('queued_at', cutoff).order('queued_at').limit(100);
  if (error) throw error;
  const ids = data.map(item => item.object_id);
  if (!ids.length) return 0;

  // An individual file may already have been removed via the UI. Storage's
  // bulk delete also succeeds on missing objects, making retries idempotent.
  const result = await admin.storage.from('trip-attachments').remove(ids);
  if (result.error) throw result.error;
  const ack = await queue().delete().in('object_id', ids);
  if (ack.error) throw ack.error;
  return ids.length;
}
