-- Uniwaka: TEST DATA ONLY. Two permanent demo accounts you can sign in as, one for each side:
--
--   demo-rider@uniwaka.demo   "Test Rider"   (Mt Albert, usual spot Mt Albert shops)
--   demo-driver@uniwaka.demo  "Test Driver"  (Mt Eden, usual spot Mt Eden Village)
--
-- The accounts are kept between runs (and keep their passwords); only their demo trips are
-- replaced, with dates relative to now. test_rides.sql leaves them alone (it only removes
-- @uniwaka.test members), and my_trips.sql never picks them as "you".
--
-- Passwords are never stored here. Set one for each account in a terminal (typed privately):
--   npm run set-password -- demo-rider@uniwaka.demo
--   npm run set-password -- demo-driver@uniwaka.demo
-- Sign in with them while the app uses password sign-in (EXPO_PUBLIC_PASSWORD_SIGN_IN=true).
--
-- Ids start with 00000000-de70- : 0000 accounts, 1000 trips, 2000 seat requests.
-- Re-run it (npm run seed) to move the "happening now" ride to 45 minutes from then.
-- To remove everything: delete from auth.users where email like '%@uniwaka.demo';

begin;

create or replace function pg_temp.demo_id(kind int, n int) returns uuid
language sql immutable as $$
  select ('00000000-de70-' || kind || '000-0000-' || lpad(n::text, 12, '0'))::uuid
$$;

create or replace function pg_temp.nz_at(day int, at time) returns timestamptz
language sql stable as $$
  select ((now() at time zone 'Pacific/Auckland')::date + day + at) at time zone 'Pacific/Auckland'
$$;

-- ---------------------------------------------------------------------------
-- Accounts (created once; a re-run never touches an existing account or its password)
-- ---------------------------------------------------------------------------
create temporary table demo_accounts (n int, email text, name text, neighborhood text, route_from text)
  on commit drop;
insert into demo_accounts values
  (1, 'demo-rider@uniwaka.demo',  'Test Rider',  'Mt Albert', 'Mt Albert shops'),
  (2, 'demo-driver@uniwaka.demo', 'Test Driver', 'Mt Eden',   'Mt Eden Village');

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  -- Supabase Auth expects these to be empty strings, not null, for accounts that sign in
  confirmation_token, recovery_token, email_change_token_new, email_change
)
select
  pg_temp.demo_id(0, n), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  email, '', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(),
  '', '', '', ''
from demo_accounts
on conflict (id) do nothing;

insert into auth.identities (id, user_id, provider_id, provider, identity_data, created_at, updated_at)
select
  gen_random_uuid(), pg_temp.demo_id(0, n), pg_temp.demo_id(0, n)::text, 'email',
  jsonb_build_object('sub', pg_temp.demo_id(0, n)::text, 'email', email, 'email_verified', true),
  now(), now()
from demo_accounts
on conflict (provider_id, provider) do nothing;

insert into public.profiles (id, name, neighborhood, route_from, route_to)
select pg_temp.demo_id(0, n), name, neighborhood, route_from, 'Unitec'
from demo_accounts
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Demo trips (replaced on every run). Deleting trips cascades to seat requests and chat.
-- ---------------------------------------------------------------------------
delete from public.trips where id::text like '00000000-de70-1%';

insert into public.trips
  (id, kind, user_id, direction, place, lat, lng, depart_at, seats_total, notes, status)
select
  pg_temp.demo_id(1, n), kind, pg_temp.demo_id(0, owner), dir, place, lat, lng,
  pg_temp.nz_at(day, at), seats, notes, 'open'
from (values
  -- Test Driver's rides (from Mt Eden, so Mt Albert shops is on the way)
  (1, 'offer',   2, 'toCampus',   'Mt Eden Village',   -36.8786, 174.757, 1, '08:30'::time, 3,    'Grey hatchback, I’ll wait by the bus stop.'),
  (2, 'offer',   2, 'fromCampus', 'Kingsland station', -36.872,  174.744, 2, '16:30'::time, 3,    null),
  (3, 'offer',   2, 'toCampus',   'Mt Eden Village',   -36.8786, 174.757, 3, '09:00'::time, 3,    null),
  -- Test Rider's lift request (shows on the map in Test Driver's Driver view)
  (4, 'request', 1, 'toCampus',   'Mt Albert shops',   -36.884,  174.721, 4, '08:30'::time, null, null)
) as t(n, kind, owner, dir, place, lat, lng, day, at, seats, notes);

-- A ride happening right now (arrives at Unitec 45 min after this runs), so "Start trip" and
-- following the car can be tried straight away: Test Driver starts it, Test Rider follows.
insert into public.trips
  (id, kind, user_id, direction, place, lat, lng, depart_at, seats_total, notes, status)
values
  (pg_temp.demo_id(1, 5), 'offer', pg_temp.demo_id(0, 2), 'toCampus', 'Mt Eden Village',
   -36.8786, 174.757, date_trunc('minute', now()) + interval '45 minutes', 3,
   'Demo trip happening now.', 'open');

insert into public.seat_requests (id, trip_id, rider_id, status, pickup_place, pickup_lat, pickup_lng)
values
  -- Tomorrow: Test Rider is accepted, so they can chat
  (pg_temp.demo_id(2, 1), pg_temp.demo_id(1, 1), pg_temp.demo_id(0, 1), 'accepted',
   'Mt Albert shops', -36.884, 174.721),
  -- Now: Test Rider is accepted on the ride happening now
  (pg_temp.demo_id(2, 3), pg_temp.demo_id(1, 5), pg_temp.demo_id(0, 1), 'accepted',
   'Mt Albert shops', -36.884, 174.721),
  -- In 3 days: Test Rider is waiting, so Test Driver has a request to accept in 🔔
  (pg_temp.demo_id(2, 2), pg_temp.demo_id(1, 3), pg_temp.demo_id(0, 1), 'pending',
   'Mt Albert shops', -36.884, 174.721);
-- In 2 days (going home): no requests yet, so Test Rider can try "Request a seat"

insert into public.messages (trip_id, sender_id, body, created_at)
values
  (pg_temp.demo_id(1, 1), pg_temp.demo_id(0, 2), 'Hi! I’ll pick you up at Mt Albert shops tomorrow.', now() - interval '30 minutes'),
  (pg_temp.demo_id(1, 1), pg_temp.demo_id(0, 1), 'Great, thanks! I’ll be outside the bakery.', now() - interval '20 minutes');

commit;
