import { withSupabase } from 'npm:@supabase/server@1.10.0';
import { cleanAttachments } from '../_shared/cleanAttachments.js';

export default {
  fetch: withSupabase({ auth: 'secret:cron' }, async (request, { supabaseAdmin }) => {
    if (request.method !== 'POST') return new Response(null, { status: 405 });
    try {
      const removed = await cleanAttachments(supabaseAdmin);
      return Response.json({ removed });
    } catch {
      return Response.json({ error: 'Attachment cleanup pending retry' }, { status: 503 });
    }
  }),
};
