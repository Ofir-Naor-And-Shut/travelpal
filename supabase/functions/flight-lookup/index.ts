import { lookupFlight } from '../_shared/flights.js';
import { checkUsage } from '../_shared/usage.js';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Cache-Control': 'no-store',
};

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers });
  if (req.method !== 'POST') return new Response(null, { status: 405, headers });
  const body = await req.json().catch(() => null);
  const result = await lookupFlight(body, Deno.env.get('RAPIDAPI_KEY'), () =>
    checkUsage(req, 'flight', headers, Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!));
  return result instanceof Response ? result : Response.json(result, { headers });
});
