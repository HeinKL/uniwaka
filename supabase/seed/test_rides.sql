-- Uniwaka: TEST DATA ONLY. Fake members with ride offers (and a few lift requests) around Unitec.
-- Run in Supabase dashboard → SQL Editor, after the migrations (including 0003_pickup_timing.sql). Safe to re-run: it removes the
-- previous test data first, and departure times are relative to "now" in Auckland, so re-run it
-- whenever the rides have gone past.
--
-- The test members are auth users with no password, so nobody can sign in as them.
-- Their ids all start with 00000000-7e57- and their emails end in @uniwaka.test.
-- To remove everything, run only the "Clean up" statement below.

begin;

-- ---------------------------------------------------------------------------
-- Clean up (deleting the users cascades to profiles, trips and seat requests)
-- ---------------------------------------------------------------------------
delete from auth.users where email like '%@uniwaka.test';

-- ---------------------------------------------------------------------------
-- Test members
-- ---------------------------------------------------------------------------
create temporary table test_members (n int, name text, neighborhood text, route_from text) on commit drop;
insert into test_members values
  (1, 'Aroha Ngata',     'Henderson',    'Henderson station'),
  (2, 'James Chen',      'Ponsonby',     'Ponsonby Road'),
  (3, 'Priya Sharma',    'Mt Eden',      'Mt Eden Village'),
  (4, 'Tom Fifita',      'New Lynn',     'New Lynn station'),
  (5, 'Sophie Walker',   'Grey Lynn',    'Grey Lynn shops'),
  (6, 'Mere Tuhoe',      'Onehunga',     'Onehunga Mall'),
  (7, 'Daniel Kim',      'Mt Roskill',   'Mt Roskill shops'),
  (8, 'Hannah Lewis',    'Kingsland',    'Kingsland station'),
  -- Riders (for Driving mode)
  (9, 'Leilani Faleolo', 'Avondale',     'Avondale shops'),
  (10, 'Ben Murray',     'Pt Chevalier', 'Pt Chevalier shops'),
  (11, 'Ana Lopez',      'Sandringham',  'Sandringham Road');

-- Stable, recognisable ids: 00000000-7e57-0000-0000-0000000000NN
create or replace function pg_temp.test_id(n int) returns uuid
language sql immutable as $$
  select ('00000000-7e57-0000-0000-' || lpad(n::text, 12, '0'))::uuid
$$;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select
  pg_temp.test_id(n), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  'test-' || n || '@uniwaka.test', '',
  now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()
from test_members;

insert into public.profiles (id, name, neighborhood, route_from, route_to)
select pg_temp.test_id(n), name, neighborhood, route_from, 'Unitec'
from test_members;

-- ---------------------------------------------------------------------------
-- Ride offers. `day` is days from today and `at` is the Auckland time of day.
-- ---------------------------------------------------------------------------

-- Auckland wall-clock time on a given day from today, as a timestamptz
create or replace function pg_temp.nz_at(day int, at time) returns timestamptz
language sql stable as $$
  select ((now() at time zone 'Pacific/Auckland')::date + day + at) at time zone 'Pacific/Auckland'
$$;

insert into public.trips
  (kind, user_id, direction, place, lat, lng, depart_at, seats_total, repeat_weekly, notes)
select 'offer', pg_temp.test_id(m), dir, place, lat, lng, pg_temp.nz_at(day, at), seats, weekly, notes
from (values
  -- West: passes New Lynn and Avondale on the way in
  (1, 'toCampus',   'Henderson station',  -36.881,   174.631,  0, '17:30'::time, 3, false, null),
  (1, 'toCampus',   'Henderson station',  -36.881,   174.631,  1, '07:30'::time, 3, true,  'Leaving from the station car park, Railside Ave side.'),
  (1, 'fromCampus', 'Henderson station',  -36.881,   174.631,  1, '16:30'::time, 3, true,  null),
  (4, 'toCampus',   'New Lynn station',   -36.908,   174.6845, 1, '08:00'::time, 2, false, 'Small hatchback, room for a backpack each.'),
  (4, 'fromCampus', 'New Lynn station',   -36.908,   174.6845, 2, '15:00'::time, 2, false, null),
  -- Central / inner west: passes Grey Lynn, Westmere and Pt Chevalier
  (2, 'toCampus',   'Ponsonby Road',      -36.856,   174.744,  1, '08:30'::time, 4, false, null),
  (2, 'fromCampus', 'Ponsonby Road',      -36.856,   174.744,  0, '18:00'::time, 4, false, 'Heading back via Great North Rd.'),
  (5, 'toCampus',   'Grey Lynn shops',    -36.86,    174.733,  2, '09:00'::time, 3, true,  null),
  (8, 'toCampus',   'Kingsland station',  -36.872,   174.744,  1, '08:00'::time, 2, false, null),
  (8, 'fromCampus', 'Kingsland station',  -36.872,   174.744,  1, '17:00'::time, 2, false, null),
  -- South / south-east: passes Sandringham and Mt Albert
  (3, 'toCampus',   'Mt Eden Village',    -36.8786,  174.757,  1, '07:00'::time, 3, false, 'Meet outside the library.'),
  (3, 'fromCampus', 'Mt Eden Village',    -36.8786,  174.757,  2, '16:00'::time, 3, false, null),
  (6, 'toCampus',   'Onehunga Mall',      -36.923,   174.7845, 1, '08:30'::time, 4, true,  null),
  (7, 'toCampus',   'Mt Roskill shops',   -36.905,   174.738,  0, '19:00'::time, 2, false, 'Evening class run.'),
  (7, 'fromCampus', 'Mt Roskill shops',   -36.905,   174.738,  3, '12:00'::time, 2, false, null),
  -- A custom pinned spot (not a quick-pick place)
  (5, 'fromCampus', 'Corner of Richmond Rd & Surrey Cres', -36.8628, 174.7365, 3, '16:30'::time, 3, false, null)
) as o(m, dir, place, lat, lng, day, at, seats, weekly, notes);

-- A couple of seats already taken, so seat counts vary
insert into public.seat_requests (trip_id, rider_id, status, pickup_place, pickup_lat, pickup_lng)
select t.id, pg_temp.test_id(r.rider), r.status, r.pickup, r.plat, r.plng
from (values
  (1, '07:30'::time, 9,  'accepted', 'Avondale shops',     -36.8965, 174.6935),
  (2, '08:30'::time, 10, 'accepted', 'Pt Chevalier shops', -36.8655, 174.7105),
  (2, '08:30'::time, 11, 'pending',  'Grey Lynn shops',    -36.86,   174.733)
) as r(driver, at, rider, status, pickup, plat, plng)
join public.trips t
  on t.user_id = pg_temp.test_id(r.driver)
  and t.kind = 'offer'
  and t.depart_at = pg_temp.nz_at(1, r.at);

-- ---------------------------------------------------------------------------
-- Lift requests (show up for you in Driving mode)
-- ---------------------------------------------------------------------------
insert into public.trips (kind, user_id, direction, place, lat, lng, depart_at)
select 'request', pg_temp.test_id(m), dir, place, lat, lng, pg_temp.nz_at(day, at)
from (values
  (9,  'toCampus',   'Avondale shops',     -36.8965, 174.6935, 1, '08:00'::time),
  (10, 'toCampus',   'Pt Chevalier shops', -36.8655, 174.7105, 1, '08:30'::time),
  (11, 'fromCampus', 'Sandringham Road',   -36.889,  174.737,  1, '16:30'::time),
  (10, 'fromCampus', 'Pt Chevalier shops', -36.8655, 174.7105, 2, '17:00'::time)
) as q(m, dir, place, lat, lng, day, at);

commit;

-- Check what was added:
-- select p.name, t.kind, t.direction, t.place, t.depart_at at time zone 'Pacific/Auckland' as nz_time, t.seats_total
-- from public.trips t join public.profiles p on p.id = t.user_id
-- where p.id::text like '00000000-7e57-%' order by t.depart_at;
