-- Uniwaka: who may create an account.
--
-- Sign-in is by emailed code (supabase.auth.signInWithOtp). The first code creates the account,
-- so this "Before User Created" auth hook decides who may join:
--   * anyone whose email domain is in signup_allowed_domains (unitec.ac.nz), or
--   * anyone listed in signup_testers (e.g. a test account or an app-store reviewer), or
--   * anyone at all while signup_settings.open_signup is true (the testing phase).
--
-- Existing accounts can always sign in; the hook only runs when a new account is created.
-- Seeded test members are inserted straight into auth.users, so they skip it too.
--
-- After running this file, turn the hook on in the dashboard:
--   Authentication → Hooks → Add hook → "Before User Created" → Postgres →
--   schema public, function hook_before_user_created.
--
-- At launch, allow Unitec emails only:
--   update public.signup_settings set open_signup = false;

-- ---------------------------------------------------------------------------
-- Settings and allow lists (readable only by the auth server, never by the app)
-- ---------------------------------------------------------------------------
create table if not exists public.signup_settings (
  id boolean primary key default true check (id), -- exactly one row
  open_signup boolean not null default false
);
insert into public.signup_settings (id, open_signup) values (true, true)
on conflict (id) do nothing;

create table if not exists public.signup_allowed_domains (
  domain text primary key check (domain = lower(domain))
);
insert into public.signup_allowed_domains (domain) values ('unitec.ac.nz')
on conflict do nothing;

create table if not exists public.signup_testers (
  email text primary key check (email = lower(email)),
  note text
);

alter table public.signup_settings enable row level security;
alter table public.signup_allowed_domains enable row level security;
alter table public.signup_testers enable row level security;

-- No policies for anon/authenticated: the app can't read or change these lists.
revoke all on public.signup_settings, public.signup_allowed_domains, public.signup_testers
  from anon, authenticated;

grant usage on schema public to supabase_auth_admin;
grant select on public.signup_settings, public.signup_allowed_domains, public.signup_testers
  to supabase_auth_admin;

drop policy if exists "auth server reads" on public.signup_settings;
create policy "auth server reads" on public.signup_settings
  for select to supabase_auth_admin using (true);
drop policy if exists "auth server reads" on public.signup_allowed_domains;
create policy "auth server reads" on public.signup_allowed_domains
  for select to supabase_auth_admin using (true);
drop policy if exists "auth server reads" on public.signup_testers;
create policy "auth server reads" on public.signup_testers
  for select to supabase_auth_admin using (true);

-- ---------------------------------------------------------------------------
-- The hook. Returns {} to allow, or an error whose message the app shows as is.
-- ---------------------------------------------------------------------------
create or replace function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
as $$
declare
  addr text := lower(trim(coalesce(event -> 'user' ->> 'email', '')));
  dom text := split_part(addr, '@', 2);
begin
  if (select open_signup from public.signup_settings where id)
    or exists (select 1 from public.signup_allowed_domains d where d.domain = dom)
    or exists (select 1 from public.signup_testers t where t.email = addr)
  then
    return '{}'::jsonb;
  end if;

  return jsonb_build_object(
    'error', jsonb_build_object(
      'http_code', 403,
      'message', 'Please use your Unitec email (ending in @unitec.ac.nz).'
    )
  );
end;
$$;

grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
revoke execute on function public.hook_before_user_created(jsonb) from authenticated, anon, public;
