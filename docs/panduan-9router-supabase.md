# Panduan: menjalankan AI Virtual Office dengan 9router & Supabase asli

Panduan ini untuk pemula. Ikuti berurutan. Total waktu sekitar 30–45 menit.

> **Penting soal keamanan:** semua kunci (password database, API key, JWT secret) hanya ditulis
> di file `.env` / `.env.local` di komputer kamu. File itu sudah diabaikan oleh git (`.gitignore`),
> jadi tidak akan ikut ter-upload ke GitHub. Jangan menempelkan kunci ke chat, issue, atau commit.

## 0. Yang perlu disiapkan

| Kebutuhan | Untuk apa | Cara dapat |
| --- | --- | --- |
| Node.js 22+ | menjalankan API & frontend | https://nodejs.org (pilih LTS) |
| pnpm 10 | package manager repo ini | setelah Node terpasang: `corepack enable` |
| Git | mengambil kode | https://git-scm.com |
| Docker Desktop | menyalakan **Redis** (antrean rapat & tugas) | https://www.docker.com/products/docker-desktop |
| Akun Supabase (gratis) | database + login pengguna | https://supabase.com |
| 9router | gateway LLM untuk para agen | `npm install -g 9router` |
| Minimal 1 penyedia AI di 9router | otak para agen | akun penyedia gratis/berbayar, atau API key sendiri |

Tanpa Docker? Redis bisa dipasang langsung: macOS `brew install redis && brew services start redis`,
Windows pakai [Memurai](https://www.memurai.com/) (kompatibel Redis), Linux `sudo apt install redis-server`.

## 1. Ambil kode dan install

```bash
git clone https://github.com/ia-nn/gintoki.git
cd gintoki
corepack enable
pnpm install
```

Buat file env dari contoh:

```bash
# macOS / Linux / Git Bash
cp .env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
```

```powershell
# Windows PowerShell
Copy-Item .env.example apps/api/.env
Copy-Item apps/web/.env.example apps/web/.env.local
```

Buka kedua file itu di editor (misal VS Code). Langkah berikut memberi tahu baris mana yang diisi.

## 2. Siapkan Supabase

1. Masuk ke https://supabase.com/dashboard, klik **New project**.
   Isi nama, buat **Database Password** yang kuat dan **simpan** (dipakai di langkah 2.2),
   pilih region terdekat (misal Singapore).
2. **Connection string database.** Klik tombol **Connect** di bagian atas dashboard project,
   pilih **Session pooler**, salin string-nya. Bentuknya:
   `postgresql://postgres.<project-ref>:[YOUR-PASSWORD]@aws-0-<region>.pooler.supabase.com:5432/postgres`
   Ganti `[YOUR-PASSWORD]` (termasuk kurung sikunya) dengan password database kamu, lalu tulis di
   `apps/api/.env`:
   ```
   DATABASE_URL=postgresql://postgres.<project-ref>:PASSWORDMU@aws-0-<region>.pooler.supabase.com:5432/postgres
   ```
   Pakai **Session pooler** (port 5432), bukan "Direct connection" (sering gagal karena hanya IPv6)
   dan bukan "Transaction pooler" (port 6543).
   Jika password berisi karakter khusus seperti `@ # / ?`, ganti password-nya dengan huruf+angka saja
   (Project Settings > Database > Reset database password) supaya URL tidak rusak.
3. **URL dan kunci publik.** Buka **Project Settings > API Keys** (atau menu **Connect**).
   - **Project URL** (`https://<project-ref>.supabase.co`) ditulis di dua tempat:
     `SUPABASE_URL=` di `apps/api/.env` dan `NEXT_PUBLIC_SUPABASE_URL=` di `apps/web/.env.local`.
   - **Publishable key** (`sb_publishable_...`) atau **anon key** lama (tab *Legacy API keys*)
     ditulis di `NEXT_PUBLIC_SUPABASE_ANON_KEY=` di `apps/web/.env.local`.
     Kunci ini memang boleh ada di frontend. **Jangan** pakai *secret key* / *service_role* di sini.
4. **JWT (verifikasi login di backend).** Buka **Project Settings > JWT Keys**.
   - Jika project memakai **JWT signing keys** baru (ada kunci ECC/RSA aktif), cukup `SUPABASE_URL` tadi.
   - Jika masih memakai **Legacy JWT secret**, salin secret itu ke `SUPABASE_JWT_SECRET=` di `apps/api/.env`.
   - Tidak yakin? Isi keduanya. Backend memilih sendiri sesuai jenis token. `pnpm doctor` (langkah 5) akan memberi tahu jika ada yang kurang.
5. **Pengaturan login email.** Buka **Authentication > URL Configuration**, isi **Site URL** dengan
   `http://localhost:3000`. Secara bawaan Supabase mengirim email konfirmasi saat daftar.
   Untuk uji coba cepat, kamu boleh mematikannya di **Authentication > Sign In / Providers > Email > Confirm email**.
6. Matikan mode development login di `apps/api/.env`:
   ```
   AUTH_DEV_BYPASS=false
   ```

## 3. Siapkan 9router

1. Install dan jalankan (biarkan jendela terminal ini tetap terbuka):
   ```bash
   npm install -g 9router
   9router
   ```
   Dashboard terbuka di http://localhost:20128.
2. **Hubungkan penyedia AI** di dashboard (menu Providers): pilih penyedia yang kamu punya,
   misal penyedia gratis yang tersedia di 9router, atau API key dari OpenAI/Gemini/OpenRouter/dll.
3. **Buat dua combo** di menu **Combos > Create New**, namanya harus persis:
   - `office-strong` → dipakai Nadia (PM), Raka (Developer), Bima (Data Analyst). Isi dengan model terkuat yang kamu punya.
   - `office-fast` → dipakai Sari (Content Strategist) dan Dimas (UI/UX). Boleh model yang lebih cepat/murah.
   Urutan model di combo = urutan cadangan: jika model pertama habis kuota/error, 9router pindah ke berikutnya.
   Satu model yang sama boleh dipakai di kedua combo.
4. **API key.** Salin API key dari dashboard 9router (bagian endpoint/API key).
5. Isi `apps/api/.env`:
   ```
   LLM_PROVIDER=openai
   LLM_BASE_URL=http://localhost:20128/v1
   LLM_API_KEY=API_KEY_9ROUTER_KAMU
   LLM_DEFAULT_MODEL=office-strong
   ```
   Jika model di combo tidak mendukung *function calling* (agen error saat memakai tool),
   set `LLM_TOOLS_ENABLED=false`.

## 4. Nyalakan Redis dan buat tabel

```bash
# Redis saja (Postgres tidak perlu, karena sudah pakai Supabase)
docker compose -f infra/docker-compose.yml up -d redis

# Buat semua tabel di Supabase
pnpm db:migrate
```

Hasil yang diharapkan: `✓ 0001_initial_schema.sql`, `✓ 0002_backend_adjustments.sql`, `Migrasi selesai.`
Cek di dashboard Supabase > **Table Editor**: tabel `workspaces`, `agents`, `tasks`, dst. sudah muncul.

## 5. Cek semuanya dengan `pnpm doctor`

```bash
pnpm doctor
```

Perintah ini mengecek database, migrasi, Redis, kunci Supabase, dan mengirim satu pesan uji ke
setiap combo 9router. Kunci rahasia tidak pernah dicetak. Bereskan semua baris bertanda `✗`
(petunjuknya tertulis di bawah tiap baris) sampai muncul `✓ Siap dijalankan`.

## 6. Jalankan aplikasi

```bash
pnpm dev
```

Ini menjalankan API (http://localhost:4000) dan frontend (http://localhost:3000) sekaligus.
Buka http://localhost:3000, **Daftar** dengan email + kata sandi, lalu buat kantor.
Lima agen otomatis dibuat. Coba Direct Chat dengan Nadia: jawabannya sekarang datang dari 9router.

## Masalah yang sering terjadi

| Gejala | Penyebab & solusi |
| --- | --- |
| `password authentication failed` | Password di `DATABASE_URL` salah, atau `[YOUR-PASSWORD]` belum diganti. |
| `ENOTFOUND db.xxxx.supabase.co` | Memakai Direct connection. Ganti ke string **Session pooler**. |
| `Tenant or user not found` | Username pooler harus `postgres.<project-ref>`, salin persis dari tombol Connect. |
| Login berhasil tapi API menjawab 401 `Token tidak valid` | `SUPABASE_URL`/`SUPABASE_JWT_SECRET` salah atau kosong. Jalankan `pnpm doctor`. |
| Setelah daftar muncul "Cek email kamu" | Konfirmasi email masih aktif. Klik link di email, atau matikan *Confirm email* (langkah 2.5). |
| Browser: error CORS | `CORS_ORIGIN` di `apps/api/.env` harus sama dengan alamat frontend (`http://localhost:3000`). |
| Agen tidak menjawab / `Combo "office-fast" gagal` | Combo belum dibuat atau namanya beda. Periksa dashboard 9router. |
| `ECONNREFUSED 127.0.0.1:6379` | Redis belum menyala. Jalankan Docker Desktop lalu `docker compose -f infra/docker-compose.yml up -d redis`. |
| Rapat/tugas tidak pernah jalan | `WORKER_INLINE=true` (default) agar worker ikut di proses API, atau jalankan `pnpm worker` di terminal lain. |
