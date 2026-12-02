-- Uniwaka: TEST DATA ONLY. Gives YOUR account a week of trips, to try the Trips tab and its week strip.
-- Run in Supabase dashboard → SQL Editor, after supabase/seed/test_rides.sql (it uses those test members)
-- and migration 0003_pickup_timing.sql (it sets pickup spots).
-- Safe to re-run: it removes its own previous rows first; times are relative to "now" in Auckland.
--
-- "You" = the most recently signed-in account that isn't a test member. To pick someone else, change
-- the `demo_me` query below (e.g. `where email = 'you@example.com'`).
-- Every row it adds has an id starting with 00000000-7e57-1 (trips) or 00000000-7e57-2 (seats).
-- To remove them, run only the "Clean up" statements below.

begin;

-- ---------------------------------------------------------------------------
-- Clean up
-- ---------------------------------------------------------------------------
delete from public.seat_requests where id::text like '00000000-7e57-2%';
delete from public.trips where id::text like '00000000-7e57-1%';

-- ---------------------------------------------------------------------------
-- Who "you" are, and checks
-- ---------------------------------------------------------------------------
create temporary table demo_me on commit drop as
select u.id
from auth.users u
join public.profiles p on p.id = u.id
where u.email not like '%@uniwaka.test'
  and u.email not like '%@uniwaka.demo' -- the demo accounts have their own trips (test_accounts.sql)
order by u.last_sign_in_at desc nulls last
limit 1;

do $$
begin
  if not exists (select 1 from demo_me) then
    raise exception 'No signed-in member with a profile found. Sign in to the app and finish onboarding first.';
  end if;
  if not exists (select 1 from auth.users where email = 'test-1@uniwaka.test') then
    raise exception 'Test members not found. Run supabase/seed/test_rides.sql first.';
  end if;
end $$;

create or replace function pg_temp.me() returns uuid
language sql stable as $$ select id from demo_me $$;

create or replace function pg_temp.test_id(n int) returns uuid
language sql immutable as $$
  select ('00000000-7e57-0000-0000-' || lpad(n::text, 12, '0'))::uuid
$$;

-- Auckland wall-clock time on a given day from today (negative = past), as a timestamptz
create or replace function pg_temp.nz_at(day int, at time) returns timestamptz
language sql stable as $$
  select ((now() at time zone 'Pacific/Auckland')::date + day + at) at time zone 'Pacific/Auckland'
$$;

create or replace function pg_temp.trip_id(n int) returns uuid
language sql immutable as $$
  select ('00000000-7e57-1000-0000-' || lpad(n::text, 12, '0'))::uuid
$$;

create or replace function pg_temp.seat_id(n int) returns uuid
language sql immutable as $$
  select ('00000000-7e57-2000-0000-' || lpad(n::text, 12, '0'))::uuid
$$;

-- ---------------------------------------------------------------------------
-- Trips. owner 0 = you, otherwise a test member (1–8 drivers, 9–11 riders).
-- The time is the time at Unitec: arrival (toCampus) or leaving (fromCampus).
-- ---------------------------------------------------------------------------
insert into public.trips
  (id, kind, user_id, direction, place, lat, lng, depart_at, seats_total, repeat_weekly, notes, status)
select
  pg_temp.trip_id(n), kind,
  case when owner = 0 then pg_temp.me() else pg_temp.test_id(owner) end,
  dir, place, lat, lng, pg_temp.nz_at(day, at),
  case when kind = 'offer' then seats end, weekly, notes, 'open'
from (values
  -- Past: shared trips (they count towards "trips shared" and the weekly goal)
  (1,  'offer',   0, 'toCampus',   'Mt Albert shops',    -36.884,  174.721,  -1,  '08:30'::time, 3, false, null),
  (2,  'offer',   1, 'toCampus',   'Henderson station',  -36.881,  174.631,  -2,  '08:00'::time, 3, false, null),
  (3,  'offer',   0, 'fromCampus', 'Mt Albert shops',    -36.884,  174.721,  -3,  '16:30'::time, 3, false, null),
  (4,  'offer',   0, 'toCampus',   'Mt Albert shops',    -36.884,  174.721,  -8,  '08:30'::time, 3, false, null),
  (5,  'offer',   2, 'fromCampus', 'Ponsonby Road',      -36.856,  174.744,  -10, '17:00'::time, 4, false, null),
  -- Upcoming: your rides (from Mt Eden, so riders in Kingsland / Mt Albert / Sandringham are on the way)
  (6,  'offer',   0, 'toCampus',   'Mt Eden Village',    -36.8786, 174.757,  1,   '09:00'::time, 3, true,  'Meet by the bus stop on New North Rd.'),
  (7,  'offer',   0, 'fromCampus', 'Mt Eden Village',    -36.8786, 174.757,  2,   '16:30'::time, 2, false, null),
  (8,  'offer',   0, 'fromCampus', 'Sandringham Road',   -36.889,  174.737,  6,   '17:00'::time, 3, false, null),
  -- Upcoming: seats you've booked on other members' rides
  (9,  'offer',   8, 'fromCampus', 'Kingsland station',  -36.872,  174.744,  1,   '17:30'::time, 2, false, null),
  (10, 'offer',   3, 'toCampus',   'Mt Eden Village',    -36.8786, 174.757,  4,   '08:00'::time, 3, false, 'Meet outside the library.'),
  -- Upcoming: your lift request
  (11, 'request', 0, 'toCampus',   'Mt Albert shops',    -36.884,  174.721,  3,   '09:00'::time, null, false, null)
) as t(n, kind, owner, dir, place, lat, lng, day, at, seats, weekly, notes);

-- Tomorrow's ride allows 15 min for pickups, so Ben and Ana both fit ("Accept both").
-- (With the default 10 min, taking all three riders would be 10.6 min: over the limit.)
update public.trips set max_extra_min = 15 where id = pg_temp.trip_id(6);

-- ---------------------------------------------------------------------------
-- Seat requests. rider 0 = you. pickup = where the rider is picked up (to Unitec) or dropped
-- off (from Unitec); it sets the pickup times and the extra minutes the driver sees.
-- ---------------------------------------------------------------------------
insert into public.seat_requests
  (id, trip_id, rider_id, status, thanked, pickup_place, pickup_lat, pickup_lng)
select
  pg_temp.seat_id(n), pg_temp.trip_id(trip),
  case when rider = 0 then pg_temp.me() else pg_temp.test_id(rider) end,
  status, thanked, pickup, plat, plng
from (values
  -- Past
  (1,  1,  9,  'accepted', true,  'Mt Albert shops',   -36.884,  174.721),  -- Leilani rode with you, said thanks
  (2,  2,  0,  'accepted', false, 'Avondale shops',    -36.8965, 174.6935), -- you rode with Aroha (try "Say thanks")
  (3,  3,  10, 'accepted', false, 'Mt Albert shops',   -36.884,  174.721),  -- Ben rode home with you
  (4,  4,  11, 'accepted', true,  'Mt Albert shops',   -36.884,  174.721),  -- last week
  (5,  5,  0,  'accepted', true,  'Grey Lynn shops',   -36.86,   174.733),  -- you rode with James, already thanked
  -- Upcoming, on your rides
  (6,  6,  9,  'accepted', false, 'Mt Albert shops',   -36.884,  174.721),  -- 1 of 3 seats filled
  (7,  6,  10, 'pending',  false, 'Kingsland station', -36.872,  174.744),  -- waiting for you…
  (8,  6,  11, 'pending',  false, 'Sandringham Road',  -36.889,  174.737),  -- …both fit within 15 min: "Accept both"
  (9,  7,  9,  'pending',  false, 'Mt Albert shops',   -36.884,  174.721),  -- drop-off on your way home
  -- Upcoming, your seats on others' rides
  (10, 9,  0,  'pending',  false, 'Mt Albert shops',   -36.884,  174.721),  -- waiting for Hannah to accept
  (11, 10, 0,  'accepted', false, 'Mt Albert shops',   -36.884,  174.721)   -- Priya accepted you
) as s(n, trip, rider, status, thanked, pickup, plat, plng);

-- ---------------------------------------------------------------------------
-- Chat (needs migration 0008): a few messages on the two upcoming rides where someone is
-- accepted, so the 🔔 shows new messages. They're removed with their trips on the next run.
-- ---------------------------------------------------------------------------
insert into public.messages (trip_id, sender_id, body, created_at)
select
  pg_temp.trip_id(trip),
  case when sender = 0 then pg_temp.me() else pg_temp.test_id(sender) end,
  body, now() - make_interval(mins => ago)
from (values
  -- Your ride tomorrow, with Leilani
  (6,  9, 'Kia ora! I’ll be at Mt Albert shops by the bakery.', 40),
  (6,  9, 'Is it ok if I bring my laptop bag?', 38),
  -- Priya's ride, where you have a seat
  (10, 3, 'Hi! I’ll be outside the library in a silver Corolla.', 25),
  (10, 3, 'Text here if you’re running late 🙂', 24)
) as m(trip, sender, body, ago);

commit;

-- Check what was added:
-- select t.kind, t.direction, t.place, t.depart_at at time zone 'Pacific/Auckland' as nz_time,
--        (t.user_id = (select id from auth.users where email not like '%@uniwaka.test'
--                      order by last_sign_in_at desc nulls last limit 1)) as yours
-- from public.trips t where t.id::text like '00000000-7e57-1%' order by t.depart_at;
