-- Apply after schema.sql and attachment-upload-recovery.sql (and reapply after
-- any schema.sql replay). Deploy the legacy-aware worker before exposing this RPC.
begin;

alter table public.attachment_deletions add column if not exists legacy_path text;
create unique index if not exists attachment_deletions_legacy_path_idx
  on public.attachment_deletions (legacy_path) where legacy_path is not null;

-- Historical authorship must not prevent deletion of a collaborator's account.
alter table public.trip_members drop constraint if exists trip_members_invited_by_fkey,
  add constraint trip_members_invited_by_fkey foreign key (invited_by)
    references auth.users(id) on delete set null;
alter table public.pending_trip_invites drop constraint if exists pending_trip_invites_invited_by_fkey,
  add constraint pending_trip_invites_invited_by_fkey foreign key (invited_by)
    references auth.users(id) on delete set null;
alter table public.trip_share_links drop constraint if exists trip_share_links_created_by_fkey,
  add constraint trip_share_links_created_by_fkey foreign key (created_by)
    references auth.users(id) on delete set null;

-- Deleted accounts can still present unexpired JWTs; privileged trip access
-- must also depend on a live account.
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = pg_catalog, pg_temp
as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'role' = 'admin', false)
    and exists (select 1 from auth.users where id = auth.uid());
$$;

-- Serialize legacy covers/document writes with the deletion scan. Do not let
-- a queued path be reused while a worker can still remove it.
create or replace function public.can_write_legacy_document(object_name text)
returns boolean language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare trip_id uuid := public.storage_trip_id(object_name);
begin
  if auth.uid() is null or not (public.is_trip_owner(trip_id) or public.is_trip_editor(trip_id)) then
    return false;
  end if;
  perform 1 from auth.users where id = auth.uid() for key share;
  if not found then return false; end if;
  perform 1 from public.trips where id = trip_id for key share;
  return found and (public.is_trip_owner(trip_id) or public.is_trip_editor(trip_id)) and not exists (
    select 1 from public.attachment_deletions where legacy_path = object_name
  );
end;
$$;
revoke all on function public.can_write_legacy_document(text) from public, anon, authenticated;
grant execute on function public.can_write_legacy_document(text) to authenticated;

drop policy if exists trip_documents_insert on storage.objects;
create policy trip_documents_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'trip-documents' and public.can_write_legacy_document(name));
drop policy if exists trip_documents_update on storage.objects;
create policy trip_documents_update on storage.objects for update to authenticated
  using (bucket_id = 'trip-documents' and public.can_write_legacy_document(name));

create or replace function public.delete_my_account(expected_user_id uuid)
returns boolean language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  account_id uuid := auth.uid();
  account_email text;
begin
  if account_id is null or account_id is distinct from expected_user_id then
    raise exception 'Current account required' using errcode = '42501';
  end if;

  select email into account_email from auth.users where id = account_id for update;
  if not found then return true; end if; -- a repeat after a lost response

  -- Expiration alone does not revoke a signed-out user's access token.
  if not exists (select 1 from auth.sessions
      where id = (auth.jwt() ->> 'session_id')::uuid and user_id = account_id) then
    raise exception 'Active session required' using errcode = '42501';
  end if;

  perform 1 from public.trips where owner_id = account_id order by id for update;

  -- The legacy bucket is trip-scoped, including editor-uploaded covers. Keep
  -- objects on surviving trips regardless of which collaborator uploaded them.
  insert into public.attachment_deletions (object_id, legacy_path)
  select gen_random_uuid(), o.name from storage.objects o
  left join public.trips t on t.id::text = split_part(o.name, '/', 2)
  where o.bucket_id = 'trip-documents'
    and (t.owner_id = account_id or (t.id is null and
      (o.owner_id = account_id::text or o.owner = account_id)))
  on conflict do nothing;

  -- Owned trip cascades queue all their registered attachments. On surviving
  -- trips the accepted-membership trigger transfers shared files and queues
  -- private ones before the user FK can cascade them away.
  delete from public.trips where owner_id = account_id;
  delete from public.trip_members where user_id = account_id;

  -- Also preserve explicitly shared rows left by departures predating the
  -- membership trigger.
  update public.trip_attachments a set uploader_id = t.owner_id
  from public.trips t
  where a.trip_id = t.id and a.uploader_id = account_id and a.shared and not a.upload_pending;

  -- Recover previously orphaned current-bucket objects we can attribute.
  insert into public.attachment_deletions (object_id)
  select o.name::uuid from storage.objects o
  where o.bucket_id = 'trip-attachments'
    and (o.owner_id = account_id::text or o.owner = account_id)
    and o.name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    and not exists (select 1 from public.trip_attachments a where a.id::text = o.name)
  on conflict do nothing;

  -- Detach Supabase's ownership metadata; access is controlled by our trip and
  -- attachment policies. Only the Storage API removes the underlying bytes.
  update storage.objects set
    owner_id = case when owner_id = account_id::text then null else owner_id end,
    owner = case when owner = account_id then null else owner end
  where bucket_id in ('trip-attachments', 'trip-documents')
    and (owner_id = account_id::text or owner = account_id);

  delete from public.pending_trip_invites where lower(email) = lower(account_email);
  delete from auth.users where id = account_id;
  return true;
end;
$$;
revoke all on function public.delete_my_account(uuid) from public, anon, authenticated;
grant execute on function public.delete_my_account(uuid) to authenticated;

commit;
