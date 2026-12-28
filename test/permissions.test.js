import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { cleanAttachments } from '../supabase/functions/_shared/cleanAttachments.js';

// Only the Supabase-owned interfaces are stand-ins. Postgres executes the
// actual TravelPal schema, grants, triggers, policies and sharing functions.
const platform = `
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
  create table storage.objects (bucket_id text, name text);
  create function storage.foldername(text) returns text[] language sql as $$
    select string_to_array($1, '/');
  $$;
  alter table storage.objects enable row level security;
  grant usage on schema auth, storage to authenticated;
  grant select, insert, update, delete on storage.objects to authenticated;
`;

test('only the first Free activation can be undone for 15 minutes, preserving trip edits and membership', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(platform);
  for (const file of ['schema', 'usage-limits', 'planning-slots']) {
    await db.exec(await readFile(new URL(`../supabase/${file}.sql`, import.meta.url), 'utf8'));
  }
  const run = async (sql, ...params) => (await db.query(sql, params)).rows[0];
  const [owner, editor, secondEditor, shared, personal] = Array.from({length:5}, () => crypto.randomUUID());
  await run('insert into auth.users(id) values ($1),($2),($3)',owner,editor,secondEditor);
  await run('insert into trips(id,owner_id) values ($1,$2),($3,$4)',shared,owner,personal,editor);
  await run("insert into trip_members(trip_id,user_id,status) values ($1,$2,'accepted'),($1,$3,'accepted')",shared,editor,secondEditor);
  async function login(id) {
    await run("select set_config('fixture.uid',$1,false)",id);
    await db.exec('set role authenticated');
  }
  const activate = async id => (await run('select * from activate_planning_trip($1)',id)).result;
  const undo = async id => (await run('select undo_first_planning_trip($1) as ok',id)).ok;
  const until = async id => (await run('select planning_undo_until($1) as deadline',id)).deadline;
  await login(editor);
  assert.equal(await activate(shared),'active');
  const expires = await until(shared);
  assert.ok(Math.abs(expires.getTime() - Date.now() - 15*60000) < 5000);
  await run(`update trips set data='{"title":"Saved edit"}' where id=$1`,shared);
  await login(owner);
  assert.equal(await undo(shared),false);
  await login(editor);
  assert.equal(await activate(shared),'active');
  assert.deepEqual(await until(shared),expires);
  assert.equal(await undo(personal),false);
  assert.equal(await undo(shared),true);
  assert.equal(await undo(shared),false);
  assert.deepEqual(await run('select data from trips where id=$1',shared),{data:{title:'Saved edit'}});
  assert.equal(await activate(personal),'active');
  assert.equal(await until(personal),null);
  assert.equal(await undo(personal),false);
  assert.equal((await run('select * from activate_planning_trip($1,$2)',shared,personal)).result,'cooldown');
  await login(secondEditor);
  assert.equal(await activate(shared),'active');
  await db.exec('reset role');
  await run('update travelpal_usage.first_activation set undo_until = now() where account=$1',secondEditor);
  await login(secondEditor);
  assert.equal(await until(shared),null);
  assert.equal(await undo(shared),false);
});

test('a Plus owner cannot reset a Free editor’s personal planning clock', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(platform);
  for (const file of ['schema', 'usage-limits', 'planning-slots']) {
    await db.exec(await readFile(new URL(`../supabase/${file}.sql`, import.meta.url), 'utf8'));
  }
  const rows = async (sql, ...params) => (await db.query(sql, params)).rows;
  const [owner, editor, first, second, personal] = Array.from({length:5}, () => crypto.randomUUID());
  await rows('insert into auth.users(id) values ($1),($2)',owner,editor);
  await rows("insert into travelpal_usage.entitlements values ($1,'plus',now()+interval '1 year')",owner);
  await rows('insert into trips(id,owner_id) values ($1,$2),($3,$2),($4,$5)',first,owner,second,personal,editor);
  await rows("insert into trip_members(trip_id,user_id,status) values ($1,$2,'accepted'),($3,$2,'accepted')",first,editor,second);
  async function login(id) {
    await rows("select set_config('fixture.uid',$1,false)", id);
    await db.exec('set role authenticated');
  }
  const activate = async (id, previous = null) => (await rows('select * from activate_planning_trip($1,$2)',id,previous))[0];
  await login(owner);
  assert.equal((await activate(first)).result, 'active');
  assert.equal((await rows('select planning_undo_until($1) as deadline',first))[0].deadline,null);
  assert.equal((await activate(second)).result, 'active');
  await login(editor);
  const initial = await activate(first);
  assert.equal(initial.result,'active');
  assert.ok(Math.abs(initial.next_switch_at.getTime() - Date.now() - 30*86400000) < 5000);
  await login(owner);
  await rows(`update trips set data='{"endDate":"2020-01-01","archived":true}' where id=$1`, first);
  await rows(`update trips set data='{"endDate":"2090-01-01","archived":false}' where id=$1`, first);
  await login(editor);
  assert.deepEqual(await activate(first), initial);
  assert.equal((await activate(second)).result,'selection_required');
  assert.equal((await activate(second,first)).result,'cooldown');
  await login(owner);
  await rows('delete from trip_members where trip_id=$1 and user_id=$2',first,editor);
  await login(editor);
  assert.equal((await activate(first)).result,'unavailable');
  const [{ state }] = await rows('select my_planning_state() as state');
  assert.deepEqual(state.active_ids, []);
  assert.equal(state.replace_id, first);
  assert.equal(state.switch_at, null);
  assert.deepEqual(await rows('update trips set data=data where id=$1 returning id',first), []);
  // Losing the reserved trip frees the slot immediately.
  assert.equal((await activate(personal,first)).result,'active');
  await login(owner);
  await rows('delete from trips where id=$1',first);
  await login(editor);
  assert.equal((await activate(second,first)).result,'selection_required');
  await db.exec('reset role');
  await rows("update travelpal_usage.planning_slots set switch_at=now()-interval '1 second' where account=$1",editor);
  await login(editor);
  assert.equal((await activate(second,personal)).result,'active');
  assert.equal((await activate(personal,second)).result,'cooldown');
  assert.deepEqual(await rows('update trips set data=data returning id'), [{id:second}]);
});

test('unmetered inserts, atomic planning creation, owner upserts and Plus downgrade selection', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(platform);
  const apply = async file => db.exec(await readFile(new URL(`../supabase/${file}.sql`, import.meta.url), 'utf8'));
  for (const file of ['schema', 'usage-limits', 'planning-slots']) await apply(file);
  const rows = async (sql, ...params) => (await db.query(sql, params)).rows;
  const [owner, demo, first, second] = Array.from({length:4}, () => crypto.randomUUID());
  await rows('insert into auth.users(id) values ($1)', owner);
  await rows("select set_config('fixture.uid',$1,false)", owner);
  await db.exec('set role authenticated');
  const state = async () => (await rows('select my_planning_state() as state'))[0].state;
  const create = async (id, replace = null) => (await rows('select * from create_planning_trip($1,$2)',
    {id, title:'Original'}, replace))[0];
  const upsert = id => rows(`insert into trips(id,owner_id,data) values ($1,$2,$3)
    on conflict(id) do update set data=excluded.data,owner_id=excluded.owner_id returning id`,
    id, owner, {id, title:'Saved', demo:true});
  const edit = () => rows('update trips set data=data returning id');
  await upsert(demo);
  assert.deepEqual(await state(), {plan:'free', capacity:1, active_ids:[], switch_at:null,
    undo_until:null, replace_id:null, needs_selection:false, expires_at:null});
  assert.deepEqual(await edit(), []);
  await assert.rejects(upsert(demo), {code:'42501'});
  const initial = await create(first);
  assert.equal(initial.result,'active');
  const active = await state();
  assert.deepEqual(active.active_ids,[first]);
  assert.equal(Date.parse(active.switch_at),initial.next_switch_at.getTime());
  assert.ok(Date.parse(active.undo_until) > Date.now());
  assert.deepEqual(await upsert(first),[{id:first}]);
  assert.equal((await create(first)).result,'unavailable');
  assert.equal((await create(second)).result,'selection_required');
  assert.deepEqual(await create(second,first), {...initial, result:'cooldown'});
  assert.deepEqual(await rows('select id from trips where id=$1',second),[]);
  assert.deepEqual(await state(),active);

  await db.exec('reset role');
  await apply('planning-slots');
  assert.deepEqual(await state(),active);
  await rows("insert into travelpal_usage.entitlements values ($1,'plus',now()+interval '1 day')",owner);
  await db.exec('set role authenticated');
  assert.deepEqual(await create(second),{result:'active', next_switch_at:null});
  assert.deepEqual((await state()).active_ids,[first,second]);
  assert.equal((await state()).capacity,100);
  assert.ok(Date.parse((await state()).expires_at) > Date.now());
  assert.equal((await edit()).length,2);
  await db.exec('reset role');
  await rows('update travelpal_usage.entitlements set expires_at=now() where account=$1',owner);
  await db.exec('set role authenticated');
  assert.deepEqual(await state(),{plan:'free', capacity:1, active_ids:[], switch_at:null,
    undo_until:null, replace_id:null, needs_selection:true, expires_at:null});
  assert.deepEqual(await edit(),[]);
  const activate = async (id, replace = null) => (await rows('select * from activate_planning_trip($1,$2)',id,replace))[0];
  assert.equal((await activate(second)).result,'active');
  assert.equal((await activate(first,second)).result,'cooldown');
  assert.deepEqual(await edit(),[{id:second}]);
  assert.equal((await state()).undo_until,null);
  assert.equal((await rows('select id from trips')).length,3);
  assert.deepEqual(await rows('select data from trips where id=$1',first),[{data:{id:first,title:'Saved',demo:true}}]);
});

test('deleting the activated own trip frees the Free slot immediately', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(platform);
  for (const file of ['schema', 'usage-limits', 'planning-slots']) {
    await db.exec(await readFile(new URL(`../supabase/${file}.sql`, import.meta.url), 'utf8'));
  }
  const rows = async (sql, ...params) => (await db.query(sql, params)).rows;
  const user = crypto.randomUUID(), first = crypto.randomUUID(), second = crypto.randomUUID();
  await rows('insert into auth.users(id) values ($1)',user);
  await rows('insert into trips(id,owner_id) values ($1,$2),($3,$2)',first,user,second);
  await rows("select set_config('fixture.uid',$1,false)",user);
  await db.exec('set role authenticated');
  const activate = async (id, previous = null) => (await rows('select * from activate_planning_trip($1,$2)',id,previous))[0];
  assert.equal((await activate(first)).result,'active');
  assert.equal((await activate(second,first)).result,'cooldown');
  await rows('delete from trips where id=$1',first);
  assert.equal((await activate(second,first)).result,'active');
  assert.equal((await rows('select my_planning_state() as state'))[0].state.active_ids[0],second);
});

test('trip permissions from invitation through acceptance, public sharing and revocation', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(platform);
  const schema = await readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  await db.exec(schema);
  await db.exec(schema); // Existing projects must be able to reapply the schema.

  const owner = crypto.randomUUID();
  const editor = crypto.randomUUID();
  const other = crypto.randomUUID();
  const trip = crypto.randomUUID();
  const rows = async (sql, ...params) => (await db.query(sql, params)).rows;
  async function asUser(id) {
    await db.exec('reset role');
    await rows("select set_config('fixture.uid', $1, false)", id ?? '');
    await db.exec(id ? 'set role authenticated' : 'set role anon');
  }
  for (const id of [owner, editor, other]) {
    await rows('insert into auth.users values ($1, $2)', id, `${id}@example.invalid`);
  }
  const preview = { title: 'Autumn', startDate: '2027-10-01', endDate: '2027-10-03' };
  const data = { ...preview, destinations: [{ id: 'd', name: 'Rome', nights: 2,
    notes: 'private note', sleepingDocs: [{ id: 'private file' }] }] };
  await asUser(owner);
  await rows('insert into trips (id, owner_id, data) values ($1,$2,$3)', trip, owner, data);
  await rows('insert into trip_members (trip_id,user_id) values ($1,$2)', trip, editor);
  await rows("insert into storage.objects values ('trip-documents',$1)", `${owner}/${trip}/doc`);
  const [{ token }] = await rows(`insert into trip_share_links (trip_id,label,presentation)
    values ($1,'private label','{"sections":["destinations"]}') returning token`, trip);

  async function noTripAccess() {
    assert.deepEqual(await rows('select id from trips'), []);
    assert.deepEqual(await rows('select name from storage.objects'), []);
  }
  await asUser(other);
  await noTripAccess();
  assert.deepEqual(await rows('select * from list_trip_invitations()'), []);

  await asUser(editor);
  await noTripAccess();
  assert.deepEqual(await rows('select * from list_trip_invitations()'), [{ id: trip, ...preview }]);
  assert.equal((await rows("update trip_members set status='accepted' returning trip_id")).length, 1);
  assert.deepEqual(await rows('select * from list_trip_invitations()'), []);
  assert.equal((await rows('select name from storage.objects')).length, 1);
  assert.deepEqual(await rows("update trips set data=data || '{\"title\":\"Winter\"}' returning id"), [{ id: trip }]);
  assert.deepEqual(await rows('delete from trips returning id'), []);
  assert.deepEqual(await rows('select token from trip_share_links'), []);

  // Even the trip owner sees an editor's attachment only after explicit sharing.
  const [{ id: file, shared: initial }] = await rows(`insert into trip_attachments
    (trip_id,slot,filename,mime_type,size_bytes) values ($1,'travel:d','private file.pdf','application/pdf',500)
    returning id,shared`, trip);
  assert.equal(initial, false);
  await rows("insert into storage.objects values ('trip-attachments',$1)", file);
  async function checkAttachment(visible) {
    const metadata = await rows('select filename from trip_attachments');
    const bytes = await rows("select name from storage.objects where bucket_id='trip-attachments'");
    assert.deepEqual(metadata, visible ? [{ filename: 'private file.pdf' }] : []);
    assert.deepEqual(bytes, visible ? [{ name: file }] : []);
  }
  await checkAttachment(true);
  await asUser(owner);
  await checkAttachment(false);
  await asUser(editor);
  await rows('update trip_attachments set shared=true where id=$1', file);
  await asUser(owner);
  await checkAttachment(true);
  assert.deepEqual(await rows('delete from trip_attachments returning id'), []);
  await asUser(other);
  await checkAttachment(false);
  await asUser(editor);
  await rows('update trip_attachments set shared=false where id=$1', file);
  await asUser(owner);
  await checkAttachment(false);

  const sharedTrip = async () => (await rows('select get_trip_by_share_token($1) as trip', token))[0].trip;
  await asUser(null);
  const shared = await sharedTrip();
  assert.equal(shared.title, 'Winter');
  assert.equal(shared.destinations[0].name, 'Rome');
  assert.equal(shared.budgetTotals, undefined);
  assert.doesNotMatch(JSON.stringify(shared), /private (note|file|label)/);

  await asUser(owner);
  await rows('update trip_share_links set revoked_at=now() where token=$1', token);
  await rows('delete from trip_members where user_id=$1', editor);
  await asUser(null);
  assert.equal(await sharedTrip(), null);
  await asUser(editor);
  await noTripAccess();
  await checkAttachment(false);
  await asUser(owner);
  assert.deepEqual(await rows('delete from trips returning id'), [{ id: trip }]);
});

test('leaving or removing an editor keeps shared files and retires only their private files in that trip', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(platform);
  await db.exec(await readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
  const rows = async (sql, ...params) => (await db.query(sql, params)).rows;
  const owner = crypto.randomUUID(), editor = crypto.randomUUID(), peer = crypto.randomUUID();
  async function login(id) {
    await db.exec('reset role');
    await rows("select set_config('fixture.uid',$1,false)", id);
    await db.exec('set role authenticated');
  }
  for (const id of [owner, editor, peer]) await rows('insert into auth.users(id) values ($1)', id);
  async function addFile(trip, shared) {
    const [{id}] = await rows(`insert into trip_attachments(trip_id,slot,filename,mime_type,size_bytes)
      values ($1,'travelDocs:d','fixture.pdf','application/pdf',10) returning id`, trip);
    await rows("insert into storage.objects values ('trip-attachments',$1)", id);
    if (shared) await rows('update trip_attachments set shared=true where id=$1', id);
    return id;
  }
  await login(editor);
  const [{id: unrelated}] = await rows('insert into trips(owner_id) values ($1) returning id', editor);
  const untouched = await addFile(unrelated, false);
  const removed = [];
  for (const actor of [editor, owner]) {
    await login(owner);
    const [{id: trip}] = await rows('insert into trips(owner_id) values ($1) returning id', owner);
    for (const id of [editor, peer]) {
      await login(owner);
      await rows('insert into trip_members(trip_id,user_id) values ($1,$2)', trip, id);
      await login(id);
      await rows("update trip_members set status='accepted' where trip_id=$1", trip);
    }
    const peerFile = await addFile(trip, false);
    await login(editor);
    const shared = await addFile(trip, true);
    const personal = await addFile(trip, false);
    removed.push(personal);
    await login(actor);
    await rows('delete from trip_members where trip_id=$1 and user_id=$2', trip, editor);
    await login(owner);
    assert.deepEqual(await rows('select id,shared,uploader_id from trip_attachments where trip_id=$1',trip),
      [{id:shared,shared:true,uploader_id:owner}]);
    await login(peer);
    assert.deepEqual(await rows('select id from trip_attachments where id=$1',peerFile), [{id:peerFile}]);
    assert.deepEqual(await rows('select name from storage.objects where name in ($1,$2)',shared,personal), [{name:shared}]);
    await login(editor);
    assert.deepEqual(await rows('select id from trip_attachments where trip_id=$1',trip), []);
    assert.deepEqual(await rows('select id from trip_attachments where id=$1',untouched), [{id:untouched}]);
    await login(owner);
    await rows('insert into trip_members(trip_id,user_id) values ($1,$2)',trip,editor);
    await login(editor);
    await rows("update trip_members set status='accepted' where trip_id=$1",trip);
    assert.deepEqual(await rows('select id from trip_attachments where trip_id=$1',trip), [{id:shared}]);
    assert.deepEqual(await rows('delete from trip_attachments where id=$1 returning id',shared), []);
  }
  await db.exec('reset role');
  const pending = () => rows('select object_id from attachment_deletions');
  assert.deepEqual(new Set((await pending()).map(r => r.object_id)),new Set(removed));
  // Exercise the worker against the real queue, with a simulated Storage outage.
  let fail = true;
  const admin = {
    from: () => ({
      select() { return this; }, lt() { return this; }, order() { return this; },
      limit: async () => ({ data: await pending() }),
      delete: () => ({ in: (_,ids) => rows('delete from attachment_deletions where object_id=any($1::uuid[])',ids) }),
    }),
    storage: { from: bucket => ({ remove: async ids => {
      assert.equal(bucket,'trip-attachments');
      if (fail) return {error:new Error('offline')};
      assert.deepEqual(new Set(ids),new Set(removed));
      return {error:null};
    } }) },
  };
  await assert.rejects(cleanAttachments(admin), /offline/);
  assert.equal((await pending()).length,2);
  fail = false;
  assert.equal(await cleanAttachments(admin),2);
  assert.deepEqual(await pending(),[]);
});
