import { lookupFlight } from '../_shared/flights.js';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Cache-Control': 'no-store',
};

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { headers });
  if (req.method !== 'POST') return new Response(null, { status: 405, headers });
  // A project's public anon JWT is not a signed-in user.
  const authorization = req.headers.get('Authorization');
  if (!authorization || !(await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/user`, {
    headers: { authorization, apikey: Deno.env.get('SUPABASE_ANON_KEY')! },
  })).ok) return new Response(null, { status: 401, headers });
  const body = await req.json().catch(() => null);
  return Response.json(await lookupFlight(body, Deno.env.get('RAPIDAPI_KEY')), { headers });
});
