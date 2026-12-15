# AI Virtual Office

Kantor virtual 3D tempat tim manusia bekerja bersama lima agen AI: Project Manager (Nadia), Developer (Raka), Content Strategist (Sari), UI/UX Designer (Dimas), dan Data Analyst (Bima).

Status: **Tahap 3 (frontend) selesai**. Backend & orkestrasi AI di `apps/api`, frontend kantor 3D di `apps/web`.

## Struktur repo

```
apps/web/              Frontend Next.js 16 + Tailwind 4 + Three.js
  src/app/             Halaman: login & daftar kantor (/), kantor (/office/[id])
  src/components/office/  Kantor 3D bergaya blok (meja, karakter agen, Meeting Room, papan Kanban)
  src/components/panels/  Direct Chat, Meeting Room, Kanban, Shared Canvas
  src/lib/             Klien REST, Socket.IO, store zustand (state realtime), auth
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

# 6. (Terminal lain) Jalankan frontend di http://localhost:3000
cp apps/web/.env.example apps/web/.env.local
pnpm dev:web
#   Atau jalankan API + frontend sekaligus: pnpm dev

# 7. (Opsional) Uji seluruh alur backend: chat, rapat, persetujuan tugas, Kanban, Canvas, realtime
pnpm --filter @avo/api smoke
```

Hasil uji asap yang diharapkan diakhiri dengan `Semua uji asap lulus.`

Test unit: `pnpm test`. Cek tipe: `pnpm typecheck`.

### Frontend (apps/web)

Buka http://localhost:3000, isi nama (mode development), buat kantor, lalu:

- **Kantor 3D**: seret untuk memutar, scroll untuk zoom. Label di atas kepala agen menunjukkan status (Santai, Berpikir, Bekerja, Rapat). Klik meja atau nama agen untuk Direct Chat, klik papan di dinding untuk Kanban.
- **Chat**: Direct Chat 1-on-1, jawaban agen muncul bertahap (streaming). Chat hanya terlihat oleh kamu.
- **Rapat**: pilih topik dan peserta. Agen berjalan ke Meeting Room, yang sedang bicara disorot, dan kamu bisa menyela. Setelah selesai, Nadia (PM) merangkum dan mengusulkan kartu tugas.
- **Kanban**: usulan PM muncul di kotak "Usulan dari PM" dan hanya bisa dikerjakan setelah disetujui owner/admin. Pindahkan kartu dengan seret-lepas atau tombol panah. Kartu yang masuk In Progress dengan agen akan langsung dikerjakan, hasilnya muncul di kartu dan di Canvas.
- **Canvas**: dokumen bersama dengan riwayat versi. Edit sendiri, minta agen menulis ulang, atau pulihkan versi lama. Jika dokumen berubah di tempat lain, editor memuat ulang otomatis (atau memberi peringatan jika kamu punya perubahan yang belum disimpan).

Variabel `apps/web/.env.local`:

| Variabel | Keterangan |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | Alamat backend, default `http://localhost:4000`. Pastikan `CORS_ORIGIN` di backend berisi alamat frontend. |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Isi untuk login Supabase (email + kata sandi). Kosongkan untuk mode development (butuh `AUTH_DEV_BYPASS=true`). |

Build production: `pnpm --filter @avo/web build && pnpm --filter @avo/web start`.

### Memakai 9router & Supabase asli

Panduan langkah demi langkah untuk pemula: **[docs/panduan-9router-supabase.md](docs/panduan-9router-supabase.md)**.
Setelah mengisi `.env`, jalankan `pnpm doctor` untuk mengecek database, migrasi, Redis, kunci Supabase, dan combo 9router sekaligus.

#### Ringkasan 9router

1. Jalankan 9router di komputer kamu (default `http://localhost:20128/v1`) dan buat API key di dashboard-nya.
2. Buat dua combo dengan nama **`office-strong`** (dipakai PM, Developer, Data Analyst) dan **`office-fast`** (Content Strategist, UI/UX Designer). Nama combo ini asumsi; bisa diganti per agen lewat `PATCH /api/workspaces/:id/agents/:agentId` dengan body `{"model": "nama-combo"}`.
3. Ubah `apps/api/.env`:
   ```
   LLM_PROVIDER=openai
   LLM_BASE_URL=http://localhost:20128/v1
   LLM_API_KEY=<api key 9router>
   ```
4. Jika model di combo tidak mendukung function calling, set `LLM_TOOLS_ENABLED=false`.

#### Ringkasan Supabase

1. Jalankan migrasi ke database Supabase: isi `DATABASE_URL` dengan connection string Supabase (session pooler, port 5432) lalu `pnpm db:migrate`. Jika `001_initial_schema.sql` sudah pernah dijalankan manual di SQL Editor, migrator otomatis menandainya selesai dan hanya menjalankan `0002`.
   Jangan jalankan `infra/postgres/00_supabase_stub.sql` di Supabase; file itu hanya untuk Postgres lokal.
2. Isi `SUPABASE_URL` (verifikasi JWT lewat JWKS) dan, jika project masih memakai JWT secret lama, `SUPABASE_JWT_SECRET`. Boleh diisi keduanya: backend memilih sesuai algoritma token (HS256 → secret, ES256/RS256 → JWKS).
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
