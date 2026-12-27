-- Apply after schema, attachment-upload-recovery, account-deletion, usage-limits
-- and planning-slots. No changes to membership, file visibility or link RLS.
begin;

create or replace function travelpal_usage.capacity_plan(account_id uuid)
returns travelpal_usage.plans language sql stable set search_path = pg_catalog, pg_temp as $$
  select p.* from travelpal_usage.plans p where p.name = coalesce((
    select e.plan from travelpal_usage.entitlements e
    where e.account = account_id and e.expires_at > statement_timestamp()
  ), 'free');
$$;

-- AFTER triggers run after RLS and conflict resolution. Serialize competing
-- additions on the trip; status changes and revocations never need a new seat.
create or replace function travelpal_usage.check_sharing_capacity()
returns trigger language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  owner uuid;
  limits travelpal_usage.plans;
  seats bigint;
begin
  if tg_op = 'UPDATE' and old.trip_id = new.trip_id then
    if tg_table_name = 'pending_trip_invites' then return null; end if;
    if old.revoked_at is null then return null; end if;
  end if;
  select owner_id into strict owner from public.trips where id = new.trip_id for no key update;
  limits := travelpal_usage.capacity_plan(owner);
  if tg_table_name = 'trip_share_links' then
    if (select count(*) from public.trip_share_links where trip_id = new.trip_id and revoked_at is null)
        > coalesce(limits.links_per_trip, 0) then
      raise exception 'capacity.links';
    end if;
    return null;
  end if;
  if tg_table_name = 'trip_members' then
    if new.user_id = owner then return null; end if;
    -- resolve_pending_invites inserts before deleting. Consume its reservation
    -- atomically, even when the owner has since downgraded.
    delete from public.pending_trip_invites i using auth.users u
      where i.trip_id = new.trip_id and u.id = new.user_id and lower(i.email) = lower(u.email);
    if found then return null; end if;
  end if;
  select (select count(*) from public.trip_members where trip_id = new.trip_id and user_id <> owner)
       + (select count(*) from public.pending_trip_invites where trip_id = new.trip_id) into seats;
  if seats > coalesce(limits.collaborators_per_trip, 0) then raise exception 'capacity.collaborators'; end if;
  return null;
end;
$$;

create or replace trigger capacity_members after insert on public.trip_members
  for each row execute function travelpal_usage.check_sharing_capacity();
create or replace trigger capacity_invites after insert or update of trip_id on public.pending_trip_invites
  for each row execute function travelpal_usage.check_sharing_capacity();
create or replace trigger capacity_links after insert or update of trip_id, revoked_at on public.trip_share_links
  for each row when (new.revoked_at is null) execute function travelpal_usage.check_sharing_capacity();

create index if not exists trip_attachments_uploader_idx on public.trip_attachments(uploader_id);
-- Correct older declarations without deleting files or enforcing a new plan
-- retroactively. Existing rows with no Storage metadata retain their reservation.
update public.trip_attachments a set size_bytes = (o.metadata->>'size')::integer
  from storage.objects o where o.bucket_id = 'trip-attachments' and o.name = a.id::text
  and (o.metadata->>'size')::bigint between 1 and 26214400
  and a.size_bytes <> (o.metadata->>'size')::bigint;

create or replace function travelpal_usage.attachment_bytes(account_id uuid)
returns bigint language sql stable set search_path = pg_catalog, pg_temp as $$
  select coalesce(sum(size_bytes), 0) from public.trip_attachments where uploader_id = account_id;
$$;

create or replace function travelpal_usage.check_attachment_capacity()
returns trigger language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  allowance bigint;
begin
  -- Serialize reservations across trips. Handoffs may exceed the new owner's
  -- allowance; keep the files and restrict only subsequent growth.
  perform pg_advisory_xact_lock(hashtextextended(new.uploader_id::text, 8731));
  if tg_op = 'UPDATE' and new.size_bytes <= old.size_bytes then return null; end if;
  allowance := (travelpal_usage.capacity_plan(new.uploader_id)).storage_mb::bigint * 1048576;
  if travelpal_usage.attachment_bytes(new.uploader_id) > coalesce(allowance, 0) then
    raise exception 'capacity.storage';
  end if;
  return null;
end;
$$;
create or replace trigger capacity_attachments after insert or update of uploader_id, size_bytes
  on public.trip_attachments for each row execute function travelpal_usage.check_attachment_capacity();

-- Storage performs a rolled-back permission probe before uploading. Defer until
-- commit so only real objects need authoritative metadata. A larger object must
-- fit before it commits, even if the browser never calls finish_attachment_upload.
create or replace function travelpal_usage.measure_attachment()
returns trigger language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  actual bigint;
begin
  select (metadata->>'size')::bigint into actual from storage.objects
    where bucket_id = new.bucket_id and name = new.name;
  if not found then return null; end if;
  if actual is null or actual not between 1 and 26214400 then raise exception 'capacity.file'; end if;
  update public.trip_attachments set size_bytes = actual::integer where id = new.name::uuid;
  if not found then raise exception 'Attachment registration required'; end if;
  return null;
end;
$$;
drop trigger if exists capacity_measure on storage.objects;
create constraint trigger capacity_measure after insert or update of metadata on storage.objects
  deferrable initially deferred for each row when (new.bucket_id = 'trip-attachments')
  execute function travelpal_usage.measure_attachment();

revoke all on function travelpal_usage.capacity_plan(uuid), travelpal_usage.attachment_bytes(uuid),
  travelpal_usage.check_sharing_capacity(), travelpal_usage.check_attachment_capacity(),
  travelpal_usage.measure_attachment() from public, anon, authenticated;

create or replace function public.my_capacity_usage()
returns jsonb language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select jsonb_build_object('storage_bytes', travelpal_usage.attachment_bytes(auth.uid()),
    'storage_mb', p.storage_mb, 'collaborators_per_trip', p.collaborators_per_trip,
    'links_per_trip', p.links_per_trip)
  from travelpal_usage.capacity_plan(auth.uid()) p where auth.uid() is not null;
$$;
revoke all on function public.my_capacity_usage() from public, anon;
grant execute on function public.my_capacity_usage() to authenticated;
commit;
