-- Uniwaka: the app now times rides on real roads (OSRM routes plus a rush-hour factor, see
-- src/utils/timing.ts and src/utils/routing.ts). The database can't call the routing server, so
-- request_seat() keeps its straight-line estimate as a lenient backstop only: it still stops
-- requests that are clearly too late or too far off the route, but never refuses one the app
-- shows as open. The precise checks happen in the app.
-- Run after 0003_pickup_timing.sql in Supabase dashboard → SQL Editor.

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

  -- Backstop: well over the driver's extra-time limit (twice it, plus 3 min of slack)
  select * into v_mins from public.ride_minutes(p_trip, p_lat, p_lng);
  if v_mins.total_min - v_mins.direct_min > v_trip.max_extra_min * 2 + 3 then
    raise exception 'Picking you up would add more time than this driver can spare';
  end if;

  -- Backstop: requests close notice_min before the driver leaves. Counts only half the direct
  -- drive and no pickups, so it's never earlier than the app's cutoff.
  v_leave := case when v_trip.direction = 'toCampus'
                  then v_trip.depart_at - make_interval(secs => v_mins.direct_min * 0.5 * 60)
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
