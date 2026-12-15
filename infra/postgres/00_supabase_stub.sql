-- =====================================================================
-- HANYA UNTUK POSTGRES LOKAL (docker-compose). JANGAN dijalankan di Supabase.
-- Meniru bagian Supabase yang dipakai migrasi: skema auth, auth.users,
-- auth.uid(), dan publication supabase_realtime.
-- =====================================================================
create schema if not exists auth;

create table if not exists auth.users (
  id                 uuid primary key,
  email              text unique,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at         timestamptz not null default now()
);

create or replace function auth.uid() returns uuid
language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end $$;
