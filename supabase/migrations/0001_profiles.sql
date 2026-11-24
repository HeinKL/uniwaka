-- Uniwaka: member profiles, one row per auth user.
-- Run in Supabase dashboard → SQL Editor (or `supabase db push` with the CLI).

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  neighborhood text not null,
  route_from text not null,
  route_to text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Signed-in members can see each other's profiles (needed to show drivers and riders).
create policy "Members can read profiles"
  on public.profiles for select
  to authenticated
  using (true);

-- Each member can only create and edit their own profile.
create policy "Members can insert own profile"
  on public.profiles for insert
  to authenticated
  with check ((select auth.uid()) = id);

create policy "Members can update own profile"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function public.touch_updated_at();
