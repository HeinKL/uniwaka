-- Uniwaka: trips (ride offers and ride requests) and seat requests.
-- Every trip goes to or from Unitec, so a trip stores only its direction and the other end.
-- Run after 0001_profiles.sql in Supabase dashboard → SQL Editor.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  -- offer = a driver offering seats; request = a rider asking for a lift
  kind text not null check (kind in ('offer', 'request')),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  direction text not null check (direction in ('toCampus', 'fromCampus')),
  -- The non-campus end: pickup spot (to campus) or drop-off area (from campus)
  place text not null check (char_length(place) between 2 and 80),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  depart_at timestamptz not null,
  -- Offers only
  seats_total int check (seats_total between 1 and 6),
  repeat_weekly boolean not null default false,
  notes text check (char_length(notes) <= 280),
  -- Requests become 'matched' when a driver offers a lift
  status text not null default 'open' check (status in ('open', 'matched')),
  created_at timestamptz not null default now(),
  constraint offer_has_seats check (kind <> 'offer' or seats_total is not null)
);

create index if not exists trips_depart_at_idx on public.trips (depart_at);
create index if not exists trips_user_id_idx on public.trips (user_id);

create table if not exists public.seat_requests (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  rider_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  thanked boolean not null default false,
  created_at timestamptz not null default now(),
  unique (trip_id, rider_id)
);

create index if not exists seat_requests_trip_id_idx on public.seat_requests (trip_id);

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.trips enable row level security;
alter table public.seat_requests enable row level security;

-- Signed-in members see all trips (needed for the map and seat counts).
create policy "Members can read trips"
  on public.trips for select to authenticated using (true);

create policy "Members can create own trips"
  on public.trips for insert to authenticated
  with check ((select auth.uid()) = user_id and status = 'open');

create policy "Members can edit own trips"
  on public.trips for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Members can delete own trips"
  on public.trips for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Seat requests are visible to members (shows who is riding and how many seats are left).
create policy "Members can read seat requests"
  on public.seat_requests for select to authenticated using (true);

-- Riders can only ask for a seat for themselves, as 'pending', on someone else's open offer.
create policy "Riders can request a seat"
  on public.seat_requests for insert to authenticated
  with check (
    (select auth.uid()) = rider_id
    and status = 'pending'
    and thanked = false
    and exists (
      select 1 from public.trips t
      where t.id = trip_id and t.kind = 'offer' and t.user_id <> (select auth.uid())
    )
  );

-- Riders can withdraw their own request; drivers can decline requests on their trips.
create policy "Rider or driver can remove a seat request"
  on public.seat_requests for delete to authenticated
  using (
    (select auth.uid()) = rider_id
    or exists (select 1 from public.trips t where t.id = trip_id and t.user_id = (select auth.uid()))
  );

-- No update policy: accepting and thanking go through the functions below,
-- so a rider can't accept their own request.

-- ---------------------------------------------------------------------------
-- Functions (run with owner rights, check the caller themselves)
-- ---------------------------------------------------------------------------

-- Driver accepts a pending seat request, if a seat is still free.
create or replace function public.accept_seat_request(p_request uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_taken int;
begin
  select t.* into v_trip
  from public.seat_requests r join public.trips t on t.id = r.trip_id
  where r.id = p_request
  for update of t;

  if v_trip.id is null then raise exception 'Seat request not found'; end if;
  if v_trip.user_id <> auth.uid() then raise exception 'Only the driver can accept'; end if;

  select count(*) into v_taken from public.seat_requests
  where trip_id = v_trip.id and status = 'accepted';
  if v_taken >= v_trip.seats_total then raise exception 'This ride is full'; end if;

  update public.seat_requests set status = 'accepted' where id = p_request;
end;
$$;

-- Rider thanks the driver after a trip they rode in.
create or replace function public.thank_driver(p_request uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.seat_requests
  set thanked = true
  where id = p_request and rider_id = auth.uid() and status = 'accepted';
  if not found then raise exception 'Nothing to thank for'; end if;
end;
$$;

-- Driver offers a lift to a rider's open request: creates the driver's ride
-- with the rider already on board, and marks the request matched. Returns the new ride id.
create or replace function public.offer_lift(p_request_trip uuid, p_seats int default 3)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_need public.trips;
  v_ride uuid;
begin
  select * into v_need from public.trips where id = p_request_trip for update;
  if v_need.id is null or v_need.kind <> 'request' then raise exception 'Request not found'; end if;
  if v_need.status <> 'open' then raise exception 'Someone has already offered this lift'; end if;
  if v_need.user_id = auth.uid() then raise exception 'You can''t offer yourself a lift'; end if;

  insert into public.trips (kind, user_id, direction, place, lat, lng, depart_at, seats_total)
  values ('offer', auth.uid(), v_need.direction, v_need.place, v_need.lat, v_need.lng, v_need.depart_at, greatest(1, least(p_seats, 6)))
  returning id into v_ride;

  insert into public.seat_requests (trip_id, rider_id, status) values (v_ride, v_need.user_id, 'accepted');
  update public.trips set status = 'matched' where id = v_need.id;
  return v_ride;
end;
$$;

revoke all on function public.accept_seat_request(uuid) from public, anon;
revoke all on function public.thank_driver(uuid) from public, anon;
revoke all on function public.offer_lift(uuid, int) from public, anon;
grant execute on function public.accept_seat_request(uuid) to authenticated;
grant execute on function public.thank_driver(uuid) to authenticated;
grant execute on function public.offer_lift(uuid, int) to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: let the app hear about new trips and seat requests live
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table public.trips, public.seat_requests;
