-- Option D. After schema.sql and usage-limits.sql. This is the reservation
-- layer only; do not roll out until both the editor and write policies use it.
begin;
create table if not exists travelpal_usage.planning_slots (
  account uuid not null references auth.users(id) on delete cascade,
  slot integer not null check (slot > 0),
  -- No FK to a trip: its deletion must not reset the account's clock.
  trip_id uuid not null,
  switch_at timestamptz not null,
  primary key (account, slot),
  unique (account, trip_id)
);
revoke all on travelpal_usage.planning_slots from public, anon, authenticated;

-- A caller can reserve only for themselves. Replacing a slot requires naming
-- the previous trip explicitly so stale confirmations cannot evict a new trip.
create or replace function public.activate_planning_trip(requested_trip uuid, replace_trip uuid default null)
returns table (result text, next_switch_at timestamptz)
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  caller uuid := auth.uid();
  capacity integer;
  days integer;
  chosen integer;
  deadline timestamptz;
  instant timestamptz;
begin
  perform 1 from auth.users where id = caller for update;
  if not found or not (public.is_trip_owner(requested_trip) or public.is_trip_editor(requested_trip)) then
    return query select 'unavailable'::text, null::timestamptz;
    return;
  end if;
  instant := clock_timestamp();
  select p.active_trips, p.activation_days into strict capacity, days
    from travelpal_usage.plans p where p.name = coalesce((
      select e.plan from travelpal_usage.entitlements e
      where e.account = caller and e.expires_at > instant
    ), 'free');

  select s.switch_at into deadline from travelpal_usage.planning_slots s
    where s.account = caller and s.trip_id = requested_trip and s.slot <= capacity;
  if found then
    return query select 'active'::text, case when days > 0 then deadline end;
    return;
  end if;

  if replace_trip is not null then
    select s.slot, s.switch_at into chosen, deadline from travelpal_usage.planning_slots s
      where s.account = caller and s.trip_id = replace_trip and s.slot <= capacity;
    if days > 0 and deadline > instant then
      return query select 'cooldown'::text, deadline;
      return;
    end if;
  else
    select n into chosen from generate_series(1,capacity) n where not exists (
      select 1 from travelpal_usage.planning_slots s where s.account = caller and s.slot = n
    ) order by n limit 1;
  end if;
  if chosen is null then
    return query select 'selection_required'::text, null::timestamptz;
    return;
  end if;

  -- A former Plus trip can occupy an inactive slot after downgrade.
  delete from travelpal_usage.planning_slots s where s.account = caller
    and s.trip_id = requested_trip and s.slot > capacity;
  deadline := instant + interval '24 hours' * days;
  insert into travelpal_usage.planning_slots(account,slot,trip_id,switch_at)
    values(caller,chosen,requested_trip,deadline)
    on conflict(account,slot) do update set trip_id = excluded.trip_id, switch_at = excluded.switch_at;
  return query select 'active'::text, case when days > 0 then deadline end;
end;
$$;
revoke all on function public.activate_planning_trip(uuid,uuid) from public,anon;
grant execute on function public.activate_planning_trip(uuid,uuid) to authenticated;
commit;
