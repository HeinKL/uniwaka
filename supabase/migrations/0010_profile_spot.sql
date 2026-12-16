-- The exact pin of each member's usual spot, chosen on the map, from their location or by
-- address. route_from stays the name others see; null pins fall back to the named place.
alter table public.profiles
  add column if not exists route_from_lat double precision,
  add column if not exists route_from_lng double precision;

alter table public.profiles drop constraint if exists profiles_route_from_pin;
alter table public.profiles add constraint profiles_route_from_pin check (
  (route_from_lat is null and route_from_lng is null)
  or (route_from_lat between -48 and -34 and route_from_lng between 166 and 179)
);
