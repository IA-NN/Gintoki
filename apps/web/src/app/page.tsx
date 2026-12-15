"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError, get, post } from "@/lib/api";
import { getDevUser, isLoggedIn, logout, setDevUser, supabase, supabaseEnabled } from "@/lib/auth";
import type { MeResponse, Workspace } from "@/lib/types";
import { Logo } from "@/components/ui/Logo";

/** Halaman awal: login, lalu pilih atau buat kantor. */
export default function Home() {
  const [state, setState] = useState<"loading" | "login" | "ready">("loading");
  const [me, setMe] = useState<MeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadMe = async () => {
    try {
      setMe(await get<MeResponse>("/me"));
      setState("ready");
      setError(null);
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof ApiError && e.status === 401) setState("login");
      else setState("ready");
    }
  };

  useEffect(() => {
    void isLoggedIn().then((ok) => (ok ? loadMe() : setState("login")));
  }, []);

  return (
    <main className="min-h-full bg-[radial-gradient(circle_at_top,#d7eefc,#fff_60%)]">
      <div className="mx-auto flex max-w-xl flex-col gap-6 px-5 py-12">
        <div className="flex items-center gap-3">
          <Logo size={44} />
          <div>
            <h1 className="text-3xl">AI Virtual Office</h1>
            <p className="text-mut">Kantor 3D tempat tim kamu bekerja bareng lima agen AI.</p>
          </div>
        </div>
        {state === "loading" && <p className="text-mut">Memuat…</p>}
        {state === "login" && <LoginForm onDone={loadMe} />}
        {state === "ready" && (
          <Workspaces
            me={me}
            error={error}
            onRetry={loadMe}
            onLogout={async () => {
              await logout();
              setMe(null);
              setState("login");
            }}
          />
        )}
      </div>
    </main>
  );
}

function LoginForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState(getDevUser()?.name ?? "");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"in" | "up">("in");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  if (!supabaseEnabled) {
    return (
      <form
        className="card flex flex-col gap-3 rounded-2xl border border-line bg-white p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          setDevUser(name.trim());
          onDone();
        }}
      >
        <h2 className="text-xl">Masuk (mode development)</h2>
        <p className="text-sm text-mut">Supabase belum diatur, jadi cukup isi nama. Backend harus memakai AUTH_DEV_BYPASS=true.</p>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Nama kamu
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="mis. Ilham" autoFocus />
        </label>
        <button className="btn-chunky h-11 rounded-xl bg-accent font-display text-base font-semibold text-white">Masuk</button>
      </form>
    );
  }

  return (
    <form
      className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setMsg(null);
        const auth = supabase().auth;
        const res =
          mode === "in"
            ? await auth.signInWithPassword({ email, password })
            : await auth.signUp({ email, password, options: { data: { display_name: name || email.split("@")[0] } } });
        setBusy(false);
        if (res.error) return setMsg(res.error.message);
        if (!res.data.session) return setMsg("Cek email kamu untuk konfirmasi akun, lalu masuk.");
        onDone();
      }}
    >
      <h2 className="text-xl">{mode === "in" ? "Masuk" : "Daftar akun"}</h2>
      {mode === "up" && (
        <label className="flex flex-col gap-1 text-sm font-medium">
          Nama tampilan
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
      )}
      <label className="flex flex-col gap-1 text-sm font-medium">
        Email
        <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Kata sandi
        <input className="input" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      {msg && <p className="text-sm text-accent-ink">{msg}</p>}
      <button disabled={busy} className="btn-chunky h-11 rounded-xl bg-accent font-display text-base font-semibold text-white">
        {busy ? "Sebentar…" : mode === "in" ? "Masuk" : "Daftar"}
      </button>
      <button type="button" className="text-sm text-mut underline" onClick={() => setMode(mode === "in" ? "up" : "in")}>
        {mode === "in" ? "Belum punya akun? Daftar" : "Sudah punya akun? Masuk"}
      </button>
    </form>
  );
}

function Workspaces({ me, error, onRetry, onLogout }: { me: MeResponse | null; error: string | null; onRetry: () => void; onLogout: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  if (!me) {
    return (
      <div className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-5">
        <p className="text-accent-ink">{error ?? "Gagal memuat data."}</p>
        <div className="flex gap-2">
          <button className="h-10 rounded-lg bg-ink px-4 font-semibold text-white" onClick={onRetry}>
            Coba lagi
          </button>
          <button className="h-10 rounded-lg border border-line px-4" onClick={onLogout}>
            Keluar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <p>
          Halo, <b>{me.profile.displayName}</b>
        </p>
        <button className="text-sm text-mut underline" onClick={onLogout}>
          Keluar
        </button>
      </div>
      <section className="flex flex-col gap-2">
        <h2 className="text-xl">Kantor kamu</h2>
        {me.workspaces.length === 0 && <p className="text-sm text-mut">Belum ada kantor. Buat satu di bawah, lima agen AI langsung disiapkan.</p>}
        {me.workspaces.map((w) => (
          <Link
            key={w.id}
            href={`/office/${w.id}`}
            className="flex items-center justify-between rounded-xl border border-line bg-white px-4 py-3 hover:border-ink"
          >
            <span className="font-display text-lg font-semibold">{w.name}</span>
            <span className="rounded-full bg-soft px-2.5 py-0.5 text-xs text-mut">{w.role}</span>
          </Link>
        ))}
      </section>
      <form
        className="flex flex-col gap-2 rounded-2xl border border-line bg-white p-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          setBusy(true);
          setMsg(null);
          try {
            const ws = await post<Workspace>("/workspaces", { name: name.trim() });
            router.push(`/office/${ws.id}`);
          } catch (err) {
            setMsg((err as Error).message);
            setBusy(false);
          }
        }}
      >
        <label className="flex flex-col gap-1 text-sm font-medium">
          Buat kantor baru
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="mis. Kantor Tim Produk" />
        </label>
        {msg && <p className="text-sm text-accent-ink">{msg}</p>}
        <button disabled={busy} className="btn-chunky h-11 rounded-xl bg-accent font-display text-base font-semibold text-white">
          {busy ? "Menyiapkan kantor…" : "Buat kantor"}
        </button>
      </form>
    </div>
  );
}
