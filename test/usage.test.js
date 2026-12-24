import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { lookupFlight } from '../supabase/functions/_shared/flights.js';
import { checkUsage } from '../supabase/functions/_shared/usage.js';
import { isDailyLimit } from '../src/lib/usage.js';

test('allowances follow the account, day and current plan, including expiry and deletion', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create role authenticated; create role anon; create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select current_setting('fixture.uid')::uuid $$;`);
  const schema = await readFile(new URL('../supabase/usage-limits.sql', import.meta.url), 'utf8');
  await db.exec(schema);
  const [free, plus] = [crypto.randomUUID(), crypto.randomUUID()];
  await db.query('insert into auth.users values ($1),($2)', [free, plus]);
  await db.query("insert into travelpal_usage.entitlements values ($1,'plus',now()+interval '1 day')", [plus]);
  for (const [account, limit] of [[free, 30], [plus, 100]]) {
    await login(account);
    const { rows: [{ plans }] } = await db.query('select public.my_plan_comparison() as plans');
    assert.equal(plans.current.name, account === free ? 'free' : 'plus');
    assert.equal(plans.current.ai_requests, limit);
    assert.equal(plans.plus.ai_requests, 100);
    const { rows } = await db.query(`select count(*) filter (where public.reserve_daily_usage('ai'))::int as allowed
      from generate_series(1, $1::int)`, [limit + 1]);
    assert.equal(rows[0].allowed, limit);
    assert.equal(await reserve('ai'), false);
    await db.exec('reset role');
  }
  await db.query('delete from auth.users where id in ($1,$2)', [free, plus]);
  const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];
  await db.query('insert into auth.users values ($1),($2)', [a,b]);
  await db.exec("update travelpal_usage.plans set ai_requests=2, invite_emails=0 where name='free'");
  await db.exec(schema);
  async function login(id) {
    await db.query("select set_config('fixture.uid',$1,false)", [id]);
    await db.exec('set role authenticated');
  }
  async function reserve(feature) {
    return (await db.query('select public.reserve_daily_usage($1) as allowed', [feature])).rows[0].allowed;
  }
  await login(a);
  assert.deepEqual(await Promise.all([reserve('ai'), reserve('ai'), reserve('ai')]), [true,true,false]);
  assert.equal(await reserve('flight'), true);
  assert.equal(await reserve('invite'), false);
  await login(b);
  assert.equal(await reserve('ai'), true);
  await db.exec(`reset role; insert into travelpal_usage.plans (name,ai_requests,flight_lookups,invite_emails) values ('paid-test',3,50,50)`);
  await db.query("insert into travelpal_usage.entitlements values ($1,'paid-test',now()+interval '1 day')", [a]);
  await login(a);
  assert.equal(await reserve('ai'), true);
  assert.equal(await reserve('ai'), false);
  await db.exec(`reset role; update travelpal_usage.entitlements set expires_at=now()-interval '1 day'`);
  await login(a);
  assert.equal(await reserve('invite'), false);
  assert.equal((await db.query('select public.my_plan_comparison() as plans')).rows[0].plans.current.name, 'free');
  await db.exec('reset role; update travelpal_usage.counters set usage_day=usage_day-1');
  await login(a);
  assert.equal(await reserve('ai'), true);
  await db.exec('reset role');
  await db.query('delete from auth.users where id=$1', [a]);
  assert.deepEqual((await db.query('select account from travelpal_usage.counters')).rows, [{account:b}]);
  assert.equal((await db.query('select * from travelpal_usage.entitlements')).rows.length, 0);
});

test('invalid and over-limit flight lookups never reach the provider; a quota outage stops billing', async t => {
  const url = 'https://fixture.invalid';
  const req = new Request(url, { headers: { authorization: 'fixture' } });
  let quota = false;
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (path, opts) => {
    calls.push(path);
    if (path === `${url}/auth/v1/user`) return Response.json({ id: 'test' });
    if (path === `${url}/rest/v1/rpc/reserve_daily_usage`) {
      assert.deepEqual(JSON.parse(opts.body), { feature_name: 'flight' });
      return Response.json(quota);
    }
    return new Response(null, {status:204});
  });
  const check = () => checkUsage(req, 'flight', {}, url, 'fixture');
  const flight = { number: 'BA117', date: new Date().toISOString().slice(0,10) };
  assert.equal((await lookupFlight({}, 'test', check)).error, 'invalid');
  assert.equal(calls.length,0);
  const denied = await lookupFlight(flight, 'test', check);
  assert.equal(await isDailyLimit({ context: denied }), true);
  assert.equal(await isDailyLimit({ context: Response.json({ code: 'rate_limited' }, {status:429}) }), false);
  quota = null;
  assert.equal((await lookupFlight(flight, 'test', check)).status,503);
  assert.ok(calls.every(path => path.startsWith(url)));
  quota = true;
  assert.deepEqual(await lookupFlight(flight, 'test', check), { options: [] });
  assert.equal(calls.filter(path => !path.startsWith(url)).length,1);
});
