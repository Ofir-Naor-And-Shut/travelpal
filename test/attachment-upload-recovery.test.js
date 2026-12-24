import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const sql = name => readFile(new URL(`../supabase/${name}.sql`, import.meta.url), 'utf8');

test('only completed attachments are listed, and the scheduler recovers interrupted uploads', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role authenticated;
    create role anon;
    create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql as $$
      select nullif(current_setting('fixture.uid', true), '')::uuid;
    $$;
    create function auth.jwt() returns jsonb language sql as $$ select '{}'::jsonb $$;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (bucket_id text, name text, primary key (bucket_id, name));
    create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1, '/') $$;
    alter table storage.objects enable row level security;
    grant usage on schema auth, storage to authenticated;
    grant select, insert, update, delete on storage.objects to authenticated;
    create schema cron;
    create function cron.schedule(text,text,text) returns bigint language sql as $$ select 1::bigint $$;
    create schema net;
    create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer)
      returns bigint language sql as $$ select 2::bigint $$;
  `);
  await db.exec(await sql('schema'));
  const rows = async (query, ...params) => (await db.query(query, params)).rows;
  async function login(id) {
    await db.exec('reset role');
    await rows("select set_config('fixture.uid',$1,false)", id ?? '');
    await db.exec(id ? 'set role authenticated' : 'set role anon');
  }
  const owner = crypto.randomUUID(), editor = crypto.randomUUID(), unrelated = crypto.randomUUID();
  for (const id of [owner, editor, unrelated]) await rows('insert into auth.users(id) values ($1)', id);
  await login(owner);
  const [{ id: trip }] = await rows('insert into trips(owner_id) values ($1) returning id', owner);
  await rows('insert into trip_members(trip_id,user_id) values ($1,$2)', trip, editor);
  const [{ id: existing }] = await rows(`insert into trip_attachments(trip_id,slot,filename,mime_type,size_bytes)
    values ($1,'travelDocs:d','existing.pdf','application/pdf',10) returning id`, trip);
  const addObject = id => rows("insert into storage.objects values ('trip-attachments',$1) returning name", id);
  await addObject(existing);

  await db.exec('reset role');
  const migration = await sql('attachment-upload-recovery');
  await db.exec(migration);
  await db.exec(migration);
  const project = 'abcdefghijklmnopqrst';
  await rows("select set_config('travelpal.project_ref',$1,false)", project);
  await db.exec((await sql('schedule-attachments')).replace(/^create extension.*;$/gm, ''));
  const dispatch = () => rows('select travelpal_jobs.dispatch_attachments($1) as request', project);
  const begin = async () => (await rows(`select begin_attachment_upload($1,'travelDocs:d','upload.pdf',
    'application/pdf',10) as id`, trip))[0].id;
  const listing = () => rows('select id from trip_attachments order by id');
  const finish = id => rows('select id,shared from finish_attachment_upload($1)', id);
  const queue = () => rows('select object_id from attachment_deletions');

  await login(owner);
  assert.deepEqual(await listing(), [{ id: existing }]);
  assert.deepEqual(await rows("select name from storage.objects where bucket_id='trip-attachments'"), [{ name: existing }]);
  await assert.rejects(rows(`insert into trip_attachments(trip_id,slot,filename,mime_type,size_bytes)
    values ($1,'travelDocs:d','upload.pdf','application/pdf',10)`, trip), /permission denied/);
  await login(editor);
  await rows("update trip_members set status='accepted' where trip_id=$1", trip);
  const complete = await begin(), recover = await begin(), expired = await begin(), active = await begin();
  assert.deepEqual(await listing(), []);
  assert.deepEqual(await finish(complete), []);
  assert.deepEqual(await rows('update trip_attachments set shared=true where id=$1 returning id', recover), []);
  assert.deepEqual(await addObject(complete), [{ name: complete }]);
  assert.deepEqual(await addObject(recover), [{ name: recover }]);
  assert.deepEqual(await listing(), []);
  assert.deepEqual(await finish(complete), [{ id: complete, shared: false }]);
  assert.deepEqual(await finish(complete), [{ id: complete, shared: false }]);

  await login(owner);
  assert.deepEqual(await finish(recover), []);
  assert.deepEqual(await listing(), [{ id: existing }]);
  assert.deepEqual(await rows('select name from storage.objects where name=$1', recover), []);
  await assert.rejects(addObject(active), /row-level security/);
  await login(unrelated);
  await assert.rejects(begin(), /membership required/);
  await assert.rejects(rows('select reconcile_attachment_uploads()'), /permission denied/);
  await login(null);
  await assert.rejects(begin(), /permission denied/);

  await db.exec('reset role');
  await rows("update trip_attachments set created_at=now() - interval '2 hours' where id in ($1,$2)", expired, recover);
  assert.deepEqual(await queue(), []);
  assert.deepEqual(await dispatch(), [{ request: null }]);
  assert.deepEqual(await queue(), [{ object_id: expired }]);
  assert.deepEqual(await rows('select id from trip_attachments where upload_pending'), [{ id: active }]);
  await db.exec("update attachment_deletions set queued_at=now() - interval '6 minutes'");
  assert.deepEqual(await dispatch(), [{ request: 2 }]);

  await login(editor);
  assert.deepEqual(new Set((await listing()).map(row => row.id)), new Set([complete, recover]));
  assert.deepEqual(await finish(recover), [{ id: recover, shared: false }]);
  await assert.rejects(addObject(expired), /row-level security/);
  await rows('update trip_attachments set shared=true where id=$1', recover);
  await login(owner);
  assert.deepEqual(await rows('select name from storage.objects where name=$1', recover), [{ name: recover }]);

  // An editor can leave after Storage commits but before the browser finishes.
  await login(editor);
  await addObject(active);
  await rows('delete from trip_members where trip_id=$1 and user_id=$2', trip, editor);
  assert.deepEqual(await finish(active), []);
  await db.exec('reset role');
  await dispatch();
  assert.deepEqual(await rows('select id from trip_attachments where id=$1', active), []);
  assert.deepEqual(await rows('select object_id from attachment_deletions where object_id=$1', active), [{ object_id: active }]);
});
