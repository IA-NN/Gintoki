/**
 * Menjalankan file SQL di folder drizzle/ secara berurutan, satu kali per file.
 * Jika 0001 sudah pernah dijalankan manual di Supabase SQL Editor, file itu
 * otomatis ditandai selesai (baseline) tanpa dijalankan ulang.
 */
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import "dotenv/config";

const here = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(here, "..", "..", "drizzle");

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL wajib diisi");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`create table if not exists public._app_migrations (
      name text primary key, applied_at timestamptz not null default now())`;
    const applied = new Set((await sql<{ name: string }[]>`select name from public._app_migrations`).map((r) => r.name));
    const files = (await readdir(migrationsDir)).filter((f) => f.endsWith(".sql")).sort();

    for (const file of files) {
      if (applied.has(file)) continue;
      if (file.startsWith("0001")) {
        const [row] = await sql<{ exists: boolean }[]>`select to_regclass('public.workspaces') is not null as exists`;
        if (row?.exists) {
          await sql`insert into public._app_migrations (name) values (${file})`;
          console.log(`- ${file}: tabel sudah ada, ditandai selesai (baseline)`);
          continue;
        }
      }
      const text = await readFile(join(migrationsDir, file), "utf8");
      await sql.begin(async (tx) => {
        await tx.unsafe(text);
        await tx`insert into public._app_migrations (name) values (${file})`;
      });
      console.log(`✓ ${file}`);
    }
    console.log("Migrasi selesai.");
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
