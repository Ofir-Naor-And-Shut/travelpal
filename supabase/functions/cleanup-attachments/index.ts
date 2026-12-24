import { withSupabase } from 'npm:@supabase/server@1.10.0';
import { cleanAttachments } from '../_shared/cleanAttachments.js';

export default {
  // The scheduler has no project key. A job authorizes exactly one batch;
  // neither filenames nor Storage paths are accepted from the request.
  fetch: withSupabase({ auth: 'none' }, async (request, { supabaseAdmin }) => {
    if (request.method !== 'POST') return new Response(null, { status: 405 });
    const job = request.headers.get('x-cleanup-job');
    if (!job || !/^[a-f0-9-]{36}$/.test(job)) return new Response(null, { status: 403 });
    try {
      const { data, error } = await supabaseAdmin.rpc('consume_attachment_job', { job });
      if (error) throw error;
      if (data !== true) return new Response(null, { status: 403 });
      const removed = await cleanAttachments(supabaseAdmin);
      return Response.json({ removed });
    } catch {
      return Response.json({ error: 'Attachment cleanup pending retry' }, { status: 503 });
    }
  }),
};
