import "dotenv/config";
import { z } from "zod";

const bool = z
  .string()
  .optional()
  .transform((v) => v === "true" || v === "1");

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().default(4000),
  LOG_LEVEL: z.string().default("info"),
  CORS_ORIGIN: z.string().default("http://localhost:3000"),
  TIMEZONE: z.string().default("Asia/Jakarta"),

  DATABASE_URL: z.string().min(1, "DATABASE_URL wajib diisi"),
  REDIS_URL: z.string().default("redis://localhost:6379"),

  // Auth Supabase. Isi salah satu: SUPABASE_JWT_SECRET (HS256, legacy) atau SUPABASE_URL (JWKS).
  SUPABASE_URL: z.string().optional(),
  SUPABASE_JWT_SECRET: z.string().optional(),
  // Hanya untuk development lokal: login cukup dengan header x-dev-user-id.
  AUTH_DEV_BYPASS: bool,

  // LLM lewat 9router (OpenAI-compatible). LLM_PROVIDER=mock untuk jalan tanpa LLM sungguhan.
  LLM_PROVIDER: z.enum(["openai", "mock"]).default("openai"),
  LLM_BASE_URL: z.string().default("http://localhost:20128/v1"),
  LLM_API_KEY: z.string().default(""),
  LLM_DEFAULT_MODEL: z.string().default("office-strong"),
  LLM_TIMEOUT_MS: z.coerce.number().int().default(90_000),
  LLM_MAX_RETRIES: z.coerce.number().int().default(2),
  LLM_MAX_OUTPUT_TOKENS: z.coerce.number().int().default(2_000),
  LLM_TOOLS_ENABLED: z
    .string()
    .optional()
    .transform((v) => v !== "false" && v !== "0"),
  LLM_JSON_MODE: bool,

  // Model embedding belum dipilih (ASUMSI). Kosong = memori dicari berdasarkan kepentingan & waktu.
  EMBEDDING_MODEL: z.string().optional(),
  EMBEDDING_DIMENSIONS: z.coerce.number().int().default(1536),

  // Batas konteks & biaya (asumsi awal dari dokumen arsitektur, bisa disetel).
  CHAT_HISTORY_LIMIT: z.coerce.number().int().default(20),
  MEMORY_TOP_K: z.coerce.number().int().default(5),
  MAX_TOOL_ITERATIONS: z.coerce.number().int().default(3),
  MEETING_MAX_TURNS: z.coerce.number().int().default(20),

  // true = worker BullMQ ikut berjalan di proses API (praktis untuk development).
  WORKER_INLINE: bool,
});

export type Env = z.infer<typeof EnvSchema>;

function loadEnv(): Env {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `- ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Konfigurasi environment tidak valid:\n${issues}`);
  }
  const env = parsed.data;
  if (env.AUTH_DEV_BYPASS && env.NODE_ENV === "production") {
    throw new Error("AUTH_DEV_BYPASS tidak boleh aktif saat NODE_ENV=production");
  }
  return env;
}

export const env = loadEnv();
