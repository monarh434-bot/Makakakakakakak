create table if not exists public.room_messages (
  id bigint generated always as identity primary key,
  room_id text not null,
  sender_name text not null,
  cipher_text text not null,
  iv text not null,
  salt text not null,
  created_at timestamptz not null default now()
);

alter table public.room_messages enable row level security;

create index if not exists room_messages_room_id_created_at_idx
on public.room_messages(room_id, created_at);

drop policy if exists "public read room messages" on public.room_messages;
create policy "public read room messages"
on public.room_messages for select
to anon, authenticated
using (true);

drop policy if exists "public insert room messages" on public.room_messages;
create policy "public insert room messages"
on public.room_messages for insert
to anon, authenticated
with check (true);

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'room_messages'
  ) then
    alter publication supabase_realtime add table public.room_messages;
  end if;
end $$;
