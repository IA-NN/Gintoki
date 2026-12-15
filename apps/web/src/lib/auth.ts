"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Dua mode login:
 * - Supabase (NEXT_PUBLIC_SUPABASE_URL + NEXT_PUBLIC_SUPABASE_ANON_KEY diisi): token JWT dikirim
 *   sebagai Authorization: Bearer.
 * - Development (env kosong): user cukup mengisi nama. Id disimpan di localStorage dan dikirim
 *   sebagai header x-dev-user-id. Backend harus AUTH_DEV_BYPASS=true.
 */
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
export const supabaseEnabled = Boolean(SUPABASE_URL && SUPABASE_KEY);

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient {
  if (!supabaseEnabled) throw new Error("Supabase belum dikonfigurasi");
  client ??= createClient(SUPABASE_URL, SUPABASE_KEY);
  return client;
}

const DEV_KEY = "avo.devUser";
export type DevUser = { id: string; name: string };

export function getDevUser(): DevUser | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(DEV_KEY);
    return raw ? (JSON.parse(raw) as DevUser) : null;
  } catch {
    return null;
  }
}

export function setDevUser(name: string, id?: string): DevUser {
  const user = { id: id ?? crypto.randomUUID(), name };
  localStorage.setItem(DEV_KEY, JSON.stringify(user));
  return user;
}

async function supabaseToken(): Promise<string | null> {
  if (!supabaseEnabled) return null;
  const { data } = await supabase().auth.getSession();
  return data.session?.access_token ?? null;
}

export async function isLoggedIn(): Promise<boolean> {
  return supabaseEnabled ? Boolean(await supabaseToken()) : Boolean(getDevUser());
}

export async function authHeaders(): Promise<Record<string, string>> {
  if (supabaseEnabled) {
    const token = await supabaseToken();
    return token ? { authorization: `Bearer ${token}` } : {};
  }
  const dev = getDevUser();
  // Header HTTP harus ASCII: huruf di luar ASCII dibuang dari nama.
  return dev ? { "x-dev-user-id": dev.id, "x-dev-user-name": dev.name.replace(/[^\x20-\x7e]/g, "").trim() || "Tamu" } : {};
}

export async function socketAuth(): Promise<Record<string, string>> {
  if (supabaseEnabled) {
    const token = await supabaseToken();
    return token ? { token } : {};
  }
  const dev = getDevUser();
  return dev ? { devUserId: dev.id, devUserName: dev.name } : {};
}

export async function currentUserId(): Promise<string | null> {
  if (supabaseEnabled) {
    const { data } = await supabase().auth.getSession();
    return data.session?.user.id ?? null;
  }
  return getDevUser()?.id ?? null;
}

export async function logout(): Promise<void> {
  if (supabaseEnabled) await supabase().auth.signOut();
  else localStorage.removeItem(DEV_KEY);
}
