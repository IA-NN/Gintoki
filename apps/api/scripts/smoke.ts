/**
 * Uji asap end-to-end: jalankan API (sebaiknya LLM_PROVIDER=mock, AUTH_DEV_BYPASS=true,
 * WORKER_INLINE=true), lalu: pnpm --filter @avo/api smoke
 * Skrip ini membuat kantor, chat dengan agen, rapat, menyetujui tugas usulan PM,
 * menunggu agen mengerjakannya, dan mengecek event realtime.
 */
import { randomUUID } from "node:crypto";
import { io } from "socket.io-client";

const BASE = process.env.API_URL ?? `http://localhost:${process.env.PORT ?? 4000}`;
const userId = process.env.DEV_USER_ID ?? randomUUID();
const headers = { "content-type": "application/json", "x-dev-user-id": userId, "x-dev-user-name": "Ilham" };
const baseHeaders = { "x-dev-user-id": userId, "x-dev-user-name": "Ilham" };

async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}/api${path}`, { method, headers: body ? headers : baseHeaders, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text}`);
  return (text ? JSON.parse(text) : null) as T;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor<T>(fn: () => Promise<T | undefined | null | false>, label: string, timeoutMs = 20_000): Promise<T> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const v = await fn();
    if (v) return v;
    await sleep(300);
  }
  throw new Error(`Timeout menunggu: ${label}`);
}

const events: { type: string; payload: any }[] = [];

async function main() {
  await api("GET", "/me");
  const ws = await api("POST", "/workspaces", { name: "Kantor Uji" });
  console.log("✓ kantor dibuat", ws.id);

  const socket = io(BASE, { auth: { devUserId: userId }, transports: ["websocket"] });
  socket.on("event", (e: any) => events.push(e));
  await new Promise<void>((resolve, reject) => {
    socket.on("connect_error", reject);
    socket.on("connect", () => socket.emit("join_workspace", { workspace_id: ws.id }, (res: any) => (res.ok ? resolve() : reject(new Error(res.error)))));
  });
  console.log("✓ socket terhubung & join workspace");

  const detail = await api("GET", `/workspaces/${ws.id}`);
  console.log(`✓ ${detail.agents.length} agen: ${detail.agents.map((a: any) => a.name).join(", ")}`);
  const pm = detail.agents.find((a: any) => a.roleKey === "pm");
  const dev = detail.agents.find((a: any) => a.roleKey === "developer");
  const designer = detail.agents.find((a: any) => a.roleKey === "designer");

  // Direct chat
  const room = await api("POST", `/workspaces/${ws.id}/agents/${dev.id}/direct`);
  const sent = await api("POST", `/rooms/${room.id}/messages`, { content: "Halo Raka, apa kabar?" });
  await waitFor(() => Promise.resolve(events.some((e) => e.type === "message.completed" && e.run_id === sent.run_id)), "balasan direct chat");
  const deltas = events.filter((e) => e.type === "message.delta" && e.run_id === sent.run_id).length;
  console.log(`✓ direct chat dibalas (${deltas} event delta)`);

  // PM mengusulkan tugas lewat tool di direct chat
  const pmRoom = await api("POST", `/workspaces/${ws.id}/agents/${pm.id}/direct`);
  const pmSent = await api("POST", `/rooms/${pmRoom.id}/messages`, { content: "Tolong buat rencana untuk landing page" });
  await waitFor(() => Promise.resolve(events.some((e) => e.type === "message.completed" && e.run_id === pmSent.run_id)), "balasan PM");
  console.log("✓ PM mengusulkan tugas lewat tool propose_tasks");

  // Meeting
  const meeting = await api("POST", `/workspaces/${ws.id}/meetings`, {
    title: "Kickoff landing page",
    topic: "Bagaimana kita bikin landing page untuk peluncuran?",
    agent_ids: [dev.id, designer.id],
    max_rounds: 2,
  });
  await waitFor(() => Promise.resolve(events.some((e) => e.type === "meeting.concluded" && e.room_id === meeting.id)), "rapat selesai", 30_000);
  const msgs = await api("GET", `/rooms/${meeting.id}/messages`);
  console.log(`✓ rapat selesai dengan ${msgs.length} pesan, ${events.filter((e) => e.type === "meeting.turn").length} giliran`);

  // Approval & eksekusi tugas
  const tasks = await api<any[]>("GET", `/workspaces/${ws.id}/tasks`);
  const pending = tasks.filter((t) => t.approvalStatus === "pending");
  console.log(`✓ ${pending.length} tugas menunggu persetujuan`);
  const target = pending.find((t) => t.assigneeAgentId)!;
  const blocked = await fetch(`${BASE}/api/tasks/${target.id}/move`, { method: "POST", headers, body: JSON.stringify({ status: "in_progress" }) });
  if (blocked.status !== 409) throw new Error("Tugas usulan seharusnya tidak bisa dipindah sebelum disetujui");
  console.log("✓ tugas usulan ditolak pindah sebelum disetujui (409)");
  await api("POST", `/tasks/${target.id}/approve`, {});
  const done = await waitFor(async () => {
    const t = (await api<any[]>("GET", `/workspaces/${ws.id}/tasks`)).find((x) => x.id === target.id);
    return t?.status === "review" ? t : null;
  }, "agen menyelesaikan tugas");
  console.log(`✓ agen mengerjakan tugas -> Review, dokumen hasil: ${done.resultDocumentId}`);

  // Canvas
  const doc = await api("GET", `/documents/${done.resultDocumentId}`);
  const saved = await api("PUT", `/documents/${doc.id}`, { content: doc.content + "\n\nCatatan dari Ilham.", base_version: doc.currentVersion });
  const stale = await fetch(`${BASE}/api/documents/${doc.id}`, { method: "PUT", headers, body: JSON.stringify({ content: "x", base_version: doc.currentVersion }) });
  if (stale.status !== 409) throw new Error("Simpan dengan versi lama seharusnya 409");
  await api("POST", `/documents/${doc.id}/ask-agent`, { agent_id: designer.id, instruction: "Rapikan dokumen ini" });
  await waitFor(async () => (await api("GET", `/documents/${doc.id}`)).currentVersion > saved.currentVersion, "agen menulis di Canvas");
  console.log("✓ canvas: versi baru, konflik versi 409, agen menulis ulang");

  await api("POST", `/tasks/${target.id}/move`, { status: "done" });
  const runs = await api<any[]>("GET", `/workspaces/${ws.id}/runs`);
  console.log(`✓ kartu dipindah ke Done oleh manusia; ${runs.length} agent_runs tercatat`);
  const types = [...new Set(events.map((e) => e.type))].sort();
  console.log(`✓ event realtime diterima: ${types.join(", ")}`);
  socket.close();
}

main().then(
  () => {
    console.log("\nSemua uji asap lulus.");
    process.exit(0);
  },
  (err) => {
    console.error("✗", err.message);
    process.exit(1);
  },
);
