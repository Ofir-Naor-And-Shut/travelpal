-- Phase 8 — run after schema.sql (Phase 7), before schedule-attachments.sql
-- and the matching client. Existing attachment rows and legacy buckets stay as-is.
begin;

alter table public.trip_attachments add column if not exists upload_pending boolean not null default false;
create index if not exists trip_attachments_pending_idx on public.trip_attachments(created_at, id)
  where upload_pending;

revoke insert (trip_id, slot, filename, mime_type, size_bytes) on public.trip_attachments from authenticated;
drop policy if exists attachment_create on public.trip_attachments;
drop policy if exists attachment_read on public.trip_attachments;
create policy attachment_read on public.trip_attachments for select to authenticated
  using (not upload_pending and (uploader_id = auth.uid() or shared)
    and (public.is_trip_owner(trip_id) or public.is_trip_editor(trip_id)));
drop policy if exists attachment_share on public.trip_attachments;
create policy attachment_share on public.trip_attachments for update to authenticated
  using (not upload_pending and uploader_id = auth.uid()
    and (public.is_trip_owner(trip_id) or public.is_trip_editor(trip_id)));
drop policy if exists attachment_delete on public.trip_attachments;
create policy attachment_delete on public.trip_attachments for delete to authenticated
  using (not upload_pending and uploader_id = auth.uid()
    and (public.is_trip_owner(trip_id) or public.is_trip_editor(trip_id)));

create or replace function public.begin_attachment_upload(
  trip uuid, slot text, filename text, mime_type text, size_bytes integer
)
returns uuid language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  attachment_id uuid;
begin
  if auth.uid() is null or not (public.is_trip_owner(trip) or public.is_trip_editor(trip)) then
    raise exception 'Active trip membership required';
  end if;
  -- The Phase 7 membership trigger serializes registration with departure.
  insert into public.trip_attachments (trip_id, slot, filename, mime_type, size_bytes, upload_pending)
    values (trip, slot, filename, mime_type, size_bytes, true) returning id into attachment_id;
  return attachment_id;
end;
$$;
revoke all on function public.begin_attachment_upload(uuid, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.begin_attachment_upload(uuid, text, text, text, integer) to authenticated;

-- Storage may need SELECT for INSERT RETURNING. Only the uploader may see a
-- pending object, and the document metadata still stays out of normal queries.
create or replace function public.owns_pending_attachment(object_name text, lock_row boolean)
returns boolean language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  attachment_id uuid;
begin
  if object_name !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then return false; end if;
  attachment_id := object_name::uuid;
  if lock_row then
    perform 1 from public.trip_attachments a where a.id = attachment_id and a.upload_pending
      and a.uploader_id = auth.uid() and (public.is_trip_owner(a.trip_id) or public.is_trip_editor(a.trip_id))
      for key share;
    return found;
  end if;
  return exists (select 1 from public.trip_attachments a where a.id = attachment_id and a.upload_pending
    and a.uploader_id = auth.uid() and (public.is_trip_owner(a.trip_id) or public.is_trip_editor(a.trip_id)));
end;
$$;
revoke all on function public.owns_pending_attachment(text, boolean) from public, anon, authenticated;
grant execute on function public.owns_pending_attachment(text, boolean) to authenticated;

drop policy if exists attachment_bytes_read on storage.objects;
create policy attachment_bytes_read on storage.objects for select to authenticated
  using (bucket_id = 'trip-attachments' and (
    exists (select 1 from public.trip_attachments a where a.id::text = objects.name)
    or public.owns_pending_attachment(objects.name, false)
  ));
drop policy if exists attachment_bytes_create on storage.objects;
create policy attachment_bytes_create on storage.objects for insert to authenticated
  with check (bucket_id = 'trip-attachments' and public.owns_pending_attachment(objects.name, true));

create or replace function public.finish_attachment_upload(attachment_id uuid)
returns setof public.trip_attachments language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  attachment public.trip_attachments;
begin
  select a.* into attachment from public.trip_attachments a where a.id = attachment_id
    and a.uploader_id = auth.uid() and (public.is_trip_owner(a.trip_id) or public.is_trip_editor(a.trip_id))
    for update;
  if not found then return; end if;
  if attachment.upload_pending then
    if not exists (select 1 from storage.objects where bucket_id = 'trip-attachments' and name = attachment_id::text) then
      return;
    end if;
    update public.trip_attachments set upload_pending = false where id = attachment_id returning * into attachment;
  end if;
  return next attachment;
end;
$$;
revoke all on function public.finish_attachment_upload(uuid) from public, anon, authenticated;
grant execute on function public.finish_attachment_upload(uuid) to authenticated;

-- Called as the scheduler owner. Keep uploads that reached Storage, including
-- ones whose browser closed before finishing. Empty registrations get an hour
-- to complete; deletions enter the Phase 7 queue and its in-flight grace period.
create or replace function public.reconcile_attachment_uploads()
returns void language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  candidate record;
begin
  for candidate in select a.id, a.created_at from public.trip_attachments a where a.upload_pending
    and (a.created_at < now() - interval '1 hour' or exists (
      select 1 from storage.objects o where o.bucket_id = 'trip-attachments' and o.name = a.id::text))
    order by a.created_at, a.id limit 100 for update of a skip locked
  loop
    -- Check again after locking, using a fresh snapshot of Storage.
    if exists (select 1 from storage.objects where bucket_id = 'trip-attachments' and name = candidate.id::text) then
      update public.trip_attachments set upload_pending = false where id = candidate.id;
    elsif candidate.created_at < now() - interval '1 hour' then
      delete from public.trip_attachments where id = candidate.id;
    end if;
  end loop;
end;
$$;
revoke all on function public.reconcile_attachment_uploads() from public, anon, authenticated;

commit;
