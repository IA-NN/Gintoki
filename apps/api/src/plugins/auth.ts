import type { FastifyInstance, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify, type JWTPayload } from "jose";
import { sql } from "../db/client.js";
import { env } from "../config/env.js";
import { HttpError } from "./errors.js";

export type AuthUser = { id: string; email?: string };

declare module "fastify" {
  interface FastifyRequest {
    user: AuthUser;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const jwks = env.SUPABASE_URL
  ? createRemoteJWKSet(new URL(`${env.SUPABASE_URL.replace(/\/$/, "")}/auth/v1/.well-known/jwks.json`))
  : null;
const hsSecret = env.SUPABASE_JWT_SECRET ? new TextEncoder().encode(env.SUPABASE_JWT_SECRET) : null;

/**
 * Verifikasi access token Supabase. Dipakai juga oleh gateway Socket.IO.
 * Token HS256 (JWT secret lama) diverifikasi dengan SUPABASE_JWT_SECRET, token lain
 * (ES256/RS256, JWT signing keys baru) lewat JWKS dari SUPABASE_URL. Jadi aman
 * mengisi keduanya, termasuk saat project sedang migrasi ke signing keys baru.
 */
export async function verifyToken(token: string): Promise<AuthUser> {
  let payload: JWTPayload;
  try {
    const { alg } = decodeProtectedHeader(token);
    if (alg === "HS256" && hsSecret) {
      ({ payload } = await jwtVerify(token, hsSecret, { audience: "authenticated" }));
    } else if (alg !== "HS256" && jwks) {
      ({ payload } = await jwtVerify(token, jwks, { audience: "authenticated" }));
    } else if (alg === "HS256") {
      throw new Error("token HS256 butuh SUPABASE_JWT_SECRET (JWT secret lama project Supabase)");
    } else {
      throw new Error(`token ${alg} butuh SUPABASE_URL untuk verifikasi lewat JWKS`);
    }
  } catch (err) {
    throw new HttpError(401, `Token tidak valid: ${(err as Error).message}`, "unauthorized");
  }
  if (!payload.sub) throw new HttpError(401, "Token tanpa sub", "unauthorized");
  return { id: payload.sub, email: typeof payload.email === "string" ? payload.email : undefined };
}

/**
 * Mode dev: user cukup dikenali dari header x-dev-user-id. Baris auth.users dibuat
 * otomatis (hanya bekerja dengan stub auth lokal), dan trigger membuat profilnya.
 */
export async function resolveDevUser(userId: string, name?: string): Promise<AuthUser> {
  if (!UUID_RE.test(userId)) throw new HttpError(401, "x-dev-user-id harus UUID", "unauthorized");
  const displayName = name ?? `dev-${userId.slice(0, 4)}`;
  await sql`
    insert into auth.users (id, email, raw_user_meta_data)
    values (${userId}, ${`${userId}@dev.local`}, ${JSON.stringify({ display_name: displayName })}::jsonb)
    on conflict (id) do nothing`;
  return { id: userId, email: `${userId}@dev.local` };
}

export async function authenticate(headers: Record<string, unknown>): Promise<AuthUser> {
  const devId = headers["x-dev-user-id"];
  if (env.AUTH_DEV_BYPASS && typeof devId === "string") {
    const devName = typeof headers["x-dev-user-name"] === "string" ? (headers["x-dev-user-name"] as string) : undefined;
    return resolveDevUser(devId, devName);
  }
  const auth = headers["authorization"];
  if (typeof auth !== "string" || !auth.startsWith("Bearer ")) {
    throw new HttpError(401, "Header Authorization: Bearer <token> wajib ada", "unauthorized");
  }
  return verifyToken(auth.slice(7));
}

export default fp(async (app: FastifyInstance) => {
  app.decorateRequest("user", null as unknown as AuthUser);
  app.addHook("onRequest", async (req: FastifyRequest) => {
    if (req.url === "/api/health" || req.method === "OPTIONS") return;
    req.user = await authenticate(req.headers as Record<string, unknown>);
  });
});
