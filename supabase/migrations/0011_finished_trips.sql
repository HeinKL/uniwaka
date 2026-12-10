-- When the driver tapped "Finish trip". A finished ride counts as done: it no longer offers
-- Start trip and shows as a past trip. Set by the driver through the existing
-- "Members can edit own trips" update policy.
alter table public.trips add column if not exists finished_at timestamptz;
