-- Uniwaka: chat between a driver and the riders they've accepted.
-- One conversation per ride: the driver plus every rider whose seat request is accepted.
-- Nobody else can read or write it (not even other members, and not pending riders).
-- Apply with: npm run sql -- supabase/migrations/0008_chat.sql

-- ---------------------------------------------------------------------------
-- Who is on a ride's chat
-- ---------------------------------------------------------------------------

-- True when the caller is the ride's driver or an accepted rider on it.
-- security definer so policies can call it cheaply without re-checking trips' own policies.
create or replace function public.in_ride_chat(p_trip uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.trips t
    where t.id = p_trip and t.kind = 'offer' and t.user_id = (select auth.uid())
  ) or exists (
    select 1 from public.seat_requests q
    where q.trip_id = p_trip and q.rider_id = (select auth.uid()) and q.status = 'accepted'
  );
$$;

revoke all on function public.in_ride_chat(uuid) from public, anon;
grant execute on function public.in_ride_chat(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Messages
-- ---------------------------------------------------------------------------

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  sender_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);

create index if not exists messages_trip_created_idx on public.messages (trip_id, created_at);

alter table public.messages enable row level security;

drop policy if exists "Ride members can read the chat" on public.messages;
create policy "Ride members can read the chat"
  on public.messages for select to authenticated
  using (public.in_ride_chat(trip_id));

-- Only as yourself, only on a chat you're in. No update or delete: messages are a record
-- admins can check if someone reports a problem.
drop policy if exists "Ride members can send messages" on public.messages;
create policy "Ride members can send messages"
  on public.messages for insert to authenticated
  with check ((select auth.uid()) = sender_id and public.in_ride_chat(trip_id));

drop trigger if exists messages_block_banned on public.messages;
create trigger messages_block_banned before insert on public.messages
  for each row execute function public.block_banned();

-- ---------------------------------------------------------------------------
-- Read markers: when each member last opened each chat (for the unread count)
-- ---------------------------------------------------------------------------

create table if not exists public.chat_reads (
  trip_id uuid not null references public.trips (id) on delete cascade,
  member_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (trip_id, member_id)
);

alter table public.chat_reads enable row level security;

drop policy if exists "Members read own chat markers" on public.chat_reads;
create policy "Members read own chat markers"
  on public.chat_reads for select to authenticated
  using ((select auth.uid()) = member_id);

drop policy if exists "Members add own chat markers" on public.chat_reads;
create policy "Members add own chat markers"
  on public.chat_reads for insert to authenticated
  with check ((select auth.uid()) = member_id and public.in_ride_chat(trip_id));

drop policy if exists "Members update own chat markers" on public.chat_reads;
create policy "Members update own chat markers"
  on public.chat_reads for update to authenticated
  using ((select auth.uid()) = member_id)
  with check ((select auth.uid()) = member_id);

-- ---------------------------------------------------------------------------
-- Live updates (Realtime still applies the select policy above per subscriber)
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end;
$$;
