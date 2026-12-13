import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "../config/env.js";
import * as schema from "./schema/index.js";

export const sql = postgres(env.DATABASE_URL, {
  max: 10,
  // Supabase pooler (transaction mode, port 6543) tidak mendukung prepared statement.
  prepare: !env.DATABASE_URL.includes(":6543"),
  onnotice: () => {},
});

export const db = drizzle(sql, { schema });
export type Db = typeof db;

export async function closeDb(): Promise<void> {
  await sql.end({ timeout: 5 });
}
