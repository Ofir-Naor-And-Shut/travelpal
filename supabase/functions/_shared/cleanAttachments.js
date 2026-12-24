// The caller cannot choose the bucket or filenames. Only committed DB
// deletions enter this queue. Allow in-flight uploads to settle first.
export async function cleanAttachments(admin) {
  const queue = () => admin.from('attachment_deletions');
  const cutoff = new Date(Date.now() - 5 * 60_000).toISOString();
  // Selecting all queue columns also works before the account-deletion migration.
  const { data, error } = await queue().select('*')
    .lt('queued_at', cutoff).order('queued_at').limit(100);
  if (error) throw error;
  const batches = [
    ['trip-attachments', data.filter(item => !item.legacy_path)],
    ['trip-documents', data.filter(item => item.legacy_path)],
  ];
  const results = await Promise.allSettled(batches.map(async ([bucket, items]) => {
    if (!items.length) return;
    // Missing objects are safe to remove again, including after a failed ack.
    const result = await admin.storage.from(bucket).remove(items.map(item => item.legacy_path ?? item.object_id));
    if (result.error) throw result.error;
    const ack = await queue().delete().in('object_id', items.map(item => item.object_id));
    if (ack.error) throw ack.error;
  }));
  const failure = results.find(result => result.status === 'rejected');
  if (failure) throw failure.reason;
  return data.length;
}
