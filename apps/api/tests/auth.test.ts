import { SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";

const secret = "rahasia-uji-yang-cukup-panjang-untuk-hs256";

beforeAll(() => {
  process.env.SUPABASE_JWT_SECRET = secret;
});

async function token(claims: Record<string, unknown>, aud = "authenticated") {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(aud)
    .setExpirationTime("1h")
    .sign(new TextEncoder().encode(secret));
}

describe("verifyToken (Supabase HS256)", () => {
  it("menerima token Supabase yang valid", async () => {
    const { verifyToken } = await import("../src/plugins/auth.js");
    const user = await verifyToken(await token({ sub: "3f1b0f7e-0000-4000-8000-000000000001", email: "a@b.c" }));
    expect(user).toEqual({ id: "3f1b0f7e-0000-4000-8000-000000000001", email: "a@b.c" });
  });

  it("menolak audience yang salah", async () => {
    const { verifyToken } = await import("../src/plugins/auth.js");
    await expect(verifyToken(await token({ sub: "x" }, "anon"))).rejects.toMatchObject({ statusCode: 401 });
  });

  it("menolak header dev saat AUTH_DEV_BYPASS mati", async () => {
    const { authenticate } = await import("../src/plugins/auth.js");
    await expect(authenticate({ "x-dev-user-id": "3f1b0f7e-0000-4000-8000-000000000001" })).rejects.toMatchObject({ statusCode: 401 });
  });
});

describe("verifyToken (pemilihan verifier)", () => {
  it("menolak token ES256 jika SUPABASE_URL kosong, dengan pesan yang jelas", async () => {
    const { generateKeyPair } = await import("jose");
    const { privateKey } = await generateKeyPair("ES256");
    const es = await new SignJWT({ sub: "3f1b0f7e-0000-4000-8000-000000000001" })
      .setProtectedHeader({ alg: "ES256", kid: "uji" })
      .setAudience("authenticated")
      .setExpirationTime("1h")
      .sign(privateKey);
    const { verifyToken } = await import("../src/plugins/auth.js");
    await expect(verifyToken(es)).rejects.toMatchObject({ statusCode: 401, message: expect.stringContaining("SUPABASE_URL") });
  });
});
