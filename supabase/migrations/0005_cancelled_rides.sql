-- Uniwaka: cancelled rides stay visible to their riders.
-- Run after 0004_routed_timing.sql in Supabase dashboard → SQL Editor (or `npm run sql -- <this file>`).
--
-- Before: a driver cancelling a ride deleted it, and its riders' seats silently vanished.
-- Now: a ride that has seat requests is marked cancelled (cancelled_at) instead, so riders see
-- "Cancelled by driver" and can remove it themselves. A ride with no requests is still deleted.
-- Drivers set cancelled_at through the existing "Members can edit own trips" update policy.
-- Requests and accepts on a cancelled ride are refused.

alter table public.trips
  add column if not exists cancelled_at timestamptz;

-- request_seat: as in 0004, plus refusing cancelled rides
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
  if v_trip.cancelled_at is not null then raise exception 'This ride was cancelled by the driver'; end if;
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

-- accept_seat_request: as in 0002, plus refusing cancelled rides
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
  if v_trip.cancelled_at is not null then raise exception 'This ride was cancelled'; end if;

  select count(*) into v_taken from public.seat_requests
  where trip_id = v_trip.id and status = 'accepted';
  if v_taken >= v_trip.seats_total then raise exception 'This ride is full'; end if;

  update public.seat_requests set status = 'accepted' where id = p_request;
end;
$$;
