-- Option D. Apply after schema.sql and usage-limits.sql with the planning picker.
begin;
create table if not exists travelpal_usage.planning_slots (
  account uuid not null references auth.users(id) on delete cascade,
  slot integer not null check (slot > 0),
  -- No FK to a trip: keep the row until replacement so replace_id can
  -- identify a deleted/lost trip and free its slot immediately.
  trip_id uuid not null,
  switch_at timestamptz not null,
  primary key (account, slot),
  unique (account, trip_id)
);
revoke all on travelpal_usage.planning_slots from public, anon, authenticated;

-- Keep the one-time marker even after undo removes the slot. The original
-- deadline identifies the activation; reselecting the same trip can't renew it.
create table if not exists travelpal_usage.first_activation (
  account uuid primary key references auth.users(id) on delete cascade,
  original_switch_at timestamptz,
  undo_until timestamptz
);
revoke all on travelpal_usage.first_activation from public, anon, authenticated;
-- Existing selections are not new activations. Reapplying this file must
-- neither grant nor cancel a grace period already in progress.
insert into travelpal_usage.first_activation(account)
  select distinct account from travelpal_usage.planning_slots on conflict do nothing;

-- Overflow after Plus expiry suspends all selections until the caller chooses
-- one. Reading state never consumes a slot or changes a clock.
create or replace function travelpal_usage.planning_plan(instant timestamptz)
returns table (plan text, capacity integer, days integer, needs_selection boolean)
language sql stable set search_path = pg_catalog, pg_temp as $$
  select p.name, p.active_trips, p.activation_days, exists (
    select 1 from travelpal_usage.planning_slots s
    where s.account = auth.uid() and s.slot > p.active_trips
  ) from travelpal_usage.plans p where p.name = coalesce((
    select e.plan from travelpal_usage.entitlements e
    where e.account = auth.uid() and e.expires_at > instant
  ), 'free');
$$;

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
  needs_selection boolean;
begin
  perform 1 from auth.users where id = caller for update;
  if not found or not (public.is_trip_owner(requested_trip) or public.is_trip_editor(requested_trip)) then
    return query select 'unavailable'::text, null::timestamptz;
    return;
  end if;
  instant := clock_timestamp();
  select p.capacity, p.days, p.needs_selection into strict capacity, days, needs_selection
    from travelpal_usage.planning_plan(instant) p;
  if needs_selection then
    if capacity <> 1 or (replace_trip is not null and not exists (
      select 1 from travelpal_usage.planning_slots where account = caller and trip_id = replace_trip
    )) then
      return query select 'selection_required'::text, null::timestamptz;
      return;
    end if;
    -- Only reservations are released. Previous itineraries remain viewable.
    delete from travelpal_usage.planning_slots where account = caller;
    replace_trip := null;
  end if;

  select s.switch_at into deadline from travelpal_usage.planning_slots s
    where s.account = caller and s.trip_id = requested_trip and s.slot <= capacity;
  if found then
    return query select 'active'::text, case when days > 0 then deadline end;
    return;
  end if;

  if replace_trip is not null then
    select s.slot, s.switch_at into chosen, deadline from travelpal_usage.planning_slots s
      where s.account = caller and s.trip_id = replace_trip and s.slot <= capacity;
    -- Deleting the trip or losing membership frees the slot right away.
    -- The cooldown only applies while switching away from a trip the caller
    -- can still access.
    if found and (public.is_trip_owner(replace_trip) or public.is_trip_editor(replace_trip))
      and days > 0 and deadline > instant then
      return query select 'cooldown'::text, deadline;
      return;
    end if;
  end if;
  if chosen is null then
    select s.slot into chosen from travelpal_usage.planning_slots s
      where s.account = caller and s.slot <= capacity
        and not (public.is_trip_owner(s.trip_id) or public.is_trip_editor(s.trip_id))
      order by s.slot limit 1;
  end if;
  if chosen is null and replace_trip is null then
    select n into chosen from generate_series(1,capacity) n where not exists (
      select 1 from travelpal_usage.planning_slots s where s.account = caller and s.slot = n
    ) order by n limit 1;
  end if;
  if chosen is null then
    return query select 'selection_required'::text, null::timestamptz;
    return;
  end if;

  deadline := instant + interval '24 hours' * days;
  insert into travelpal_usage.planning_slots(account,slot,trip_id,switch_at)
    values(caller,chosen,requested_trip,deadline)
    on conflict(account,slot) do update set trip_id = excluded.trip_id, switch_at = excluded.switch_at;
  insert into travelpal_usage.first_activation(account,original_switch_at,undo_until)
    values(caller, deadline, case when days > 0 then instant + interval '15 minutes' end)
    on conflict(account) do nothing;
  return query select 'active'::text, case when days > 0 then deadline end;
end;
$$;
revoke all on function public.activate_planning_trip(uuid,uuid) from public,anon;
grant execute on function public.activate_planning_trip(uuid,uuid) to authenticated;

-- The picker can recover the deadline after a reload without starting a timer.
create or replace function public.planning_undo_until(expected_trip uuid)
returns timestamptz language sql security definer set search_path = pg_catalog, pg_temp
as $$
  select f.undo_until from travelpal_usage.first_activation f
  join travelpal_usage.planning_slots s on s.account = f.account and s.slot = 1
  where f.account = auth.uid() and s.trip_id = expected_trip
    and s.switch_at = f.original_switch_at and f.undo_until > clock_timestamp()
    and not (select needs_selection from travelpal_usage.planning_plan(clock_timestamp()));
$$;
revoke all on function public.planning_undo_until(uuid) from public,anon;
grant execute on function public.planning_undo_until(uuid) to authenticated;

create or replace function public.undo_first_planning_trip(expected_trip uuid)
returns boolean language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  caller uuid := auth.uid();
begin
  -- Serialize with activation across devices. Check the server clock after
  -- taking the lock, never a timestamp supplied by the browser.
  perform 1 from auth.users where id = caller for update;
  if not found or public.planning_undo_until(expected_trip) is null then return false; end if;
  update travelpal_usage.first_activation set undo_until = null, original_switch_at = null
    where account = caller;
  delete from travelpal_usage.planning_slots where account = caller and slot = 1 and trip_id = expected_trip;
  return found;
end;
$$;
revoke all on function public.undo_first_planning_trip(uuid) from public,anon;
grant execute on function public.undo_first_planning_trip(uuid) to authenticated;

create or replace function public.my_planning_state()
returns jsonb language sql stable security definer set search_path = pg_catalog, pg_temp
as $$
  with policy as (select * from travelpal_usage.planning_plan(statement_timestamp())),
  slots as (
    select s.*, public.is_trip_owner(s.trip_id) or public.is_trip_editor(s.trip_id) as accessible
    from travelpal_usage.planning_slots s, policy p
    where s.account = auth.uid() and not p.needs_selection
  )
  select jsonb_build_object(
    'plan', p.plan, 'capacity', p.capacity, 'needs_selection', p.needs_selection,
    'expires_at', (select expires_at from travelpal_usage.entitlements where account = auth.uid() and expires_at > statement_timestamp()),
    'active_ids', array(select trip_id from slots where accessible order by slot),
    'switch_at', case when p.days > 0 then (select switch_at from slots where slot = 1 and accessible) end,
    'undo_until', (select public.planning_undo_until(trip_id) from slots where slot = 1 and accessible),
    -- Lost access hides the trip, but the caller still needs its ID to
    -- explicitly replace the reservation (including a full Plus account).
    'replace_id', (select trip_id from slots where p.capacity = 1 or not accessible order by slot limit 1)
  ) from policy p;
$$;
revoke all on function public.my_planning_state() from public, anon;
grant execute on function public.my_planning_state() to authenticated;

-- Use a subtransaction so even a normal cooldown result rolls back the insert.
-- A duplicate ID is never an instruction to overwrite an existing itinerary.
create or replace function public.create_planning_trip(trip_data jsonb, replace_trip uuid default null)
returns table (result text, next_switch_at timestamptz)
language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  caller uuid := auth.uid();
  requested_trip uuid := (trip_data->>'id')::uuid;
begin
  perform 1 from auth.users where id = caller for update;
  if not found or requested_trip is null then
    return query select 'unavailable'::text, null::timestamptz;
    return;
  end if;
  begin
    insert into public.trips(id, owner_id, data) values(requested_trip, caller, trip_data)
      on conflict (id) do nothing;
    if not found then
      return query select 'unavailable'::text, null::timestamptz;
      return;
    end if;
    select a.result, a.next_switch_at into strict result, next_switch_at
      from public.activate_planning_trip(requested_trip, replace_trip) a;
    if result <> 'active' then raise exception sqlstate 'PT001'; end if;
  exception when sqlstate 'PT001' then
    null; -- PostgreSQL retains the result variables across rollback.
  end;
  return next;
end;
$$;
revoke all on function public.create_planning_trip(jsonb,uuid) from public, anon;
grant execute on function public.create_planning_trip(jsonb,uuid) to authenticated;

-- Initial saves (including the demo and local adoption) don't reserve a slot.
-- UPDATE and the conflict arm of owner upserts must pass the same check.
create or replace function public.can_plan_trip(requested_trip uuid)
returns boolean language sql stable security definer set search_path = pg_catalog, pg_temp
as $$
  select (public.is_trip_owner(requested_trip) or public.is_trip_editor(requested_trip)) and exists (
    select 1 from travelpal_usage.planning_slots s,
      travelpal_usage.planning_plan(statement_timestamp()) p
    where s.account = auth.uid() and s.trip_id = requested_trip and not p.needs_selection
  );
$$;
revoke all on function public.can_plan_trip(uuid) from public, anon;
grant execute on function public.can_plan_trip(uuid) to authenticated;
drop policy if exists trips_require_planning on public.trips;
create policy trips_require_planning on public.trips as restrictive for update to authenticated
  using (public.can_plan_trip(id)) with check (public.can_plan_trip(id));
commit;
