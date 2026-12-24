import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

test('scheduled attachment cleanup dispatches only due work and authorizes one worker invocation', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  // Simulate the scheduling/HTTP extension boundaries. Use the actual SQL for
  // dispatch, job expiry and consumption, and the same queue shape as staging.
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create table public.attachment_deletions (object_id uuid primary key, queued_at timestamptz not null default now());
    create function public.reconcile_attachment_uploads() returns void language sql as $$ select $$;
    create schema cron;
    create function cron.schedule(text,text,text) returns bigint language sql as $$ select 1::bigint $$;
    create schema net;
    create table net.requests (id bigint generated always as identity, url text, headers jsonb);
    create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int)
      returns bigint language sql as $$ insert into net.requests(url, headers) values ($1,$2) returning id $$;
    set travelpal.project_ref = 'syntheticprojectaaaa';
  `);
  const schedule = await readFile(new URL('../supabase/schedule-attachments.sql', import.meta.url), 'utf8');
  await db.exec(schedule.replace(/^create extension if not exists pg_(?:cron|net);$/gm, ''));
  const dispatch = async () => (await db.query("select travelpal_jobs.dispatch_attachments('syntheticprojectaaaa') as id")).rows[0].id;
  assert.equal(await dispatch(), null);
  await db.exec('insert into public.attachment_deletions (object_id) values (gen_random_uuid())');
  assert.equal(await dispatch(), null);
  await db.exec("update public.attachment_deletions set queued_at = now() - interval '6 minutes'");
  const request = await dispatch();
  const [{ url, headers }] = (await db.query('select url, headers from net.requests where id = $1', [request])).rows;
  assert.equal(url, 'https://syntheticprojectaaaa.supabase.co/functions/v1/cleanup-attachments');
  const job = headers['x-cleanup-job'];
  await db.exec('set role service_role');
  const consume = async id => (await db.query('select public.consume_attachment_job($1) as ok', [id])).rows[0].ok;
  assert.equal(await consume(job), true);
  assert.equal(await consume(job), false);
  await db.exec('reset role');
  const { rows: [{ id: expired }] } = await db.query(`insert into travelpal_jobs.attachment_runs (expires_at)
    values (now() - interval '1 second') returning id`);
  await db.exec('set role service_role');
  assert.equal(await consume(expired), false);
});
