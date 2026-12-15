-- =====================================================================
-- AI Virtual Office - Migrasi 0002 (Tahap 2: penyesuaian untuk backend)
-- Aman dijalankan setelah 0001_initial_schema.sql.
-- =====================================================================

-- 1. Ringkasan proyek kantor, dipakai sebagai {{project_context}} di prompt agen.
alter table public.workspaces add column if not exists project_context text;

-- 2. Agen boleh melaporkan "blocked" saat mengerjakan kartu. Kartu tetap di In Progress,
--    alasannya disimpan di sini dan ditampilkan di kartu.
alter table public.tasks add column if not exists blocked_reason text;

-- 3. Kunci peran agen (pm, developer, content, designer, analyst) dipisah dari judul peran,
--    supaya orkestrator bisa mencari PM tanpa bergantung pada teks bebas.
alter table public.agents add column if not exists role_key text
  check (role_key in ('pm', 'developer', 'content', 'designer', 'analyst'));
create index if not exists agents_workspace_role_idx on public.agents (workspace_id, role_key);

-- 4. Detail usulan tugas dari agen (estimasi, acceptance criteria, depends_on).
alter table public.tasks add column if not exists metadata jsonb not null default '{}'::jsonb;

-- 5. Direct Chat bersifat privat: hanya peserta room yang boleh membaca pesannya
--    lewat Supabase langsung. Rapat tetap terlihat oleh semua anggota kantor.
drop policy if exists "baca pesan" on public.messages;
create policy "baca pesan" on public.messages
  for select using (exists (
    select 1 from public.rooms r
    where r.id = room_id
      and public.is_workspace_member(r.workspace_id)
      and (
        r.type = 'meeting'
        or exists (select 1 from public.room_participants p
                   where p.room_id = r.id and p.user_id = auth.uid())
      )));

drop policy if exists "akses anggota" on public.rooms;
create policy "akses anggota" on public.rooms
  for all using (
    public.is_workspace_member(workspace_id)
    and (
      type = 'meeting'
      or created_by = auth.uid()
      or exists (select 1 from public.room_participants p where p.room_id = rooms.id and p.user_id = auth.uid())
    ))
  with check (public.is_workspace_member(workspace_id));
