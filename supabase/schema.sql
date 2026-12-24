-- ============================================================================
--  TravelPal — Supabase schema, phase 1: trips + owner-only access.
--
--  Run this in the Supabase dashboard → SQL Editor → New query → Run.
--  It is idempotent: safe to run again after edits.
--
--  Design: a trip is stored as one JSONB document — the same object the app
--  already keeps in localStorage. Sync becomes "upsert this JSON". Documents
--  (booking PDFs, passport scans) are NOT stored here; they go to a Storage
--  bucket in phase 2, because blobs bloat the database and its backups.
--
--  Sharing (trip_members) and roles are phase 3, appended further down this
--  file — the owner policies below were written so that phase could add
--  member policies without rewriting this one.
-- ============================================================================

-- One row per trip. `data` holds the whole trip object.
create table if not exists public.trips (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references auth.users (id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- Fetching "my trips" hits owner_id constantly.
create index if not exists trips_owner_id_idx on public.trips (owner_id);

-- ---------------------------------------------------------------------------
--  Table privileges + Row-Level Security.
--
--  Two independent gates: a GRANT decides whether a Data API role may touch
--  the table at all; RLS then restricts which rows. Both are required.
--
--  `authenticated` (signed-in users) gets full CRUD, filtered to their own
--  rows by the policies below. `anon` is granted nothing on purpose — trips
--  require a login, so anonymous requests are refused at the privilege level.
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on public.trips to authenticated;

alter table public.trips enable row level security;

-- A signed-in user may read and write only their own trips. Split per command
-- so phase-3 sharing can add member SELECT/UPDATE policies alongside these
-- rather than having to replace a single FOR ALL policy.
drop policy if exists trips_select_own on public.trips;
create policy trips_select_own on public.trips
  for select using (auth.uid() = owner_id);

drop policy if exists trips_insert_own on public.trips;
create policy trips_insert_own on public.trips
  for insert with check (auth.uid() = owner_id);

drop policy if exists trips_update_own on public.trips;
create policy trips_update_own on public.trips
  for update using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);

drop policy if exists trips_delete_own on public.trips;
create policy trips_delete_own on public.trips
  for delete using (auth.uid() = owner_id);

-- ---------------------------------------------------------------------------
--  Keep updated_at honest — it drives last-write-wins conflict handling.
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trips_touch_updated_at on public.trips;
create trigger trips_touch_updated_at
  before update on public.trips
  for each row execute function public.touch_updated_at();

-- A defense-in-depth backstop: no update path (RLS `with check`, an app bug,
-- a future code change) can ever move a trip to a different owner. Ownership
-- only changes by deleting and re-creating a row, never by UPDATE.
create or replace function public.protect_trip_owner()
returns trigger
language plpgsql
as $$
begin
  if new.owner_id <> old.owner_id then
    raise exception 'owner_id cannot be changed';
  end if;
  return new;
end;
$$;

drop trigger if exists trips_protect_owner on public.trips;
create trigger trips_protect_owner
  before update on public.trips
  for each row execute function public.protect_trip_owner();

-- ============================================================================
--  Phase 3 — Sharing.
--
--  Two independent mechanisms for two different needs:
--
--   1. Editor collaborators (`trip_members` + `pending_trip_invites`): the
--      owner invites a specific person, by email, to edit the trip. If that
--      email already has an account they become a member immediately; if not,
--      the invite waits and resolves itself the moment that email signs up
--      (the `resolve_pending_invites` trigger below — the app never polls for
--      it). A member can fully edit trip content but can never delete the
--      trip or manage its sharing — that stays owner-only.
--
--   2. View-only share links (`trip_share_links`): a link anyone can open
--      without an account, read-only, via the `get_trip_by_share_token` RPC.
--      An optional `label` lets the owner note who a link was sent to — it's
--      just a note, not an access check.
-- ============================================================================

-- --- 1. Editor collaborators -------------------------------------------------

-- `trips` and `trip_members` policies each need to check the other table —
-- done as plain EXISTS subqueries at first, which Postgres rejected with
-- "infinite recursion detected in policy for relation trips" (42P17):
-- evaluating trips' policy required trip_members' policy, which required
-- trips' policy again, forever. These two SECURITY DEFINER functions break
-- the cycle — their internal queries run as the function's (superuser) owner
-- and so bypass RLS entirely, instead of re-triggering the other table's policy.
create or replace function public.is_trip_owner(p_trip_id uuid)
returns boolean
language sql
security definer
set search_path = public, pg_temp
stable
as $$
  select exists (
    select 1 from public.trips t
    where t.id = p_trip_id and t.owner_id = auth.uid()
  );
$$;

grant execute on function public.is_trip_owner(uuid) to authenticated;

create table if not exists public.trip_members (
  trip_id    uuid not null references public.trips (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  invited_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);

create index if not exists trip_members_user_id_idx on public.trip_members (user_id);

alter table public.trip_members enable row level security;
grant select, insert, delete on public.trip_members to authenticated;

-- Added after some deployments already had this table — backfill existing
-- rows (shared before "accept" existed) as already-accepted, so a past share
-- doesn't retroactively lose edit access. Every new row defaults to pending.
alter table public.trip_members add column if not exists status text;
update public.trip_members set status = 'accepted' where status is null;
alter table public.trip_members alter column status set default 'pending';
alter table public.trip_members alter column status set not null;
alter table public.trip_members drop constraint if exists trip_members_status_check;
alter table public.trip_members add constraint trip_members_status_check
  check (status in ('pending', 'accepted'));

create or replace function public.is_trip_editor(p_trip_id uuid)
returns boolean
language sql
security definer
set search_path = public, pg_temp
stable
as $$
  select exists (
    select 1 from public.trip_members m
    where m.trip_id = p_trip_id and m.user_id = auth.uid() and m.status = 'accepted'
  );
$$;

grant execute on function public.is_trip_editor(uuid) to authenticated;

drop policy if exists trip_members_select on public.trip_members;
create policy trip_members_select on public.trip_members
  for select using (
    auth.uid() = user_id
    or public.is_trip_owner(trip_id)
  );

drop policy if exists trip_members_insert_owner on public.trip_members;
create policy trip_members_insert_owner on public.trip_members
  for insert with check ( public.is_trip_owner(trip_id) );

-- A member can accept once. Declining or leaving deletes the membership.
revoke update on public.trip_members from authenticated;
grant update (status) on public.trip_members to authenticated;
drop policy if exists trip_members_update_self on public.trip_members;
create policy trip_members_update_self on public.trip_members
  for update using (auth.uid() = user_id and status = 'pending')
  with check (auth.uid() = user_id and status = 'accepted');

-- An invitation card only needs a title and dates. Keep the editable JSON
-- behind the accepted-editor policy, including during the preview request.
create or replace function public.list_trip_invitations()
returns table (id uuid, title text, "startDate" text, "endDate" text)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select t.id, t.data->>'title', t.data->>'startDate', t.data->>'endDate'
  from public.trip_members m join public.trips t on t.id = m.trip_id
  where m.user_id = auth.uid() and m.status = 'pending'
  order by m.created_at desc;
$$;
revoke execute on function public.list_trip_invitations() from public, anon;
grant execute on function public.list_trip_invitations() to authenticated;

drop policy if exists trip_members_delete on public.trip_members;
create policy trip_members_delete on public.trip_members
  for delete using (
    auth.uid() = user_id -- a member may remove themselves ("leave" or decline)
    or public.is_trip_owner(trip_id)
  );

-- An invite waiting for its email to sign up. Resolved automatically by the
-- trigger below rather than the app ever having to poll it.
create table if not exists public.pending_trip_invites (
  id         uuid primary key default gen_random_uuid(),
  trip_id    uuid not null references public.trips (id) on delete cascade,
  email      text not null,
  invited_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  unique (trip_id, email)
);

alter table public.pending_trip_invites enable row level security;
grant select, insert, delete on public.pending_trip_invites to authenticated;

drop policy if exists pending_invites_owner on public.pending_trip_invites;
create policy pending_invites_owner on public.pending_trip_invites
  for all using ( public.is_trip_owner(trip_id) )
  with check ( public.is_trip_owner(trip_id) );

-- Looks up an existing account by email, so the app can add a collaborator
-- immediately instead of only ever going through the pending-invite path.
-- security definer (+ a pinned search_path, to not be hijackable by a
-- session-local one) because it reads auth.users, which `authenticated` has
-- no grant on directly.
create or replace function public.find_user_id_by_email(lookup_email text)
returns uuid
language sql
security definer
set search_path = public, pg_temp
stable
as $$
  select id from auth.users where lower(email) = lower(lookup_email) limit 1;
$$;

grant execute on function public.find_user_id_by_email(text) to authenticated;

-- Lets the owner see who already has access, with their email — same
-- security-definer reasoning as above. Returns no rows for a non-owner
-- caller rather than erroring, so the app doesn't need a separate check.
-- Dropped first: Postgres refuses to CREATE OR REPLACE a function whose
-- return columns changed (here, adding `status`) — only DROP + recreate can.
drop function if exists public.list_trip_collaborators(uuid);
create or replace function public.list_trip_collaborators(p_trip_id uuid)
returns table (user_id uuid, email text, status text, created_at timestamptz)
language sql
security definer
set search_path = public, pg_temp
stable
as $$
  select m.user_id, u.email, m.status, m.created_at
  from public.trip_members m
  join auth.users u on u.id = m.user_id
  where m.trip_id = p_trip_id
    and public.is_trip_owner(p_trip_id);
$$;

grant execute on function public.list_trip_collaborators(uuid) to authenticated;

-- Fires on every new signup; a no-op unless that email has an invite waiting.
create or replace function public.resolve_pending_invites()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.trip_members (trip_id, user_id, invited_by)
  select trip_id, new.id, invited_by
  from public.pending_trip_invites
  where lower(email) = lower(new.email)
  on conflict (trip_id, user_id) do nothing;

  delete from public.pending_trip_invites where lower(email) = lower(new.email);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_resolve_invites on auth.users;
create trigger on_auth_user_created_resolve_invites
  after insert on auth.users
  for each row execute function public.resolve_pending_invites();

-- --- 2. View-only share links -------------------------------------------------

create table if not exists public.trip_share_links (
  token      uuid primary key default gen_random_uuid(),
  trip_id    uuid not null references public.trips (id) on delete cascade,
  label      text,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index if not exists trip_share_links_trip_id_idx on public.trip_share_links (trip_id);

alter table public.trip_share_links enable row level security;
grant select, insert, update, delete on public.trip_share_links to authenticated;

drop policy if exists trip_share_links_owner on public.trip_share_links;
create policy trip_share_links_owner on public.trip_share_links
  for all using ( public.is_trip_owner(trip_id) )
  with check ( public.is_trip_owner(trip_id) );

-- BEGIN selective sharing. Existing installations can apply just this block.
-- The settings live on each link, never on the trip. NULL identifies a link
-- created before the picker existed. Keep the original visible sections only.
alter table public.trip_share_links add column if not exists presentation jsonb;

-- Mirror expenseCost in the editor, including rounding each line before summing.
create or replace function public.trip_expense_cost(item jsonb, target text, rates jsonb)
returns numeric language sql immutable set search_path = pg_catalog, pg_temp as $$
  select case when item->>'currency' is null or item->>'currency' = target then amount
    else round(amount * (rates->>target)::numeric / (rates->>(item->>'currency'))::numeric,
               case when target = 'JPY' then 0 else 2 end) end
  from (select coalesce(nullif(item->>'cost','')::numeric, 0) as amount) price;
$$;

-- Project the current trip on each request. Never return the editor document,
-- even to a signed-in viewer, and never accept section overrides from viewers.
create or replace function public.get_trip_by_share_token(share_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
stable
as $$
declare
  src jsonb;
  settings jsonb;
  sections jsonb;
  result jsonb;
  stops jsonb := '[]';
  days jsonb := '{}';
  stop jsonb;
  point jsonb;
  segment jsonb;
  segments jsonb;
  next_stop jsonb;
  tickets jsonb := '[]';
  flight jsonb;
  departure_day date;
  connection_day text;
  hop int;
  legs jsonb;
  day_id text;
  entry jsonb;
  visible_day jsonb;
  item jsonb;
  items jsonb;
  slot text;
  is_origin boolean;
  show_budget boolean;
  target text;
  rates jsonb;
  nights int;
  nightly numeric;
  lodging numeric := 0;
  travel numeric := 0;
  activities numeric := 0;
  bookings numeric := 0;
  general numeric := 0;
begin
  select t.data, l.presentation into src, settings
  from public.trip_share_links l
  join public.trips t on t.id = l.trip_id
  where l.token = share_token and l.revoked_at is null;
  if not found then return null; end if;

  sections := case when settings is null then '["photos","destinations","itinerary","reservations","budget"]'::jsonb
                   when jsonb_typeof(settings->'sections') = 'array' then settings->'sections'
                   else '[]'::jsonb end;
  show_budget := sections ? 'budget';
  if show_budget then
    target := src->>'currency';
    select jsonb_object_agg(key, value) into rates from jsonb_each(src#>'{exchange,rates}')
      where key in ('EUR','USD','GBP','ILS','THB','JPY') and jsonb_typeof(value) = 'number';
    if rates is not null then
      result := jsonb_build_object('exchange', jsonb_build_object('rates', rates));
    end if;
  end if;
  if sections ? 'flights' then departure_day := nullif(src->>'startDate','')::date; end if;
  result := coalesce(result, '{}'::jsonb) || jsonb_build_object(
    'title', src->>'title', 'startDate', src->>'startDate', 'endDate', src->>'endDate',
    'presentation', jsonb_build_object('sections', sections,
      'presenter', settings->>'presenter', 'message', settings->>'message'),
    'photoUrl', case when sections ? 'photos' and src->>'photoUrl' like 'https://images.pexels.com/%'
                     then src->>'photoUrl' end
  );

  -- Include the origin in the leg pass, but never treat it as a night.
  for stop, is_origin, next_stop in
    select v, ord = 1, lead(v, 1, case when src#>>'{lastStop,sameAsOrigin}' = 'true'
      then src->'origin' else src->'lastStop' end) over (order by ord)
    from jsonb_array_elements(jsonb_build_array(src->'origin') ||
      coalesce(src->'destinations', '[]')) with ordinality as route(v, ord) order by ord
  loop
    continue when jsonb_typeof(stop) <> 'object';
    point := jsonb_build_object('name', stop->>'name');
    if sections ?| array['transport','flights'] or show_budget then
      legs := '[]';
      if not is_origin then departure_day := departure_day + coalesce((stop->>'nights')::int, 2); end if;
      connection_day := null;
      segments := case jsonb_typeof(stop->'transportOut')
        when 'array' then stop->'transportOut' when 'object' then jsonb_build_array(stop->'transportOut') else '[]'::jsonb end;
      for segment, hop in select value, ordinality from jsonb_array_elements(segments) with ordinality
      loop
        if show_budget then travel := travel + public.trip_expense_cost(segment, target, rates); end if;
        -- Independent of the transport summary: old transport links never
        -- gain seat numbers. Derive dates here so ticket-only links don't
        -- need the rest of the itinerary or the underlying segment objects.
        if sections ? 'flights' and segment->>'mode' = 'plane' and jsonb_typeof(next_stop) = 'object' then
          flight := segment->'flight';
          tickets := tickets || jsonb_build_object(
            'origin', jsonb_build_object('name', coalesce(nullif(segment#>>'{origin,name}', ''), case when hop = 1 then stop->>'name' end)),
            'destination', jsonb_build_object('name', coalesce(nullif(segment#>>'{destination,name}', ''), case when hop = jsonb_array_length(segments) then next_stop->>'name' end)),
            'durationMin', segment->'durationMin', 'distanceKm', segment->'distanceKm',
            'cost', case when show_budget then segment->'cost' end,
            'currency', case when show_budget then segment->>'currency' end,
            'flight', jsonb_build_object(
              'airline', flight->>'airline', 'number', flight->>'number',
              'departureDate', coalesce(nullif(flight->>'departureDate',''), connection_day, to_char(departure_day,'YYYY-MM-DD')),
              'arrivalDate', flight->>'arrivalDate', 'departureTime', flight->>'departureTime', 'arrivalTime', flight->>'arrivalTime',
              'terminal', flight->>'terminal', 'arrivalTerminal', flight->>'arrivalTerminal',
              'boarding', flight->>'boarding', 'gate', flight->>'gate', 'seat', flight->>'seat',
              'referenceDate', flight->>'referenceDate',
              'source', case when flight->>'source' = 'aerodatabox' then 'aerodatabox' end));
          connection_day := nullif(flight->>'arrivalDate','');
        else
          connection_day := null;
        end if;
        if sections ? 'transport' then
          legs := legs || jsonb_build_object('mode', segment->>'mode',
            'origin', jsonb_build_object('name', segment#>>'{origin,name}'),
            'destination', jsonb_build_object('name', segment#>>'{destination,name}'),
            'distanceKm', segment->'distanceKm', 'durationMin', segment->'durationMin',
            'currency', case when show_budget then segment->>'currency' end,
            'cost', case when show_budget then segment->'cost' end);
        end if;
      end loop;
      if sections ? 'transport' then point := point || jsonb_build_object('transportOut', legs); end if;
    end if;
    if is_origin then
      if sections ? 'transport' then result := result || jsonb_build_object('origin', point); end if;
      continue;
    end if;

    nights := coalesce((stop->>'nights')::int, 2);
    if sections ?| array['destinations','map','transport','stays','notes','itinerary','reservations'] then
      stops := stops || (point || jsonb_build_object(
        'id', stop->>'id', 'names', jsonb_build_object('en',stop#>>'{names,en}','he',stop#>>'{names,he}'),
        'country', case when sections ? 'destinations' then stop->>'country' end,
        'countryCode', case when sections ? 'destinations' then stop->>'countryCode' end,
        'nights', case when sections ?| array['destinations','stays','itinerary','reservations'] then nights end,
        'photoUrl', case when sections ?& array['destinations','photos'] and stop->>'photoUrl' like 'https://images.pexels.com/%' then stop->>'photoUrl' end,
        'lat', case when sections ? 'map' then stop->'lat' end,
        'lng', case when sections ? 'map' then stop->'lng' end,
        'notes', case when sections ? 'notes' then stop->>'notes' end,
        'sleeping', case when sections ? 'stays' then jsonb_build_object(
          'name', stop#>>'{sleeping,name}', 'address', stop#>>'{sleeping,address}',
          'currency', case when show_budget then stop#>>'{sleeping,currency}' end,
          'cost', case when show_budget then stop#>'{sleeping,cost}' end) end));
    end if;

    -- Only live days count. A night override replaces the stop's default.
    if not sections ?| array['itinerary','reservations','stays','budget'] then continue; end if;
    if show_budget then
      nightly := public.trip_expense_cost(stop->'sleeping', target, rates);
      lodging := lodging + nightly * nights;
    end if;
    for day_id, entry in select key, value from jsonb_each(coalesce(src->'days','{}'))
      where split_part(key, ':', 1) = stop->>'id' and key ~ '^[^:]+:[0-9]+$'
    loop
      continue when split_part(day_id, ':', 2)::numeric >= nights;
      visible_day := '{}';
      if jsonb_typeof(entry->'accommodation') = 'object' then
        if show_budget then
          lodging := lodging - nightly + public.trip_expense_cost(entry->'accommodation', target, rates);
        end if;
        if sections ? 'stays' then
          visible_day := jsonb_build_object('accommodation', jsonb_build_object(
            'name',entry#>>'{accommodation,name}', 'address',entry#>>'{accommodation,address}',
            'currency',case when show_budget then entry#>>'{accommodation,currency}' end,
            'cost',case when show_budget then entry#>'{accommodation,cost}' end));
        end if;
      end if;
      foreach slot in array array['attractions','reservations'] loop
        items := '[]';
        for item in select value from jsonb_array_elements(coalesce(entry->slot,'[]')) loop
          if show_budget then
            if slot = 'attractions' then activities := activities + public.trip_expense_cost(item, target, rates);
            else bookings := bookings + public.trip_expense_cost(item, target, rates); end if;
          end if;
          if sections ? (case when slot = 'attractions' then 'itinerary' else 'reservations' end) then
            items := items || jsonb_build_object('name', item->>'name', 'time', item->>'time',
              'cost', case when show_budget then item->'cost' end,
              'currency', case when show_budget then item->>'currency' end,
              'address', case when settings is not null and slot = 'attractions' then item->>'address' end,
              'openingHours', case when settings is not null and slot = 'attractions' then item->>'openingHours' end,
              'website', case when settings is not null and slot = 'attractions' then item->>'website' end);
          end if;
        end loop;
        if items <> '[]' then visible_day := visible_day || jsonb_build_object(slot, items); end if;
      end loop;
      if visible_day <> '{}' then days := days || jsonb_build_object(day_id, visible_day); end if;
    end loop;
  end loop;

  if sections ? 'flights' then result := result || jsonb_build_object('flightTickets', tickets); end if;
  if sections ? 'transport' and jsonb_typeof(src->'lastStop') = 'object' then
    result := result || jsonb_build_object('lastStop', jsonb_build_object('name',
      case when src#>>'{lastStop,sameAsOrigin}' = 'true' then src#>>'{origin,name}' else src#>>'{lastStop,name}' end));
  end if;
  if show_budget then
    select coalesce(sum(public.trip_expense_cost(value, target, rates)),0) into general
      from jsonb_array_elements(coalesce(src->'generalExpenses','[]'));
    -- Older links showed a total but never a category breakdown.
    result := result || jsonb_build_object('currency',src->>'currency', 'budgetTotals',
      jsonb_build_object('total', lodging + travel + activities + bookings + general) ||
      case when settings is null then '{}'::jsonb else jsonb_build_object(
        'sleeping',lodging, 'transport',travel, 'attractions',activities,
        'reservations',bookings, 'general',general) end);
  end if;
  return jsonb_strip_nulls(result || jsonb_build_object('destinations', stops, 'days', days));
end;
$$;

grant execute on function public.get_trip_by_share_token(uuid) to anon, authenticated;
-- END selective sharing.

-- --- 3. Let collaborators reach the trip itself ------------------------------

drop policy if exists trips_select_own on public.trips;
create policy trips_select_own on public.trips
  for select using (
    auth.uid() = owner_id
    or public.is_trip_editor(id)
  );

drop policy if exists trips_update_own on public.trips;
create policy trips_update_own on public.trips
  for update using (
    auth.uid() = owner_id
    or public.is_trip_editor(id)
  )
  with check (
    auth.uid() = owner_id
    or public.is_trip_editor(id)
  );

-- trips_insert_own and trips_delete_own are unchanged: creating and deleting
-- a trip both stay owner-only, even for an editor collaborator.

-- ============================================================================
--  Phase 4 — Admin access.
--
--  One designated admin account, created once by hand in the Supabase
--  dashboard (Authentication → Add user → set a password → tick "Auto
--  Confirm User") — never scripted here, so no password ever passes through
--  this repo.
--
--  What this section adds is the *authorization*: a `role: admin` claim in
--  app_metadata unlocks read/update/delete on every trip, on top of the
--  normal owner/collaborator policies. app_metadata (unlike user_metadata)
--  can only be set by a service-role request — a signed-in user can never
--  grant themselves this claim by editing their own profile — so `auth.jwt()`
--  is a trustworthy place to read it back from inside a policy.
-- ============================================================================

create or replace function public.is_admin()
returns boolean
language sql
stable
as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false);
$$;

grant execute on function public.is_admin() to authenticated;

drop policy if exists trips_select_own on public.trips;
create policy trips_select_own on public.trips
  for select using (
    auth.uid() = owner_id
    or public.is_trip_editor(id)
    or public.is_admin()
  );

drop policy if exists trips_update_own on public.trips;
create policy trips_update_own on public.trips
  for update using (
    auth.uid() = owner_id
    or public.is_trip_editor(id)
    or public.is_admin()
  )
  with check (
    auth.uid() = owner_id
    or public.is_trip_editor(id)
    or public.is_admin()
  );

drop policy if exists trips_delete_own on public.trips;
create policy trips_delete_own on public.trips
  for delete using (auth.uid() = owner_id or public.is_admin());

-- trips_insert_own is unchanged — the admin manages existing trips, it never
-- creates one on another user's behalf (that would need an owner_id it isn't).

-- Run once, after creating the admin account above, to grant it the claim
-- (replace the email). Safe to re-run.
-- update auth.users
-- set raw_app_meta_data = raw_app_meta_data || '{"role":"admin"}'::jsonb
-- where email = 'admin@example.com';

-- ============================================================================
--  Phase 5 — Legacy shared documents and trip covers (Supabase Storage).
--
--  ONE bucket, not one per user/trip: Storage buckets are dashboard-managed
--  resources, not meant to be provisioned per row (that would mean calling
--  the admin API to create/delete a bucket on every signup and every trip,
--  and thousands of buckets cluttering the dashboard). Isolation instead
--  comes from the object path (`{uploader}/{tripId}/{docId}`) plus RLS on
--  storage.objects, reusing the same is_trip_owner/is_trip_editor helpers
--  the trips table already uses — a doc is reachable by exactly whoever can
--  edit its trip (owner or accepted editor), nothing more. NOT
--  a still-pending invitee, who should see
--  the trip's title/dates but not its documents before accepting.
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit)
values ('trip-documents', 'trip-documents', false, 26214400)
on conflict (id) do nothing;

-- storage.foldername(name) splits an object path into its folder segments,
-- e.g. 'uploader/tripId/docId' -> {'uploader','tripId'}. Segment 2 is the
-- trip id; segment 1 (the uploader) is organizational only and never itself
-- checked — access is governed entirely by trip membership.
create or replace function public.storage_trip_id(object_name text)
returns uuid
language sql
immutable
as $$
  select (storage.foldername(object_name))[2]::uuid;
$$;

drop policy if exists trip_documents_select on storage.objects;
create policy trip_documents_select on storage.objects
  for select using (
    bucket_id = 'trip-documents'
    and (
      public.is_trip_owner(public.storage_trip_id(name))
      or public.is_trip_editor(public.storage_trip_id(name))
    )
  );

drop policy if exists trip_documents_insert on storage.objects;
create policy trip_documents_insert on storage.objects
  for insert with check (
    bucket_id = 'trip-documents'
    and (
      public.is_trip_owner(public.storage_trip_id(name))
      or public.is_trip_editor(public.storage_trip_id(name))
    )
  );

-- Covers `upsert: true` re-uploads (same path, replaced content).
drop policy if exists trip_documents_update on storage.objects;
create policy trip_documents_update on storage.objects
  for update using (
    bucket_id = 'trip-documents'
    and (
      public.is_trip_owner(public.storage_trip_id(name))
      or public.is_trip_editor(public.storage_trip_id(name))
    )
  );

drop policy if exists trip_documents_delete on storage.objects;
create policy trip_documents_delete on storage.objects
  for delete using (
    bucket_id = 'trip-documents'
    and (
      public.is_trip_owner(public.storage_trip_id(name))
      or public.is_trip_editor(public.storage_trip_id(name))
    )
  );

-- Phase 6 — private-by-default attachments. Keep both the filename and the
-- association with a reservation/night/etc. outside the collaborative trip JSON.
-- This is additive: no legacy attachment or trip cover changes ownership.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('trip-attachments', 'trip-attachments', false, 26214400,
        array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

create table if not exists public.trip_attachments (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  uploader_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  slot text not null check (length(slot) between 1 and 256),
  filename text not null check (length(filename) between 1 and 255),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes integer not null check (size_bytes between 1 and 26214400),
  shared boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists trip_attachments_trip_idx on public.trip_attachments(trip_id);
alter table public.trip_attachments enable row level security;
revoke all on public.trip_attachments from public, anon, authenticated;
grant select, delete, insert (trip_id, slot, filename, mime_type, size_bytes),
  update (shared) on public.trip_attachments to authenticated;

drop policy if exists attachment_read on public.trip_attachments;
create policy attachment_read on public.trip_attachments for select to authenticated
  using ((uploader_id = auth.uid() or shared)
    and (public.is_trip_owner(trip_id) or public.is_trip_editor(trip_id)));
drop policy if exists attachment_create on public.trip_attachments;
create policy attachment_create on public.trip_attachments for insert to authenticated
  with check (uploader_id = auth.uid() and not shared
    and (public.is_trip_owner(trip_id) or public.is_trip_editor(trip_id)));
drop policy if exists attachment_share on public.trip_attachments;
create policy attachment_share on public.trip_attachments for update to authenticated
  using (uploader_id = auth.uid()
    and (public.is_trip_owner(trip_id) or public.is_trip_editor(trip_id)));
drop policy if exists attachment_delete on public.trip_attachments;
create policy attachment_delete on public.trip_attachments for delete to authenticated
  using (uploader_id = auth.uid()
    and (public.is_trip_owner(trip_id) or public.is_trip_editor(trip_id)));

-- Use the generated attachment UUID as the entire object name. The subqueries
-- run as the caller so metadata and bytes follow the same membership rules.
drop policy if exists attachment_bytes_read on storage.objects;
create policy attachment_bytes_read on storage.objects for select to authenticated
  using (bucket_id = 'trip-attachments' and exists (
    select 1 from public.trip_attachments a where a.id::text = objects.name
  ));
drop policy if exists attachment_bytes_create on storage.objects;
create policy attachment_bytes_create on storage.objects for insert to authenticated
  with check (bucket_id = 'trip-attachments' and exists (
    select 1 from public.trip_attachments a
    where a.id::text = objects.name and a.uploader_id = auth.uid()
  ));
drop policy if exists attachment_bytes_delete on storage.objects;
create policy attachment_bytes_delete on storage.objects for delete to authenticated
  using (bucket_id = 'trip-attachments' and exists (
    select 1 from public.trip_attachments a
    where a.id::text = objects.name and a.uploader_id = auth.uid()
  ));

-- Phase 7 — membership ends, not a personal document library. Removal and
-- voluntary departure are the same database event. Never reassign private data.
-- A committed removal immediately hides the object via attachment_bytes_read.
-- Storage bytes must be removed through the Storage API, not by deleting SQL
-- rows in storage.objects. Keep a durable, server-only retry list of UUIDs.
create table if not exists public.attachment_deletions (
  object_id uuid primary key,
  queued_at timestamptz not null default now()
);
alter table public.attachment_deletions enable row level security;
revoke all on public.attachment_deletions from public, anon, authenticated;
grant select, delete on public.attachment_deletions to service_role;

create or replace function public.queue_attachment_deletion()
returns trigger language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
begin
  insert into public.attachment_deletions (object_id) values (old.id)
    on conflict do nothing;
  return old;
end;
$$;
drop trigger if exists attachment_deleted on public.trip_attachments;
create trigger attachment_deleted after delete on public.trip_attachments
  for each row execute function public.queue_attachment_deletion();

-- Serialize new attachment registration with departure, including when an
-- upload starts on another device while the owner is removing the editor.
create or replace function public.lock_attachment_membership()
returns trigger language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
begin
  if not exists (select 1 from public.trips where id = new.trip_id and owner_id = new.uploader_id) then
    perform 1 from public.trip_members where trip_id = new.trip_id
      and user_id = new.uploader_id and status = 'accepted' for key share;
    if not found then raise exception 'Active trip membership required'; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists attachment_membership on public.trip_attachments;
create trigger attachment_membership before insert on public.trip_attachments
  for each row execute function public.lock_attachment_membership();

create or replace function public.finish_trip_membership()
returns trigger language plpgsql security definer set search_path = pg_catalog, pg_temp
as $$
declare
  trip_owner uuid;
begin
  select owner_id into trip_owner from public.trips where id = old.trip_id;
  -- A parent trip deletion cascades all attachments separately.
  if trip_owner is null or trip_owner = old.user_id then return old; end if;
  perform 1 from public.trip_attachments
    where trip_id = old.trip_id and uploader_id = old.user_id for update;
  update public.trip_attachments set uploader_id = trip_owner
    where trip_id = old.trip_id and uploader_id = old.user_id and shared;
  delete from public.trip_attachments
    where trip_id = old.trip_id and uploader_id = old.user_id and not shared;
  return old;
end;
$$;
drop trigger if exists editor_departed on public.trip_members;
create trigger editor_departed after delete on public.trip_members
  for each row when (old.status = 'accepted') execute function public.finish_trip_membership();

