-- Optional freemium rollout. Apply before the three metered Edge Functions.
-- Request limits are per UTC day. No subscription row means Free; paid entitlements
-- are provisioned only by the operator until billing is implemented.
begin;
create schema if not exists travelpal_usage;
revoke all on schema travelpal_usage from public, anon, authenticated;

create table if not exists travelpal_usage.plans (
  name text primary key,
  ai_requests integer not null check (ai_requests >= 0),
  flight_lookups integer not null check (flight_lookups >= 0),
  invite_emails integer not null check (invite_emails >= 0)
);
-- Capacity is personal and independent of trip dates and daily request quotas.
alter table travelpal_usage.plans
  add column if not exists active_trips integer not null default 1 check (active_trips >= 0),
  add column if not exists collaborators_per_trip integer not null default 1 check (collaborators_per_trip >= 0);

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema='travelpal_usage'
    and table_name='plans' and column_name='activation_days') then
    alter table travelpal_usage.plans add column activation_days integer
      not null default 0 check (activation_days >= 0);
    update travelpal_usage.plans set activation_days = 30 where name = 'free';
  end if;
end;
$$;

-- Proposed storage and view-link allowances for the plan preview. Capacity
-- enforcement is separate from these display values.
alter table travelpal_usage.plans
  add column if not exists storage_mb integer check (storage_mb >= 0),
  add column if not exists links_per_trip integer check (links_per_trip >= 0);

-- Seed new installations without overwriting operator-tuned allowances on replay.
insert into travelpal_usage.plans
  (name, active_trips, activation_days, ai_requests, collaborators_per_trip, flight_lookups, invite_emails, storage_mb, links_per_trip)
values ('free', 1, 30, 30, 1, 20, 10, 100, 10), ('plus', 100, 0, 100, 10, 100, 50, 2048, 50)
on conflict (name) do nothing;

update travelpal_usage.plans set
  storage_mb = coalesce(storage_mb, case name when 'plus' then 2048 else 100 end),
  links_per_trip = coalesce(links_per_trip, case name when 'plus' then 50 else 10 end)
where name in ('free','plus') and (storage_mb is null or links_per_trip is null);

create table if not exists travelpal_usage.entitlements (
  account uuid primary key references auth.users(id) on delete cascade,
  plan text not null references travelpal_usage.plans(name),
  expires_at timestamptz not null
);

-- Keep a single counter per account/service, not a log of trips or prompts.
create table if not exists travelpal_usage.counters (
  account uuid not null references auth.users(id) on delete cascade,
  feature text not null,
  usage_day date not null,
  used integer not null,
  primary key (account, feature)
);
revoke all on all tables in schema travelpal_usage from public, anon, authenticated;

create or replace function public.reserve_daily_usage(feature_name text)
returns boolean language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  caller uuid := auth.uid();
  today date := (statement_timestamp() at time zone 'UTC')::date;
  allowance integer;
begin
  if caller is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  select case feature_name when 'ai' then p.ai_requests when 'flight' then p.flight_lookups
           when 'invite' then p.invite_emails end into allowance
  from travelpal_usage.plans p where p.name = coalesce((
    select e.plan from travelpal_usage.entitlements e
    where e.account = caller and e.expires_at > statement_timestamp()
  ), 'free');
  if allowance is null then raise exception 'Unknown usage policy'; end if;
  if allowance = 0 then return false; end if;
  -- The row lock and conditional increment are one statement. Parallel calls
  -- cannot both consume the last slot or move the date backwards at midnight.
  insert into travelpal_usage.counters as c (account, feature, usage_day, used)
    values (caller, feature_name, today, 1)
    on conflict (account, feature) do update set usage_day = today,
      used = case when c.usage_day < today then 1 else c.used + 1 end
    where c.usage_day < today or (c.usage_day = today and c.used < allowance);
  return found;
end;
$$;
revoke all on function public.reserve_daily_usage(text) from public, anon;
grant execute on function public.reserve_daily_usage(text) to authenticated;

-- A read-only comparison for the signed-in caller. Never infer Free from a
-- network failure or from another traveler's role on the trip.
create or replace function public.my_plan_comparison()
returns jsonb language sql stable security definer set search_path = pg_catalog, pg_temp
as $$
  select jsonb_build_object('current', to_jsonb(p), 'plus', to_jsonb(upgrade))
  from travelpal_usage.plans p
  left join travelpal_usage.plans upgrade on upgrade.name = 'plus'
  where auth.uid() is not null and p.name = coalesce((
    select e.plan from travelpal_usage.entitlements e
    where e.account = auth.uid() and e.expires_at > statement_timestamp()
  ), 'free');
$$;
revoke all on function public.my_plan_comparison() from public, anon;
grant execute on function public.my_plan_comparison() to authenticated;
commit;
