-- =====================================================================
-- AI Virtual Office - Skema database v1 (Tahap 1)
-- Target: PostgreSQL 15+ di Supabase (butuh ekstensi pgvector)
-- Jalankan sekali di Supabase SQL Editor atau sebagai migrasi.
-- =====================================================================

create extension if not exists pgcrypto;  -- gen_random_uuid()
create extension if not exists vector;    -- pgvector untuk memori agen

-- ---------------------------------------------------------------------
-- 1. Tipe enum
-- ---------------------------------------------------------------------
create type agent_status     as enum ('idle', 'thinking', 'working', 'in_meeting', 'offline');
create type room_type        as enum ('direct', 'meeting');
create type room_status      as enum ('active', 'concluded', 'archived');
create type participant_type as enum ('user', 'agent');
create type sender_type      as enum ('user', 'agent', 'system');
create type task_status      as enum ('todo', 'in_progress', 'review', 'done');
create type task_priority    as enum ('low', 'medium', 'high', 'urgent');
create type doc_type         as enum ('markdown', 'code', 'report', 'canvas');
create type memory_type      as enum ('fact', 'preference', 'summary', 'skill_note');
create type run_status       as enum ('queued', 'running', 'succeeded', 'failed', 'cancelled');
create type workspace_role   as enum ('owner', 'admin', 'member');
create type task_approval    as enum ('not_required', 'pending', 'approved', 'rejected');

-- ---------------------------------------------------------------------
-- 2. Tabel inti
-- ---------------------------------------------------------------------
create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text not null,
  avatar_config jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);

create table public.workspaces (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.profiles (id) on delete cascade,
  name       text not null,
  layout     jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Anggota tim per kantor. Pemilik otomatis menjadi anggota 'owner' (lihat trigger di bagian 6).
create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  role         workspace_role not null default 'member',
  joined_at    timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table public.agents (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references public.workspaces (id) on delete cascade,
  name             text not null,
  role             text not null,
  system_prompt    text not null,
  model            text not null,
  temperature      numeric(3,2) not null default 0.70 check (temperature between 0 and 2),
  skills           jsonb not null default '[]'::jsonb,
  status           agent_status not null default 'idle',
  current_activity text,
  desk_position    jsonb not null default '{"x":0,"y":0,"z":0,"rotation":0}'::jsonb,
  avatar_config    jsonb not null default '{}'::jsonb,
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (workspace_id, name)
);

create table public.rooms (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  type          room_type not null,
  title         text not null,
  topic         text,
  status        room_status not null default 'active',
  orchestration jsonb not null default '{"max_rounds":3,"turn_order":"moderator"}'::jsonb,
  summary       text,
  task_id       uuid,  -- FK ke tasks ditambahkan di bagian 4 (relasi melingkar)
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now()
);

create table public.room_participants (
  id               uuid primary key default gen_random_uuid(),
  room_id          uuid not null references public.rooms (id) on delete cascade,
  participant_type participant_type not null,
  user_id          uuid references public.profiles (id) on delete cascade,
  agent_id         uuid references public.agents (id) on delete cascade,
  is_moderator     boolean not null default false,
  joined_at        timestamptz not null default now(),
  check (
    (participant_type = 'user'  and user_id  is not null and agent_id is null) or
    (participant_type = 'agent' and agent_id is not null and user_id  is null)
  )
);
create unique index room_participants_user_uq  on public.room_participants (room_id, user_id)  where user_id  is not null;
create unique index room_participants_agent_uq on public.room_participants (room_id, agent_id) where agent_id is not null;

create table public.tasks (
  id                 uuid primary key default gen_random_uuid(),
  workspace_id       uuid not null references public.workspaces (id) on delete cascade,
  title              text not null,
  description        text,
  status             task_status not null default 'todo',
  priority           task_priority not null default 'medium',
  position           double precision not null default 0,
  assignee_agent_id  uuid references public.agents (id) on delete set null,
  parent_task_id     uuid references public.tasks (id) on delete cascade,
  result             text,
  result_document_id uuid,  -- FK ke documents ditambahkan di bagian 4
  source_room_id     uuid references public.rooms (id) on delete set null,
  created_by         uuid references public.profiles (id) on delete set null,
  proposed_by_agent_id uuid references public.agents (id) on delete set null,  -- terisi jika tugas diusulkan agen (biasanya PM)
  approval_status    task_approval not null default 'not_required',
  approved_by        uuid references public.profiles (id) on delete set null,
  approved_at        timestamptz,
  rejection_note     text,
  due_date           date,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  completed_at       timestamptz,
  -- Tugas usulan agen tidak boleh dikerjakan sebelum disetujui manusia
  constraint tasks_needs_approval check (
    status = 'todo' or approval_status in ('not_required', 'approved')
  ),
  constraint tasks_approval_by_human check (
    approval_status <> 'approved' or approved_by is not null
  )
);

-- ---------------------------------------------------------------------
-- 3. Tabel pendukung
-- ---------------------------------------------------------------------
create table public.documents (
  id                  uuid primary key default gen_random_uuid(),
  workspace_id        uuid not null references public.workspaces (id) on delete cascade,
  title               text not null,
  doc_type            doc_type not null default 'markdown',
  language            text,
  content             text not null default '',
  current_version     integer not null default 1,
  task_id             uuid references public.tasks (id) on delete set null,
  room_id             uuid references public.rooms (id) on delete set null,
  locked_by_agent_id  uuid references public.agents (id) on delete set null,
  created_by_type     sender_type not null,
  created_by_user_id  uuid references public.profiles (id) on delete set null,
  created_by_agent_id uuid references public.agents (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create table public.document_versions (
  id              uuid primary key default gen_random_uuid(),
  document_id     uuid not null references public.documents (id) on delete cascade,
  version         integer not null,
  content         text not null,
  change_summary  text,
  author_type     sender_type not null,
  author_user_id  uuid references public.profiles (id) on delete set null,
  author_agent_id uuid references public.agents (id) on delete set null,
  created_at      timestamptz not null default now(),
  unique (document_id, version)
);

create table public.agent_runs (
  id            uuid primary key default gen_random_uuid(),
  agent_id      uuid not null references public.agents (id) on delete cascade,
  room_id       uuid references public.rooms (id) on delete set null,
  task_id       uuid references public.tasks (id) on delete set null,
  trigger       text not null check (trigger in ('direct_chat', 'meeting_turn', 'task_execution', 'summarize')),
  status        run_status not null default 'queued',
  model         text,
  input_tokens  integer,
  output_tokens integer,
  latency_ms    integer,
  error         text,
  created_at    timestamptz not null default now(),
  started_at    timestamptz,
  finished_at   timestamptz
);

create table public.messages (
  id              uuid primary key default gen_random_uuid(),
  room_id         uuid not null references public.rooms (id) on delete cascade,
  sender_type     sender_type not null,
  sender_user_id  uuid references public.profiles (id) on delete set null,
  sender_agent_id uuid references public.agents (id) on delete set null,
  content         text not null default '',
  content_type    text not null default 'text'
                  check (content_type in ('text', 'code', 'task_proposal', 'document_ref')),
  reply_to_id     uuid references public.messages (id) on delete set null,
  run_id          uuid references public.agent_runs (id) on delete set null,
  metadata        jsonb not null default '{}'::jsonb,
  is_streaming    boolean not null default false,
  created_at      timestamptz not null default now(),
  check (
    (sender_type = 'user'   and sender_user_id  is not null) or
    (sender_type = 'agent'  and sender_agent_id is not null) or
    (sender_type = 'system')
  )
);

create table public.task_events (
  id             uuid primary key default gen_random_uuid(),
  task_id        uuid not null references public.tasks (id) on delete cascade,
  actor_type     sender_type not null,
  actor_user_id  uuid references public.profiles (id) on delete set null,
  actor_agent_id uuid references public.agents (id) on delete set null,
  event_type     text not null
                 check (event_type in ('created', 'status_changed', 'assigned', 'commented', 'result_added', 'approved', 'rejected')),
  from_value     text,
  to_value       text,
  note           text,
  created_at     timestamptz not null default now()
);

create table public.agent_memories (
  id               uuid primary key default gen_random_uuid(),
  agent_id         uuid not null references public.agents (id) on delete cascade,
  workspace_id     uuid not null references public.workspaces (id) on delete cascade,
  memory_type      memory_type not null,
  content          text not null,
  embedding        vector(1536),  -- sesuaikan dengan dimensi model embedding
  importance       smallint not null default 3 check (importance between 1 and 5),
  source_room_id   uuid references public.rooms (id) on delete set null,
  source_task_id   uuid references public.tasks (id) on delete set null,
  last_accessed_at timestamptz,
  created_at       timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 4. Relasi melingkar (ditambahkan setelah semua tabel ada)
-- ---------------------------------------------------------------------
alter table public.rooms
  add constraint rooms_task_id_fkey
  foreign key (task_id) references public.tasks (id) on delete set null;

alter table public.tasks
  add constraint tasks_result_document_id_fkey
  foreign key (result_document_id) references public.documents (id) on delete set null;

-- ---------------------------------------------------------------------
-- 5. Index
-- ---------------------------------------------------------------------
create index workspace_members_user_idx on public.workspace_members (user_id);
create index agents_workspace_idx       on public.agents (workspace_id);
create index rooms_workspace_idx        on public.rooms (workspace_id, type, status);
create index room_participants_room_idx on public.room_participants (room_id);
create index messages_room_created_idx  on public.messages (room_id, created_at);
create index tasks_board_idx            on public.tasks (workspace_id, status, position);
create index tasks_assignee_idx         on public.tasks (assignee_agent_id) where status <> 'done';
create index tasks_pending_approval_idx on public.tasks (workspace_id) where approval_status = 'pending';
create index task_events_task_idx       on public.task_events (task_id, created_at);
create index documents_workspace_idx    on public.documents (workspace_id, updated_at desc);
create index agent_runs_queue_idx       on public.agent_runs (status, created_at) where status in ('queued', 'running');
create index agent_memories_agent_idx   on public.agent_memories (agent_id, memory_type);
create index agent_memories_embedding_idx
  on public.agent_memories using hnsw (embedding vector_cosine_ops);

-- ---------------------------------------------------------------------
-- 6. Trigger dan fungsi bantu
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger agents_updated_at    before update on public.agents    for each row execute function public.set_updated_at();
create trigger tasks_updated_at     before update on public.tasks     for each row execute function public.set_updated_at();
create trigger documents_updated_at before update on public.documents for each row execute function public.set_updated_at();

-- Isi completed_at otomatis saat kartu masuk kolom Done
create or replace function public.set_task_completed_at() returns trigger
language plpgsql as $$
begin
  if new.status = 'done' and old.status is distinct from 'done' then
    new.completed_at := now();
  elsif new.status <> 'done' then
    new.completed_at := null;
  end if;
  return new;
end $$;

create trigger tasks_completed_at before update of status on public.tasks
  for each row execute function public.set_task_completed_at();

-- Buat profil otomatis saat pengguna mendaftar lewat Supabase Auth
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)));
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Pembuat kantor otomatis menjadi anggota dengan peran owner
create or replace function public.add_owner_as_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.workspace_members (workspace_id, user_id, role)
  values (new.id, new.owner_id, 'owner');
  return new;
end $$;

create trigger workspaces_add_owner after insert on public.workspaces
  for each row execute function public.add_owner_as_member();

-- Cari memori agen yang paling relevan (dipanggil orkestrator untuk RAG)
create or replace function public.match_agent_memories(
  p_agent_id        uuid,
  p_query_embedding vector(1536),
  p_match_count     int default 5
) returns table (id uuid, content text, memory_type memory_type, importance smallint, similarity float)
language sql stable as $$
  select m.id, m.content, m.memory_type, m.importance,
         1 - (m.embedding <=> p_query_embedding) as similarity
  from public.agent_memories m
  where m.agent_id = p_agent_id and m.embedding is not null
  order by m.embedding <=> p_query_embedding
  limit p_match_count;
$$;

-- ---------------------------------------------------------------------
-- 7. Row Level Security
--    Frontend (anon key + login) hanya melihat data kantor tempat ia menjadi anggota.
--    Backend orkestrator memakai service_role key, yang melewati RLS.
-- ---------------------------------------------------------------------
create or replace function public.is_workspace_member(p_workspace_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.workspace_members m
                 where m.workspace_id = p_workspace_id and m.user_id = auth.uid());
$$;

create or replace function public.is_workspace_admin(p_workspace_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.workspace_members m
                 where m.workspace_id = p_workspace_id and m.user_id = auth.uid()
                   and m.role in ('owner', 'admin'));
$$;

alter table public.profiles          enable row level security;
alter table public.workspaces        enable row level security;
alter table public.workspace_members enable row level security;
alter table public.agents            enable row level security;
alter table public.rooms             enable row level security;
alter table public.room_participants enable row level security;
alter table public.messages          enable row level security;
alter table public.tasks             enable row level security;
alter table public.task_events       enable row level security;
alter table public.documents         enable row level security;
alter table public.document_versions enable row level security;
alter table public.agent_memories    enable row level security;
alter table public.agent_runs        enable row level security;

-- Profil: ubah milik sendiri, lihat profil rekan satu kantor
create policy "ubah profil sendiri" on public.profiles
  for all using (id = auth.uid()) with check (id = auth.uid());
create policy "lihat rekan sekantor" on public.profiles
  for select using (exists (
    select 1 from public.workspace_members a
    join public.workspace_members b on a.workspace_id = b.workspace_id
    where a.user_id = auth.uid() and b.user_id = profiles.id));

-- Kantor: anggota bisa melihat, hanya pemilik yang membuat, mengubah, menghapus
create policy "anggota lihat kantor" on public.workspaces
  for select using (public.is_workspace_member(id));
create policy "pemilik kelola kantor" on public.workspaces
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- Anggota: semua anggota melihat daftar tim, owner/admin mengundang dan mengeluarkan
create policy "anggota lihat tim" on public.workspace_members
  for select using (public.is_workspace_member(workspace_id));
create policy "admin kelola tim" on public.workspace_members
  for all using (public.is_workspace_admin(workspace_id)) with check (public.is_workspace_admin(workspace_id));

-- Agen: anggota melihat, owner/admin yang membuat dan mengatur prompt
create policy "anggota lihat agen" on public.agents
  for select using (public.is_workspace_member(workspace_id));
create policy "admin kelola agen" on public.agents
  for all using (public.is_workspace_admin(workspace_id)) with check (public.is_workspace_admin(workspace_id));

-- Ruangan, tugas, dokumen: semua anggota bisa baca dan tulis
create policy "akses anggota" on public.rooms
  for all using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id));
create policy "akses anggota" on public.tasks
  for all using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id));
create policy "akses anggota" on public.documents
  for all using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id));
create policy "baca saja" on public.agent_memories
  for select using (public.is_workspace_member(workspace_id));

create policy "akses lewat ruangan" on public.room_participants
  for all using (exists (select 1 from public.rooms r where r.id = room_id and public.is_workspace_member(r.workspace_id)))
  with check (exists (select 1 from public.rooms r where r.id = room_id and public.is_workspace_member(r.workspace_id)));

-- Pesan: anggota membaca semua pesan di kantornya, tetapi hanya menulis atas nama sendiri
create policy "baca pesan" on public.messages
  for select using (exists (select 1 from public.rooms r where r.id = room_id and public.is_workspace_member(r.workspace_id)));
create policy "kirim pesan sendiri" on public.messages
  for insert with check (
    sender_type = 'user' and sender_user_id = auth.uid()
    and exists (select 1 from public.rooms r where r.id = room_id and public.is_workspace_member(r.workspace_id)));

create policy "baca riwayat tugas" on public.task_events
  for select using (exists (select 1 from public.tasks t where t.id = task_id and public.is_workspace_member(t.workspace_id)));

create policy "baca versi dokumen" on public.document_versions
  for select using (exists (select 1 from public.documents d where d.id = document_id and public.is_workspace_member(d.workspace_id)));

create policy "baca log agen" on public.agent_runs
  for select using (exists (select 1 from public.agents a where a.id = agent_id and public.is_workspace_member(a.workspace_id)));

-- ---------------------------------------------------------------------
-- 8. Realtime: tabel yang perubahannya langsung dikirim ke frontend
-- ---------------------------------------------------------------------
alter publication supabase_realtime add table
  public.agents, public.rooms, public.messages, public.tasks, public.documents;
