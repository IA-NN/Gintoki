# Referensi API backend (Tahap 2)

Semua endpoint di bawah prefix `/api` dan butuh `Authorization: Bearer <access_token Supabase>`.
Saat `AUTH_DEV_BYPASS=true`, cukup header `x-dev-user-id: <uuid>` (opsional `x-dev-user-name`).
Error selalu berbentuk `{ "error": "<kode>", "message": "<pesan>" }`. Skema body ada di `packages/contracts/src/api.ts`.

## Kantor & agen

| Method | Path | Keterangan |
| --- | --- | --- |
| GET | `/health` | Cek server dan database (tanpa auth) |
| GET | `/me` | Profil dan daftar kantor user |
| POST | `/workspaces` | Buat kantor `{ name, seed_agents? }`; pembuat jadi owner, 5 agen bawaan dibuat |
| GET | `/workspaces/:id` | Kantor, peran saya, anggota, agen |
| PATCH | `/workspaces/:id` | Owner/admin: `{ name?, project_context? }` (dipakai sebagai `{{project_context}}`) |
| POST | `/workspaces/:id/members` | Owner/admin: `{ user_id, role }` |
| GET | `/workspaces/:id/agents` | Daftar agen |
| PATCH | `/workspaces/:id/agents/:agentId` | Owner/admin: ubah prompt, model (combo 9router), suhu, skill, posisi meja |
| POST | `/workspaces/:id/agents/:agentId/direct` | Buka/ambil room Direct Chat dengan agen |
| GET | `/workspaces/:id/runs` | Log run agen (model, token, durasi, error) |

## Room, chat, rapat

| Method | Path | Keterangan |
| --- | --- | --- |
| GET | `/workspaces/:id/rooms` | Semua rapat + Direct Chat milik saya |
| GET | `/rooms/:id` | Detail room dan peserta |
| GET | `/rooms/:id/messages?before=&limit=` | Riwayat pesan (urut lama → baru) |
| POST | `/rooms/:id/messages` | `{ content }` → 202 `{ message, run_id }`. Balasan agen lewat WebSocket |
| POST | `/workspaces/:id/meetings` | `{ title, topic, agent_ids, max_rounds? }` → 202, rapat jalan di worker |
| POST | `/rooms/:id/stop` | Hentikan rapat di giliran berikutnya |

## Tugas (Kanban)

| Method | Path | Keterangan |
| --- | --- | --- |
| GET | `/workspaces/:id/tasks` | Semua kartu |
| POST | `/workspaces/:id/tasks` | Kartu dari anggota tim (tanpa persetujuan) |
| PATCH | `/tasks/:id` | Ubah judul, deskripsi, prioritas, agen, tenggat |
| POST | `/tasks/:id/move` | `{ status, position? }`. In Progress + agen = agen mulai bekerja. 409 jika usulan belum disetujui |
| POST | `/tasks/:id/approve` | Owner/admin. `{ auto_start? }` (default true) |
| POST | `/tasks/:id/reject` | Owner/admin. `{ note? }` |
| POST | `/tasks/:id/run` | Jalankan ulang agen untuk kartu In Progress |
| GET | `/tasks/:id/events` | Riwayat kartu |
| DELETE | `/tasks/:id` | Pembuat, owner, atau admin |

## Canvas

| Method | Path | Keterangan |
| --- | --- | --- |
| GET | `/workspaces/:id/documents` | Daftar dokumen |
| POST | `/workspaces/:id/documents` | `{ title, doc_type?, content?, task_id? }` |
| GET | `/documents/:id` | Isi dokumen |
| PUT | `/documents/:id` | `{ content, base_version, title?, change_summary? }`. 409 jika versi bentrok, 423 jika agen sedang menulis |
| GET | `/documents/:id/versions` | Riwayat versi |
| POST | `/documents/:id/versions/:v/restore` | Kembalikan versi lama (sebagai versi baru) |
| POST | `/documents/:id/ask-agent` | `{ agent_id, instruction }` → 202, agen menulis ulang dokumen |

## Realtime (Socket.IO)

```ts
import { io } from "socket.io-client";
const socket = io("http://localhost:4000", { auth: { token: supabaseAccessToken } });
socket.emit("join_workspace", { workspace_id }, (res) => console.log(res)); // { ok: true }
socket.on("event", (e) => { /* { type, workspace_id, room_id?, agent_id?, run_id?, payload, ts } */ });
```

| Event | Payload | Dipakai di UI |
| --- | --- | --- |
| `agent.status` | `{ status, activity }` | Gelembung status & animasi avatar |
| `message.created` | pesan (bisa kosong, `is_streaming`) | Tambah bubble baru |
| `message.delta` | `{ message_id, delta }` | Teks muncul bertahap |
| `message.completed` | pesan final | Ganti teks sementara |
| `meeting.turn` | `{ round, speaker_agent_id, speaker_name, reason }` | Sorot avatar yang bicara |
| `meeting.concluded` | `{ summary, proposed_task_ids }` | Ringkasan rapat |
| `task.updated` | kartu | Kartu pindah kolom / hasil muncul |
| `task.approval_requested` | kartu | Kolom "Usulan dari PM" |
| `canvas.updated` | `{ document_id, title, version, author_type, change_summary }` | Muat ulang Canvas |
| `run.error` | `{ message, retryable }` | Notifikasi & tombol coba lagi |
| `presence.updated` | `{ online_user_ids }` | Avatar anggota tim yang online |

Event Direct Chat hanya dikirim ke pemilik chat. Setelah reconnect, panggil ulang endpoint REST untuk mengambil data terbaru.
