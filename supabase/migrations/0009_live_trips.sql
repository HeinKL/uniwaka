-- Uniwaka: live trips. While a driver has their trip open, their phone shares its position
-- (and which riders they've picked up) so the riders they accepted can follow the car.
-- One row per ride, only while the trip runs: the app deletes it when the driver ends the trip.
-- Only the driver can write it, only around the ride's time, and only the driver and accepted
-- riders can read it (the same people as the ride's chat: in_ride_chat() from 0008).
-- Apply with: npm run sql -- supabase/migrations/0009_live_trips.sql

create table if not exists public.trip_live (
  trip_id uuid primary key references public.trips (id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  -- Direction of travel in degrees (0 = north), when the phone knows it
  heading double precision check (heading is null or heading between 0 and 360),
  -- Riders already picked up (to Unitec) or dropped off (from Unitec)
  done_riders uuid[] not null default '{}',
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.trip_live enable row level security;

-- The caller drives this ride, it isn't cancelled, and it's around its time (3 hours either
-- side of the time at Unitec), so a forgotten trip can't keep sharing for days.
create or replace function public.can_share_trip(p_trip uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.trips t
    where t.id = p_trip
      and t.kind = 'offer'
      and t.user_id = (select auth.uid())
      and t.cancelled_at is null
      and now() between t.depart_at - interval '3 hours' and t.depart_at + interval '3 hours'
  );
$$;

revoke all on function public.can_share_trip(uuid) from public, anon;
grant execute on function public.can_share_trip(uuid) to authenticated;

drop policy if exists "Driver and accepted riders can follow a live trip" on public.trip_live;
create policy "Driver and accepted riders can follow a live trip"
  on public.trip_live for select to authenticated
  using (public.in_ride_chat(trip_id));

drop policy if exists "Driver can start sharing" on public.trip_live;
create policy "Driver can start sharing"
  on public.trip_live for insert to authenticated
  with check (public.can_share_trip(trip_id));

drop policy if exists "Driver can update sharing" on public.trip_live;
create policy "Driver can update sharing"
  on public.trip_live for update to authenticated
  using (public.can_share_trip(trip_id))
  with check (public.can_share_trip(trip_id));

-- Ending the trip is always allowed for the driver, even after the time window
drop policy if exists "Driver can stop sharing" on public.trip_live;
create policy "Driver can stop sharing"
  on public.trip_live for delete to authenticated
  using (exists (
    select 1 from public.trips t where t.id = trip_id and t.user_id = (select auth.uid())
  ));

drop trigger if exists trip_live_block_banned on public.trip_live;
create trigger trip_live_block_banned before insert or update on public.trip_live
  for each row execute function public.block_banned();

-- Riders see the car move through Realtime (which applies the select policy per subscriber)
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trip_live'
  ) then
    alter publication supabase_realtime add table public.trip_live;
  end if;
end;
$$;
