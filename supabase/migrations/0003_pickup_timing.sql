-- Uniwaka: pickup spots and timing safeguards for drivers.
-- Run after 0002_trips.sql in Supabase dashboard → SQL Editor.
--
-- A trip's depart_at is the time AT UNITEC: arrival for toCampus, leaving time for fromCampus.
-- Picking riders up adds time, so for toCampus the driver must leave earlier to keep that arrival.
-- To protect volunteer drivers:
--   * each ride has a notice period: requests close notice_min before the driver would leave;
--   * each ride has a cap on the extra time pickups may add (max_extra_min, in total);
--   * seat requests now go through request_seat(), which enforces both. Direct inserts are removed.
-- Times are straight-line estimates (km × 1.3 road factor at 30 km/h, plus 2 min per stop), the same
-- formula as src/utils/timing.ts. Keep the two in sync.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------

alter table public.trips
  add column if not exists notice_min int not null default 30 check (notice_min between 0 and 1440),
  add column if not exists max_extra_min int not null default 10 check (max_extra_min between 0 and 60);

-- Where the rider is picked up (toCampus) or dropped off (fromCampus). Null = at the ride's own spot.
alter table public.seat_requests
  add column if not exists pickup_place text check (char_length(pickup_place) between 2 and 80),
  add column if not exists pickup_lat double precision check (pickup_lat between -90 and 90),
  add column if not exists pickup_lng double precision check (pickup_lng between -180 and 180);

-- ---------------------------------------------------------------------------
-- Timing helpers
-- ---------------------------------------------------------------------------

-- Estimated driving minutes between two points
create or replace function public.drive_min(lat1 double precision, lng1 double precision,
                                            lat2 double precision, lng2 double precision)
returns double precision
language sql immutable
set search_path = ''
as $$
  select 2 * 6371 * asin(sqrt(
           power(sin(radians(lat2 - lat1) / 2), 2) +
           cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
         )) * 1.3 / 30 * 60
$$;

-- Planned minutes for a ride with its accepted riders, plus an optional extra rider.
-- Stops are visited in order of distance from the start (driver's spot to campus, or campus to
-- the driver's spot). Returns the direct drive and the total including stops.
create or replace function public.ride_minutes(p_trip uuid,
                                               p_extra_lat double precision default null,
                                               p_extra_lng double precision default null,
                                               out direct_min double precision,
                                               out total_min double precision)
language plpgsql stable
set search_path = ''
as $$
declare
  campus_lat constant double precision := -36.8797;
  campus_lng constant double precision := 174.707;
  v_trip public.trips;
  s_lat double precision; s_lng double precision; e_lat double precision; e_lng double precision;
  p_lat double precision; p_lng double precision;
  stop record;
begin
  select * into v_trip from public.trips where id = p_trip;
  if v_trip.direction = 'toCampus' then
    s_lat := v_trip.lat; s_lng := v_trip.lng; e_lat := campus_lat; e_lng := campus_lng;
  else
    s_lat := campus_lat; s_lng := campus_lng; e_lat := v_trip.lat; e_lng := v_trip.lng;
  end if;

  direct_min := public.drive_min(s_lat, s_lng, e_lat, e_lng);
  total_min := 0;
  p_lat := s_lat; p_lng := s_lng;
  for stop in
    select lat, lng from (
      select r.pickup_lat as lat, r.pickup_lng as lng
      from public.seat_requests r
      where r.trip_id = p_trip and r.status = 'accepted' and r.pickup_lat is not null
      union all
      select p_extra_lat, p_extra_lng where p_extra_lat is not null
    ) stops
    order by public.drive_min(s_lat, s_lng, lat, lng)
  loop
    total_min := total_min + public.drive_min(p_lat, p_lng, stop.lat, stop.lng) + 2;
    p_lat := stop.lat; p_lng := stop.lng;
  end loop;
  total_min := total_min + public.drive_min(p_lat, p_lng, e_lat, e_lng);
end;
$$;

-- ---------------------------------------------------------------------------
-- Requesting a seat: only through this function
-- ---------------------------------------------------------------------------

drop policy if exists "Riders can request a seat" on public.seat_requests;

create or replace function public.request_seat(p_trip uuid,
                                               p_place text,
                                               p_lat double precision,
                                               p_lng double precision)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_taken int;
  v_mins record;
  v_leave timestamptz;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;

  select * into v_trip from public.trips where id = p_trip for update;
  if v_trip.id is null or v_trip.kind <> 'offer' then raise exception 'Ride not found'; end if;
  if v_trip.user_id = auth.uid() then raise exception 'This is your own ride'; end if;
  if exists (select 1 from public.seat_requests where trip_id = p_trip and rider_id = auth.uid()) then
    raise exception 'You''ve already asked to join this ride';
  end if;

  select count(*) into v_taken from public.seat_requests where trip_id = p_trip and status = 'accepted';
  if v_taken >= v_trip.seats_total then raise exception 'This ride is full'; end if;

  -- Extra time with this rider added, against the driver's limit (half a minute of rounding slack)
  select * into v_mins from public.ride_minutes(p_trip, p_lat, p_lng);
  if v_mins.total_min - v_mins.direct_min > v_trip.max_extra_min + 0.5 then
    raise exception 'Picking you up would add more time than this driver can spare';
  end if;

  -- Requests close notice_min before the driver would have to leave
  v_leave := case when v_trip.direction = 'toCampus'
                  then v_trip.depart_at - make_interval(secs => v_mins.total_min * 60)
                  else v_trip.depart_at end;
  if now() > v_leave - make_interval(mins => v_trip.notice_min) then
    raise exception 'Requests for this ride have closed';
  end if;

  insert into public.seat_requests (trip_id, rider_id, status, pickup_place, pickup_lat, pickup_lng)
  values (p_trip, auth.uid(), 'pending', p_place, p_lat, p_lng)
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Offering a lift: the ride now starts at the driver's own spot, and the rider is picked up
-- at theirs. (Before, the ride was created at the rider's spot.)
-- ---------------------------------------------------------------------------

drop function if exists public.offer_lift(uuid, int);

create or replace function public.offer_lift(p_request_trip uuid,
                                             p_seats int default 3,
                                             p_place text default null,
                                             p_lat double precision default null,
                                             p_lng double precision default null)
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
  values ('offer', auth.uid(), v_need.direction,
          coalesce(p_place, v_need.place), coalesce(p_lat, v_need.lat), coalesce(p_lng, v_need.lng),
          v_need.depart_at, greatest(1, least(p_seats, 6)))
  returning id into v_ride;

  insert into public.seat_requests (trip_id, rider_id, status, pickup_place, pickup_lat, pickup_lng)
  values (v_ride, v_need.user_id, 'accepted', v_need.place, v_need.lat, v_need.lng);
  update public.trips set status = 'matched' where id = v_need.id;
  return v_ride;
end;
$$;

revoke all on function public.request_seat(uuid, text, double precision, double precision) from public, anon;
revoke all on function public.offer_lift(uuid, int, text, double precision, double precision) from public, anon;
grant execute on function public.request_seat(uuid, text, double precision, double precision) to authenticated;
grant execute on function public.offer_lift(uuid, int, text, double precision, double precision) to authenticated;
grant execute on function public.drive_min(double precision, double precision, double precision, double precision) to authenticated;
grant execute on function public.ride_minutes(uuid, double precision, double precision) to authenticated;
