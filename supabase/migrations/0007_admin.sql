-- Uniwaka: admin foundation — admins, bans, complaints (reports) and an audit log.
--
-- The admin dashboard is a separate website (admin/). It uses the same publishable key as the
-- app, so everything here is protected in the database:
--   * is_admin() is true only for people in public.admins who signed in with their second step
--     (an authenticator-app code, "aal2"). A stolen password alone isn't enough.
--   * Every admin change goes through a security definer function that checks is_admin() and
--     writes to admin_audit.
--
-- Make someone an admin (SQL Editor or `npm run sql`):
--   insert into public.admins (user_id, note)
--   select id, 'Project lead' from auth.users where email = 'someone@unitec.ac.nz';

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  note text,
  added_at timestamptz not null default now()
);

create table if not exists public.user_bans (
  user_id uuid primary key references auth.users (id) on delete cascade,
  reason text not null check (length(trim(reason)) between 1 and 500),
  banned_by uuid references auth.users (id) on delete set null,
  banned_at timestamptz not null default now()
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid default auth.uid() references auth.users (id) on delete set null,
  reported_id uuid not null references auth.users (id) on delete cascade,
  trip_id uuid references public.trips (id) on delete set null,
  reason text not null check (reason in
    ('unsafe_driving', 'no_show', 'behaviour', 'harassment', 'other')),
  details text check (details is null or length(details) <= 2000),
  status text not null default 'open' check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  admin_note text check (admin_note is null or length(admin_note) <= 2000),
  handled_by uuid references auth.users (id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists reports_status_idx on public.reports (status, created_at desc);
create index if not exists reports_reported_idx on public.reports (reported_id);

create table if not exists public.admin_audit (
  id bigint generated always as identity primary key,
  admin_id uuid references auth.users (id) on delete set null,
  action text not null,
  target_user uuid references auth.users (id) on delete set null,
  details jsonb not null default '{}'::jsonb,
  at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Who is an admin
-- ---------------------------------------------------------------------------

-- Listed in admins (whatever the sign-in level): lets the dashboard ask for the second step.
create or replace function public.am_i_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()))
$$;

-- An admin who completed the second step. Every admin permission checks this.
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()))
    and coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
$$;

create or replace function public.require_admin()
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Admins only, signed in with the second step.' using errcode = '42501';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.admins enable row level security;
alter table public.user_bans enable row level security;
alter table public.reports enable row level security;
alter table public.admin_audit enable row level security;

drop policy if exists "Admins read admins" on public.admins;
create policy "Admins read admins" on public.admins
  for select to authenticated using ((select public.is_admin()));

drop policy if exists "Admins read bans; members read their own" on public.user_bans;
create policy "Admins read bans; members read their own" on public.user_bans
  for select to authenticated
  using ((select public.is_admin()) or user_id = (select auth.uid()));

-- Members report someone else; they can see their own reports. Admins see all.
drop policy if exists "Members report others" on public.reports;
create policy "Members report others" on public.reports
  for insert to authenticated
  with check (
    reporter_id = (select auth.uid())
    and reported_id <> (select auth.uid())
    and status = 'open' and admin_note is null and handled_by is null and handled_at is null
  );

drop policy if exists "Reporters and admins read reports" on public.reports;
create policy "Reporters and admins read reports" on public.reports
  for select to authenticated
  using (reporter_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists "Admins read the audit log" on public.admin_audit;
create policy "Admins read the audit log" on public.admin_audit
  for select to authenticated using ((select public.is_admin()));

-- ---------------------------------------------------------------------------
-- Banned members can't post, request, accept or report (even inside the security definer
-- functions such as request_seat, because triggers still see the caller's auth.uid()).
-- ---------------------------------------------------------------------------
create or replace function public.block_banned()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and exists (select 1 from public.user_bans where user_id = (select auth.uid())) then
    raise exception 'This account is suspended.' using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists trips_block_banned on public.trips;
create trigger trips_block_banned before insert or update on public.trips
  for each row execute function public.block_banned();
drop trigger if exists seat_requests_block_banned on public.seat_requests;
create trigger seat_requests_block_banned before insert or update on public.seat_requests
  for each row execute function public.block_banned();
drop trigger if exists reports_block_banned on public.reports;
create trigger reports_block_banned before insert on public.reports
  for each row execute function public.block_banned();

-- ---------------------------------------------------------------------------
-- Admin functions (each checks require_admin() and writes to the audit log)
-- ---------------------------------------------------------------------------

-- Members with their email and activity. p_filter: all | banned | reported. p_user: one member.
create or replace function public.admin_list_users(
  p_search text default '',
  p_filter text default 'all',
  p_limit int default 50,
  p_offset int default 0,
  p_user uuid default null
)
returns table (
  id uuid, name text, email text, neighborhood text, route_from text,
  joined_at timestamptz, last_sign_in_at timestamptz,
  is_admin boolean, banned boolean, ban_reason text, banned_at timestamptz,
  rides_offered int, seats_taken int, lift_requests int, open_reports int, total_reports int,
  total_count bigint
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.require_admin();
  return query
  with base as (
    select
      u.id, p.name, u.email::text as email, p.neighborhood, p.route_from,
      u.created_at as joined_at, u.last_sign_in_at,
      exists (select 1 from public.admins a where a.user_id = u.id) as is_admin,
      b.user_id is not null as banned, b.reason as ban_reason, b.banned_at,
      (select count(*)::int from public.trips t where t.user_id = u.id and t.kind = 'offer') as rides_offered,
      (select count(*)::int from public.seat_requests s
        where s.rider_id = u.id and s.status = 'accepted') as seats_taken,
      (select count(*)::int from public.trips t where t.user_id = u.id and t.kind = 'request') as lift_requests,
      (select count(*)::int from public.reports r
        where r.reported_id = u.id and r.status in ('open', 'reviewing')) as open_reports,
      (select count(*)::int from public.reports r where r.reported_id = u.id) as total_reports
    from auth.users u
    left join public.profiles p on p.id = u.id
    left join public.user_bans b on b.user_id = u.id
    where (p_user is null or u.id = p_user)
      and (coalesce(trim(p_search), '') = ''
        or p.name ilike '%' || trim(p_search) || '%'
        or u.email ilike '%' || trim(p_search) || '%'
        or p.neighborhood ilike '%' || trim(p_search) || '%')
  )
  select base.*, count(*) over () as total_count
  from base
  where p_filter = 'all'
     or (p_filter = 'banned' and base.banned)
     or (p_filter = 'reported' and base.open_reports > 0)
  order by base.open_reports desc, base.joined_at desc
  limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end;
$$;

-- Ban: blocks sign-in (auth.users.banned_until), ends their sessions, takes their upcoming rides
-- and requests off the board, and records why. Riders on their rides see "Cancelled by driver".
create or replace function public.admin_ban_user(p_user uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  rides int;
  needs int;
  seats int;
begin
  perform public.require_admin();
  if p_user = me then raise exception 'You can’t ban yourself.'; end if;
  if exists (select 1 from public.admins where user_id = p_user) then
    raise exception 'Remove their admin access before banning them.';
  end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason for the ban.'; end if;

  insert into public.user_bans (user_id, reason, banned_by)
  values (p_user, trim(p_reason), me)
  on conflict (user_id) do update
    set reason = excluded.reason, banned_by = excluded.banned_by, banned_at = now();

  update auth.users set banned_until = now() + interval '100 years' where id = p_user;
  delete from auth.sessions where user_id = p_user;

  update public.trips set cancelled_at = now()
  where user_id = p_user and kind = 'offer' and depart_at > now() and cancelled_at is null;
  get diagnostics rides = row_count;
  delete from public.trips where user_id = p_user and kind = 'request' and depart_at > now();
  get diagnostics needs = row_count;
  delete from public.seat_requests s using public.trips t
  where s.trip_id = t.id and s.rider_id = p_user and t.depart_at > now();
  get diagnostics seats = row_count;

  insert into public.admin_audit (admin_id, action, target_user, details)
  values (me, 'ban', p_user, jsonb_build_object(
    'reason', trim(p_reason), 'rides_cancelled', rides, 'requests_removed', needs,
    'seats_removed', seats));
  return jsonb_build_object('rides_cancelled', rides, 'requests_removed', needs, 'seats_removed', seats);
end;
$$;

-- Unban: they can sign in again. Cancelled rides and removed requests stay as they are.
create or replace function public.admin_unban_user(p_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_admin();
  delete from public.user_bans where user_id = p_user;
  update auth.users set banned_until = null where id = p_user;
  insert into public.admin_audit (admin_id, action, target_user)
  values ((select auth.uid()), 'unban', p_user);
end;
$$;

-- Complaints with both people's names and emails, and the trip they're about.
create or replace function public.admin_list_reports(
  p_status text default 'open',
  p_user uuid default null,
  p_limit int default 100
)
returns table (
  id uuid, created_at timestamptz, reason text, details text, status text, admin_note text,
  handled_at timestamptz, handled_by_name text,
  reporter_id uuid, reporter_name text, reporter_email text,
  reported_id uuid, reported_name text, reported_email text, reported_banned boolean,
  trip_id uuid, trip_kind text, trip_direction text, trip_place text, trip_depart_at timestamptz
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.require_admin();
  return query
  select r.id, r.created_at, r.reason, r.details, r.status, r.admin_note,
    r.handled_at, hp.name,
    r.reporter_id, rp.name, ru.email::text,
    r.reported_id, dp.name, du.email::text,
    exists (select 1 from public.user_bans b where b.user_id = r.reported_id),
    r.trip_id, t.kind, t.direction, t.place, t.depart_at
  from public.reports r
  left join auth.users ru on ru.id = r.reporter_id
  left join public.profiles rp on rp.id = r.reporter_id
  left join auth.users du on du.id = r.reported_id
  left join public.profiles dp on dp.id = r.reported_id
  left join public.profiles hp on hp.id = r.handled_by
  left join public.trips t on t.id = r.trip_id
  where (p_status = 'all' or r.status = p_status
         or (p_status = 'active' and r.status in ('open', 'reviewing')))
    and (p_user is null or r.reported_id = p_user or r.reporter_id = p_user)
  order by r.created_at desc
  limit least(greatest(p_limit, 1), 500);
end;
$$;

create or replace function public.admin_update_report(p_report uuid, p_status text, p_note text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target uuid;
begin
  perform public.require_admin();
  update public.reports
  set status = p_status,
      admin_note = nullif(trim(coalesce(p_note, '')), ''),
      handled_by = (select auth.uid()),
      handled_at = now()
  where id = p_report
  returning reported_id into target;
  if target is null then raise exception 'That report no longer exists.'; end if;
  insert into public.admin_audit (admin_id, action, target_user, details)
  values ((select auth.uid()), 'report_' || p_status, target,
    jsonb_build_object('report', p_report, 'note', nullif(trim(coalesce(p_note, '')), '')));
end;
$$;

-- The audit log with names, newest first.
create or replace function public.admin_list_audit(p_limit int default 100)
returns table (
  id bigint, at timestamptz, action text, details jsonb,
  admin_name text, admin_email text, target_user uuid, target_name text
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.require_admin();
  return query
  select a.id, a.at, a.action, a.details, ap.name, au.email::text, a.target_user, tp.name
  from public.admin_audit a
  left join public.profiles ap on ap.id = a.admin_id
  left join auth.users au on au.id = a.admin_id
  left join public.profiles tp on tp.id = a.target_user
  order by a.at desc
  limit least(greatest(p_limit, 1), 500);
end;
$$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------
revoke execute on function public.block_banned() from public, anon, authenticated;
revoke execute on function public.require_admin() from public, anon;

do $$
declare f text;
begin
  foreach f in array array[
    'public.am_i_admin()', 'public.is_admin()', 'public.require_admin()',
    'public.admin_list_users(text, text, int, int, uuid)',
    'public.admin_ban_user(uuid, text)', 'public.admin_unban_user(uuid)',
    'public.admin_list_reports(text, uuid, int)', 'public.admin_update_report(uuid, text, text)',
    'public.admin_list_audit(int)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- The app can't change admins, bans or the audit log directly; reports only via the policy above.
revoke insert, update, delete on public.admins, public.user_bans, public.admin_audit
  from anon, authenticated;
revoke update, delete on public.reports from anon, authenticated;
revoke all on public.admins, public.user_bans, public.reports, public.admin_audit from anon;
