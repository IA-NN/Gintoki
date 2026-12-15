/**
 * Cek kesiapan konfigurasi sebelum menjalankan API dengan 9router & Supabase asli.
 *   pnpm doctor            (dari root repo)
 * Membaca apps/api/.env, lalu mengecek: database (Supabase/Postgres), migrasi,
 * Redis, mode login (Supabase JWT), dan 9router (daftar model + uji chat singkat
 * untuk setiap combo yang dipakai agen). Tidak pernah mencetak isi kunci rahasia.
 */
import "dotenv/config";
import { readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { Redis } from "ioredis";

type Status = "ok" | "warn" | "fail" | "info";
const results: { status: Status; title: string; detail?: string }[] = [];
const icon: Record<Status, string> = { ok: "✓", warn: "!", fail: "✗", info: "·" };
function report(status: Status, title: string, detail?: string) {
  results.push({ status, title, detail });
  console.log(`${icon[status]} ${title}${detail ? `\n    ${detail.replace(/\n/g, "\n    ")}` : ""}`);
}

const e = process.env;
const isTrue = (v?: string) => v === "true" || v === "1";
const here = dirname(fileURLToPath(import.meta.url));

/** Host saja dari URL, tanpa user/kata sandi. */
function safeHost(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname}${u.port ? `:${u.port}` : ""}`;
  } catch {
    return "(URL tidak valid)";
  }
}

async function checkDatabase(): Promise<string[]> {
  console.log("\n[Database]");
  const url = e.DATABASE_URL;
  if (!url) {
    report("fail", "DATABASE_URL kosong", "Isi di apps/api/.env. Untuk Supabase: tombol Connect > Session pooler.");
    return [];
  }
  const host = safeHost(url);
  const isSupabase = /supabase\.(co|com)/.test(url);
  if (url.includes(":6543")) {
    report("warn", `DATABASE_URL memakai port 6543 (transaction pooler) di ${host}`, "Disarankan Session pooler (port 5432) agar migrasi & koneksi lama berjalan normal.");
  }
  if (url.includes("[YOUR-PASSWORD]")) {
    report("fail", "DATABASE_URL masih berisi [YOUR-PASSWORD]", "Ganti dengan kata sandi database Supabase kamu (tanpa kurung siku).");
    return [];
  }
  const sql = postgres(url, { max: 1, connect_timeout: 15, onnotice: () => {}, prepare: !url.includes(":6543") });
  const models: string[] = [];
  try {
    const [v] = await sql<{ version: string }[]>`select version()`;
    report("ok", `Terhubung ke database ${host}${isSupabase ? " (Supabase)" : ""}`, v?.version.split(",")[0]);

    const [authRow] = await sql<{ ok: boolean }[]>`select to_regclass('auth.users') is not null as ok`;
    if (!authRow?.ok) {
      report("fail", "Skema auth.users tidak ada", "Database ini bukan Supabase. Untuk Postgres lokal, pakai docker compose (otomatis memuat stub auth).");
    }
    const [vec] = await sql<{ ok: boolean }[]>`select exists(select 1 from pg_available_extensions where name = 'vector') as ok`;
    report(vec?.ok ? "ok" : "fail", vec?.ok ? "Ekstensi pgvector tersedia" : "Ekstensi pgvector tidak tersedia di database ini");

    const files = (await readdir(join(here, "..", "drizzle"))).filter((f) => f.endsWith(".sql")).sort();
    const [mt] = await sql<{ ok: boolean }[]>`select to_regclass('public._app_migrations') is not null as ok`;
    const applied = mt?.ok ? new Set((await sql<{ name: string }[]>`select name from public._app_migrations`).map((r) => r.name)) : new Set<string>();
    const pending = files.filter((f) => !applied.has(f));
    if (pending.length) {
      report("fail", `Migrasi belum dijalankan: ${pending.join(", ")}`, "Jalankan: pnpm db:migrate");
    } else {
      report("ok", `Semua migrasi sudah dijalankan (${files.length} file)`);
      const rows = await sql<{ model: string }[]>`select distinct model from public.agents`;
      models.push(...rows.map((r) => r.model));
    }
  } catch (err) {
    const msg = (err as Error).message;
    let hint = "";
    if (/password authentication failed/i.test(msg)) hint = "Kata sandi database salah. Reset di Supabase: Project Settings > Database > Reset database password.";
    else if (/ENOTFOUND|getaddrinfo/i.test(msg)) hint = "Host tidak ditemukan. Untuk Supabase, pakai string Session pooler (host ...pooler.supabase.com), karena host db.xxx.supabase.co hanya IPv6.";
    else if (/ECONNREFUSED/i.test(msg)) hint = "Database tidak menyala. Untuk lokal: docker compose -f infra/docker-compose.yml up -d postgres redis";
    else if (/Tenant or user not found/i.test(msg)) hint = "Username pooler salah. Pakai persis string dari tombol Connect (user postgres.<project-ref>).";
    report("fail", `Gagal terhubung ke database ${host}`, `${msg}${hint ? `\n${hint}` : ""}`);
  } finally {
    await sql.end({ timeout: 2 }).catch(() => {});
  }
  return models;
}

async function checkRedis() {
  console.log("\n[Redis]");
  const url = e.REDIS_URL || "redis://localhost:6379";
  const redis = new Redis(url, { lazyConnect: true, maxRetriesPerRequest: 1, connectTimeout: 5000, retryStrategy: () => null });
  try {
    await redis.connect();
    const pong = await redis.ping();
    report(pong === "PONG" ? "ok" : "fail", `Redis menjawab di ${safeHost(url)}`);
  } catch (err) {
    report("fail", `Redis tidak bisa dihubungi di ${safeHost(url)}`, `${(err as Error).message}\nNyalakan Redis: docker compose -f infra/docker-compose.yml up -d redis`);
  } finally {
    redis.disconnect();
  }
}

async function checkAuth() {
  console.log("\n[Login]");
  if (isTrue(e.AUTH_DEV_BYPASS)) {
    report("warn", "AUTH_DEV_BYPASS=true (mode development)", "Siapa pun bisa masuk hanya dengan nama. Set false untuk memakai login Supabase.");
  }
  const url = e.SUPABASE_URL?.replace(/\/$/, "");
  const hasSecret = Boolean(e.SUPABASE_JWT_SECRET);
  if (!url && !hasSecret) {
    report(isTrue(e.AUTH_DEV_BYPASS) ? "info" : "fail", "SUPABASE_URL dan SUPABASE_JWT_SECRET kosong", "Isi SUPABASE_URL (https://<project-ref>.supabase.co).");
    return;
  }
  if (url) {
    try {
      const res = await fetch(`${url}/auth/v1/.well-known/jwks.json`, { signal: AbortSignal.timeout(10_000) });
      const body = (await res.json().catch(() => ({}))) as { keys?: { alg?: string }[] };
      const keys = body.keys ?? [];
      if (!res.ok) report("fail", `JWKS Supabase menjawab HTTP ${res.status}`, "Periksa SUPABASE_URL (Project Settings > API > Project URL).");
      else if (keys.length) report("ok", `SUPABASE_URL valid, JWT signing keys aktif (${keys.map((k) => k.alg).join(", ")})`);
      else if (hasSecret) report("ok", "SUPABASE_URL valid; project memakai JWT secret lama (HS256) dan SUPABASE_JWT_SECRET sudah diisi");
      else report("fail", "Project Supabase memakai JWT secret lama (HS256), tapi SUPABASE_JWT_SECRET kosong", "Salin Legacy JWT secret dari Project Settings > JWT Keys ke SUPABASE_JWT_SECRET.");
    } catch (err) {
      report("fail", "Tidak bisa menghubungi Supabase", (err as Error).message);
    }
  } else {
    report("ok", "SUPABASE_JWT_SECRET diisi (token HS256)", "Isi juga SUPABASE_URL agar tetap jalan jika project pindah ke JWT signing keys baru.");
  }
}

async function checkLlm(agentModels: string[]) {
  console.log("\n[LLM / 9router]");
  if ((e.LLM_PROVIDER ?? "openai") === "mock") {
    report("warn", "LLM_PROVIDER=mock", "Agen memakai jawaban contoh. Set LLM_PROVIDER=openai untuk 9router sungguhan.");
    return;
  }
  const base = (e.LLM_BASE_URL || "http://localhost:20128/v1").replace(/\/$/, "");
  const headers = { "content-type": "application/json", authorization: `Bearer ${e.LLM_API_KEY || "9router-local"}` };
  if (!e.LLM_API_KEY) report("warn", "LLM_API_KEY kosong", "Jika 9router meminta API key, buat di dashboard 9router lalu isi LLM_API_KEY.");

  let available: string[] = [];
  try {
    const res = await fetch(`${base}/models`, { headers, signal: AbortSignal.timeout(10_000) });
    if (res.status === 401 || res.status === 403) {
      report("fail", `9router menolak API key (HTTP ${res.status})`, "Periksa LLM_API_KEY (salin ulang dari dashboard 9router).");
      return;
    }
    const body = (await res.json().catch(() => ({}))) as { data?: { id: string }[] };
    available = (body.data ?? []).map((m) => m.id);
    report("ok", `9router menjawab di ${base}`, available.length ? `${available.length} model/combo terdaftar` : undefined);
  } catch (err) {
    report("fail", `Tidak bisa menghubungi 9router di ${base}`, `${(err as Error).message}\nPastikan 9router berjalan (perintah: 9router) dan dashboard http://localhost:20128 bisa dibuka.`);
    return;
  }

  const wanted = [...new Set([e.LLM_DEFAULT_MODEL || "office-strong", "office-strong", "office-fast", ...agentModels])];
  for (const model of wanted) {
    const listed = available.length === 0 || available.includes(model);
    try {
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers,
        signal: AbortSignal.timeout(Number(e.LLM_TIMEOUT_MS) || 90_000),
        body: JSON.stringify({ model, max_tokens: 20, messages: [{ role: "user", content: "Balas satu kata saja: siap" }] }),
      });
      const text = await res.text();
      if (!res.ok) {
        report("fail", `Combo "${model}" gagal (HTTP ${res.status})`, `${text.slice(0, 300)}\n${listed ? "" : `Buat combo bernama "${model}" di dashboard 9router (menu Combos).`}`.trim());
        continue;
      }
      const reply = (JSON.parse(text) as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content ?? "";
      report("ok", `Combo "${model}" menjawab`, reply.trim().slice(0, 80) || "(jawaban kosong)");
    } catch (err) {
      report("fail", `Combo "${model}" gagal`, (err as Error).message);
    }
  }
}

async function main() {
  console.log("Cek kesiapan AI Virtual Office (apps/api/.env)");
  const agentModels = await checkDatabase();
  await checkRedis();
  await checkAuth();
  await checkLlm(agentModels);

  console.log("\n[Lainnya]");
  report("info", `CORS_ORIGIN = ${e.CORS_ORIGIN || "http://localhost:3000"}`, "Harus sama dengan alamat frontend yang dibuka di browser.");

  const fails = results.filter((r) => r.status === "fail").length;
  const warns = results.filter((r) => r.status === "warn").length;
  console.log(`\n${fails ? `✗ ${fails} masalah harus dibereskan` : "✓ Siap dijalankan"}${warns ? `, ${warns} peringatan` : ""}.`);
  process.exit(fails ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
