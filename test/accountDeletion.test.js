import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { cleanAttachments } from '../supabase/functions/_shared/cleanAttachments.js';

test('authenticated deletion is self-only, atomic, retryable and preserves shared files on surviving trips', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create table auth.sessions (id uuid primary key default gen_random_uuid(),
      user_id uuid references auth.users on delete cascade);
    create function auth.uid() returns uuid language sql as $$
      select nullif(current_setting('fixture.uid', true), '')::uuid;
    $$;
    create function auth.jwt() returns jsonb language sql as $$
      select jsonb_build_object('app_metadata', jsonb_build_object('role', current_setting('fixture.app_role', true)),
        'session_id', nullif(current_setting('fixture.session_id', true), ''));
    $$;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean,
      file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (bucket_id text, name text,
      owner uuid references auth.users, owner_id text);
    create function storage.foldername(text) returns text[] language sql as $$
      select string_to_array($1, '/');
    $$;
    alter table storage.objects enable row level security;
    grant usage on schema auth, storage to authenticated;
    grant select, insert, update, delete on storage.objects to authenticated;
  `);
  const load = path => readFile(new URL(`../supabase/${path}`, import.meta.url), 'utf8');
  await db.exec(await load('schema.sql'));
  await db.exec(await load('attachment-upload-recovery.sql'));
  await db.exec(await load('account-deletion.sql'));
  await db.exec(await load('account-deletion.sql'));

  const rows = async (sql, ...args) => (await db.query(sql, args)).rows;
  const [leaving, owner, peer, ownedTrip, sharedTrip, privateFile, sharedFile, peerFile, ownedFile, orphanFile, oldSharedFile, oldSharedTrip] =
    Array.from({ length: 12 }, () => crypto.randomUUID());
  const legacyOwned = `${peer}/${ownedTrip}/cover`;
  const legacyRetained = `${leaving}/${sharedTrip}/cover`;
  const legacyOrphan = `${leaving}/${crypto.randomUUID()}/old`;
  const email = `${leaving}@example.invalid`;
  for (const id of [leaving, owner, peer]) await rows('insert into auth.users values ($1,$2)', id, `${id}@example.invalid`);
  const sessions = await rows('insert into auth.sessions (user_id) values ($1),($2) returning id,user_id', leaving, owner);
  await rows('insert into public.trips (id, owner_id) values ($1,$2),($3,$4)', ownedTrip, leaving, sharedTrip, owner);
  await rows(`insert into public.trip_members (trip_id,user_id,invited_by,status) values
    ($1,$2,$3,'accepted'),($1,$4,$2,'accepted'),($5,$4,$2,'accepted')`, sharedTrip, leaving, owner, peer, ownedTrip);
  await rows(`insert into public.pending_trip_invites (trip_id,email,invited_by) values
    ($1,upper($2),$3),($1,'another@example.invalid',$4),($5,'owned@example.invalid',$4)`, sharedTrip, email, owner, leaving, ownedTrip);
  const [{ token }] = await rows('insert into public.trip_share_links (trip_id, created_by) values ($1,$2) returning token', sharedTrip, leaving);
  await rows('insert into public.trip_share_links (trip_id, created_by) values ($1,$2)', ownedTrip, leaving);

  for (const [file, trip, uploader, shared] of [
    [privateFile, sharedTrip, leaving, false], [sharedFile, sharedTrip, leaving, true],
    [peerFile, sharedTrip, peer, false], [ownedFile, ownedTrip, peer, true],
  ]) {
    await rows(`insert into public.trip_attachments (id,trip_id,uploader_id,slot,filename,mime_type,size_bytes,shared)
      values ($1,$2,$3,'travel:x','fixture.pdf','application/pdf',40,$4)`, file, trip, uploader, shared);
    await rows(`insert into storage.objects values ('trip-attachments',$1,$2,$2::uuid::text)`, file, uploader);
  }
  // Model an editor who left before departure handling was added.
  await rows('insert into public.trips (id, owner_id) values ($1,$2)', oldSharedTrip, owner);
  await rows(`insert into public.trip_attachments (id,trip_id,uploader_id,slot,filename,mime_type,size_bytes,shared)
    values ($1,$2,$3,'travel:x','fixture.pdf','application/pdf',40,true)`, oldSharedFile, oldSharedTrip, owner);
  await rows('update public.trip_attachments set uploader_id=$1 where id=$2', leaving, oldSharedFile);
  await rows(`insert into storage.objects values
    ('trip-attachments',$1,$2,$2::uuid::text), ('trip-documents',$3,$2,$2::uuid::text),
    ('trip-documents',$4,$2,$2::uuid::text), ('trip-documents',$5,$6,$6::uuid::text),
    ('unrelated','rollback-fixture',$2,$2::uuid::text)`, orphanFile, leaving, legacyRetained, legacyOrphan, legacyOwned, peer);

  const actAs = async (role, id = '', session = sessions.find(item => item.user_id === id)?.id ?? '') => {
    await db.exec('reset role');
    await rows("select set_config('fixture.uid', $1, false)", id);
    await rows("select set_config('fixture.session_id', $1, false)", session);
    await db.exec(`set role ${role}`);
  };
  const erase = id => rows('select public.delete_my_account($1) as deleted', id);
  await actAs('anon');
  await assert.rejects(erase(leaving), { code: '42501' });
  await actAs('authenticated', owner);
  await assert.rejects(erase(leaving), { code: '42501' });
  await actAs('authenticated', leaving, '');
  await assert.rejects(erase(leaving), { code: '42501' });
  await actAs('authenticated', leaving);
  const [{ id: pendingFile }] = await rows(`select public.begin_attachment_upload(
    $1, 'travel:x', 'pending.pdf', 'application/pdf', 40) as id`, sharedTrip);
  await rows(`insert into storage.objects values ('trip-attachments',$1,$2,$2::uuid::text)`, pendingFile, leaving);
  await rows('update storage.objects set owner_id = $1 where name = $2', leaving, legacyRetained);
  await assert.rejects(erase(leaving), { code: '23503' });
  await db.exec('reset role');
  assert.equal((await rows('select id from auth.users')).length, 3);
  assert.equal((await rows('select id from public.trips')).length, 3);
  assert.deepEqual(await rows('select * from public.attachment_deletions'), []);
  assert.deepEqual(await rows('select uploader_id from public.trip_attachments where id=$1', sharedFile), [{ uploader_id: leaving }]);
  await rows("delete from storage.objects where bucket_id = 'unrelated'");

  await actAs('authenticated', leaving);
  assert.deepEqual(await erase(leaving), [{ deleted: true }]);
  assert.deepEqual(await erase(leaving), [{ deleted: true }]);
  await rows("select set_config('fixture.app_role', 'admin', false)");
  assert.deepEqual(await rows('select id from public.trips'), []); // old admin JWT no longer works
  await db.exec('reset role');
  assert.deepEqual(await rows('select user_id from auth.sessions'), [{ user_id: owner }]);
  assert.deepEqual(new Set((await rows('select id from public.trips')).map(r => r.id)), new Set([sharedTrip, oldSharedTrip]));
  assert.deepEqual(await rows('select user_id,invited_by from public.trip_members'), [{ user_id: peer, invited_by: null }]);
  assert.deepEqual(await rows('select email,invited_by from public.pending_trip_invites'), [{ email: 'another@example.invalid', invited_by: null }]);
  assert.deepEqual(await rows('select token,created_by from public.trip_share_links'), [{ token, created_by: null }]);
  assert.deepEqual(new Set((await rows('select id from public.trip_attachments where shared and uploader_id=$1', owner)).map(r => r.id)),
    new Set([sharedFile, oldSharedFile]));
  assert.deepEqual(await rows('select id from public.trip_attachments where not shared'), [{ id: peerFile }]);
  assert.deepEqual(await rows('select owner_id from storage.objects where name=$1', legacyRetained), [{ owner_id: null }]);
  assert.deepEqual(await rows('select owner_id from storage.objects where name=$1', sharedFile), [{ owner_id: null }]);
  assert.deepEqual(new Set((await rows('select object_id from public.attachment_deletions where legacy_path is null')).map(r => r.object_id)),
    new Set([privateFile, ownedFile, orphanFile, pendingFile]));
  assert.deepEqual(new Set((await rows('select legacy_path from public.attachment_deletions where legacy_path is not null')).map(r => r.legacy_path)),
    new Set([legacyOwned, legacyOrphan]));
  await actAs('authenticated', owner);
  assert.deepEqual(new Set((await rows('select name from storage.objects')).map(r => r.name)), new Set([sharedFile, legacyRetained]));
});

test('queue retries the failed bucket and a lost acknowledgment without dropping jobs', async () => {
  const jobs = [{ object_id: 'current' }, { object_id: 'legacy', legacy_path: 'actor/trip/cover' }];
  let failAck = true;
  let failLegacy = true;
  const removed = [];
  const admin = {
    from: () => ({
      select: () => ({ lt: () => ({ order: () => ({ limit: () => ({ data: [...jobs] }) }) }) }),
      delete: () => ({ in: (_, ids) => {
        if (ids.includes('current') && failAck) return { error: new Error('ack failed') };
        for (const id of ids) jobs.splice(jobs.findIndex(item => item.object_id === id), 1);
        return {};
      } }),
    }),
    storage: { from: bucket => ({ remove: paths => {
      if (bucket === 'trip-documents' && failLegacy) return { error: new Error('storage failed') };
      removed.push([bucket, paths]);
      return {};
    } }) },
  };
  await assert.rejects(cleanAttachments(admin), /ack failed/);
  assert.equal(jobs.length, 2);
  failAck = false;
  await assert.rejects(cleanAttachments(admin), /storage failed/);
  assert.deepEqual(jobs.map(item => item.object_id), ['legacy']);
  failLegacy = false;
  assert.equal(await cleanAttachments(admin), 1);
  assert.deepEqual(jobs, []);
  assert.deepEqual(removed, [
    ['trip-attachments', ['current']], ['trip-attachments', ['current']],
    ['trip-documents', ['actor/trip/cover']],
  ]);
});
