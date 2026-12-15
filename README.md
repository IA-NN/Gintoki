# AI Virtual Office

Kantor virtual 3D tempat tim manusia bekerja bersama lima agen AI: Project Manager (Nadia), Developer (Raka), Content Strategist (Sari), UI/UX Designer (Dimas), dan Data Analyst (Bima).

Status: **Tahap 2 (backend & orkestrasi AI) selesai**. Frontend (`apps/web`) menyusul di Tahap 3.

## Struktur repo

```
apps/api/              Backend Node.js: Fastify + LangGraph.js + BullMQ + Socket.IO
  drizzle/             Migrasi SQL (0001 skema Tahap 1, 0002 penyesuaian backend)
  src/agents/          Orkestrasi AI: graphs, tools, prompts (.md), memory, llm (klien 9router)
  src/routes/          REST API (/api/...)
  src/services/        Logika bisnis: akses, kantor, room, tugas & persetujuan, canvas
  src/realtime/        Publisher Redis + gateway Socket.IO
  src/workers/         Worker BullMQ: rapat & eksekusi tugas/canvas
  scripts/smoke.ts     Uji asap end-to-end
packages/contracts/    Skema zod bersama (body API, event realtime, output JSON agen)
infra/                 docker-compose (Postgres+pgvector, Redis, API, worker) & stub auth lokal
docs/                  Referensi API dan event realtime
```

## Cara menjalankan (lokal)

Kebutuhan: Node.js 22+, pnpm 10 (`corepack enable`), dan Docker (untuk Postgres & Redis).

```bash
# 1. Install dependency
pnpm install

# 2. Nyalakan Postgres (dengan pgvector) dan Redis
docker compose -f infra/docker-compose.yml up -d postgres redis

# 3. Siapkan environment
cp .env.example apps/api/.env
#   Default .env.example: LLM_PROVIDER=mock dan AUTH_DEV_BYPASS=true,
#   jadi bisa langsung dicoba tanpa 9router dan tanpa Supabase.

# 4. Buat tabel
pnpm db:migrate

# 5. Jalankan API (+ worker inline) di http://localhost:4000
pnpm dev

# 6. (Terminal lain) Uji seluruh alur: chat, rapat, persetujuan tugas, Kanban, Canvas, realtime
pnpm --filter @avo/api smoke
```

Hasil uji asap yang diharapkan diakhiri dengan `Semua uji asap lulus.`

Test unit: `pnpm test`. Cek tipe: `pnpm typecheck`.

### Memakai 9router (LLM sungguhan)

1. Jalankan 9router di komputer kamu (default `http://localhost:20128/v1`) dan buat API key di dashboard-nya.
2. Buat dua combo dengan nama **`office-strong`** (dipakai PM, Developer, Data Analyst) dan **`office-fast`** (Content Strategist, UI/UX Designer). Nama combo ini asumsi; bisa diganti per agen lewat `PATCH /api/workspaces/:id/agents/:agentId` dengan body `{"model": "nama-combo"}`.
3. Ubah `apps/api/.env`:
   ```
   LLM_PROVIDER=openai
   LLM_BASE_URL=http://localhost:20128/v1
   LLM_API_KEY=<api key 9router>
   ```
4. Jika model di combo tidak mendukung function calling, set `LLM_TOOLS_ENABLED=false`.

### Memakai Supabase

1. Jalankan migrasi ke database Supabase: isi `DATABASE_URL` dengan connection string Supabase (session pooler, port 5432) lalu `pnpm db:migrate`. Jika `001_initial_schema.sql` sudah pernah dijalankan manual di SQL Editor, migrator otomatis menandainya selesai dan hanya menjalankan `0002`.
   Jangan jalankan `infra/postgres/00_supabase_stub.sql` di Supabase; file itu hanya untuk Postgres lokal.
2. Isi `SUPABASE_URL` (verifikasi JWT lewat JWKS) atau `SUPABASE_JWT_SECRET` (project dengan JWT secret lama).
3. Set `AUTH_DEV_BYPASS=false`. Frontend mengirim `Authorization: Bearer <access_token Supabase>`.

### Menjalankan API & worker terpisah (mendekati production)

```bash
pnpm build
WORKER_INLINE=false node apps/api/dist/main.js      # API + gateway WebSocket
node apps/api/dist/worker-main.js                    # worker BullMQ
```

Atau dengan Docker: `cp .env.example .env` lalu `docker compose -f infra/docker-compose.yml --profile app up -d --build`.

## Alur utama

| Fitur | Cara kerja |
| --- | --- |
| Direct Chat | `POST /api/rooms/:id/messages` → 202. Agen dijalankan di proses API (graph `directChat`), token di-stream sebagai `message.delta` hanya ke pengirim. Agen bisa memakai tool `search_memory`, `write_canvas`, `ask_agent`, dan (khusus PM) `propose_tasks`. |
| Meeting Room | `POST /api/workspaces/:id/meetings` → antrean `meeting`. PM membuka rapat, memilih pembicara tiap putaran (maks `max_rounds`, default 3), lalu menutup dengan keputusan dan usulan tugas. Pesan pengguna di tengah rapat ikut dibaca di giliran berikutnya. |
| Persetujuan tugas PM | Tugas usulan agen berstatus `approval_status = pending` dan tidak bisa keluar dari To Do (dijaga service dan CHECK di DB). Owner/admin memanggil `/approve` atau `/reject`. Setelah disetujui, agen penanggung jawab langsung mulai bekerja. |
| Kanban | Memindahkan kartu ke In Progress dengan agen penanggung jawab membuat job di antrean `task`. Agen mengembalikan JSON, hasil tampil di kartu, hasil panjang disimpan ke Canvas, lalu kartu pindah ke Review. Hanya manusia yang memindahkan ke Done. |
| Shared Canvas | Setiap simpanan membuat versi baru. Simpan memakai `base_version` (409 jika bentrok). Saat agen menulis, dokumen dikunci (423 untuk pengguna). |

Detail endpoint dan event: [docs/api.md](docs/api.md).

## Asumsi yang masih terbuka

- **Model embedding belum dipilih.** Selama `EMBEDDING_MODEL` kosong, memori agen dicari berdasarkan kepentingan dan waktu (tanpa pgvector). Dimensi kolom `vector(1536)` mengikuti skema Tahap 1.
- Approver tugas PM = owner dan admin kantor.
- Nama combo 9router `office-strong` dan `office-fast`.
- Isi Direct Chat tidak disimpan ke memori agen bersama, supaya tidak bocor ke anggota lain. Memori hanya diisi dari ringkasan rapat dan hasil tugas.
- Giliran rapat tidak di-stream per token (outputnya JSON); UI menampilkan indikator mengetik lalu pesan final.
