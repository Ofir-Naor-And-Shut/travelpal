-- Run after attachment-upload-recovery.sql and deploying cleanup-attachments. Set the target project
-- ref in the same transaction via SET LOCAL travelpal.project_ref = '...'.
create extension if not exists pg_cron;
create extension if not exists pg_net;
create schema if not exists travelpal_jobs;
revoke all on schema travelpal_jobs from public, anon, authenticated;
create table if not exists travelpal_jobs.attachment_runs (
  id uuid primary key default gen_random_uuid(),
  expires_at timestamptz not null default now() + interval '90 seconds'
);
revoke all on travelpal_jobs.attachment_runs from public, anon, authenticated;

create or replace function public.consume_attachment_job(job uuid)
returns boolean language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
begin
  delete from travelpal_jobs.attachment_runs where id = job and expires_at > now();
  return found;
end;
$$;
revoke all on function public.consume_attachment_job(uuid) from public, anon, authenticated;
grant execute on function public.consume_attachment_job(uuid) to service_role;

create or replace function travelpal_jobs.dispatch_attachments(project_ref text)
returns bigint language plpgsql set search_path = pg_catalog, pg_temp
as $$
declare
  job uuid;
begin
  if project_ref is null or project_ref !~ '^[a-z]{20}$' then raise exception 'Invalid project ref'; end if;
  delete from travelpal_jobs.attachment_runs where expires_at <= now();
  perform public.reconcile_attachment_uploads();
  if not exists (select 1 from public.attachment_deletions
                 where queued_at < now() - interval '5 minutes') then return null; end if;
  insert into travelpal_jobs.attachment_runs default values returning id into job;
  return net.http_post(
    url := 'https://' || project_ref || '.supabase.co/functions/v1/cleanup-attachments',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cleanup-job', job),
    body := '{}'::jsonb, timeout_milliseconds := 30000);
end;
$$;
revoke all on function travelpal_jobs.dispatch_attachments(text) from public, anon, authenticated;

do $$
declare
  project_ref text := current_setting('travelpal.project_ref');
begin
  if project_ref !~ '^[a-z]{20}$' then raise exception 'Invalid project ref'; end if;
  perform cron.schedule('travelpal-attachment-cleanup','*/5 * * * *',
    format('select travelpal_jobs.dispatch_attachments(%L)', project_ref));
end;
$$;
