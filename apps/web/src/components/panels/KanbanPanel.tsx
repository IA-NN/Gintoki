"use client";

import { useState } from "react";
import { del, get, patch, post } from "@/lib/api";
import { agentColor } from "@/lib/agents";
import { canApprove, useOffice } from "@/lib/store";
import type { Task, TaskEvent, TaskPriority, TaskStatus } from "@/lib/types";
import { Avatar } from "@/components/ui/Avatar";
import { Markdown } from "@/components/ui/Markdown";

const COLUMNS: { status: TaskStatus; label: string }[] = [
  { status: "todo", label: "To Do" },
  { status: "in_progress", label: "In Progress" },
  { status: "review", label: "Review" },
  { status: "done", label: "Done" },
];
const PRIORITY: Record<TaskPriority, { label: string; cls: string }> = {
  low: { label: "Rendah", cls: "bg-slate-100 text-slate-700" },
  medium: { label: "Sedang", cls: "bg-sky-100 text-sky-800" },
  high: { label: "Tinggi", cls: "bg-amber-100 text-amber-900" },
  urgent: { label: "Mendesak", cls: "bg-red-100 text-red-800" },
};
const EVENT_LABEL: Record<string, string> = {
  created: "dibuat",
  approved: "disetujui",
  rejected: "ditolak",
  assigned: "agen diganti",
  status_changed: "pindah kolom",
  result_added: "hasil ditambahkan",
};

async function act(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    useOffice.getState().toast((e as Error).message, "error");
  }
}

/** Papan Kanban. Kartu usulan PM tampil terpisah dan baru bisa dikerjakan setelah disetujui owner/admin. */
export function KanbanPanel() {
  const tasks = useOffice((s) => s.tasks);
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<TaskStatus | null>(null);
  const [showRejected, setShowRejected] = useState(false);

  const proposals = tasks.filter((t) => t.approvalStatus === "pending");
  const rejected = tasks.filter((t) => t.approvalStatus === "rejected");
  const live = tasks.filter((t) => t.approvalStatus === "approved" || t.approvalStatus === "not_required");

  const drop = (status: TaskStatus) => {
    const t = tasks.find((x) => x.id === dragId);
    setDragId(null);
    setOver(null);
    if (!t || t.status === status) return;
    void moveTask(t, status);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-3">
      <NewTaskForm />
      {proposals.length > 0 && (
        <section className="rounded-xl border border-dashed border-accent bg-accent-soft p-2.5" aria-label="Usulan dari PM">
          <h3 className="mb-2 flex items-center gap-2 text-base">
            Usulan dari PM <span className="font-sans text-xs font-medium text-mut">menunggu persetujuan</span>
          </h3>
          {proposals.map((t) => (
            <TaskCard key={t.id} task={t} />
          ))}
        </section>
      )}
      {COLUMNS.map((col) => {
        const list = live.filter((t) => t.status === col.status).sort((a, b) => a.position - b.position);
        return (
          <section
            key={col.status}
            aria-label={col.label}
            onDragOver={(e) => {
              if (!dragId) return;
              e.preventDefault();
              setOver(col.status);
            }}
            onDragLeave={() => setOver((o) => (o === col.status ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              drop(col.status);
            }}
            className={`rounded-xl p-1 transition-colors ${over === col.status ? "bg-sky-50 outline-2 outline-dashed outline-sky-400" : ""}`}
          >
            <h3 className="mb-2 flex items-center gap-2 text-base">
              {col.label} <span className="font-sans text-xs font-medium text-mut">{list.length}</span>
            </h3>
            {list.length === 0 && <p className="mb-2 text-[13px] text-mut">Kosong. Seret kartu ke sini.</p>}
            {list.map((t) => (
              <TaskCard key={t.id} task={t} onDragStart={() => setDragId(t.id)} onDragEnd={() => setDragId(null)} />
            ))}
          </section>
        );
      })}
      {rejected.length > 0 && (
        <section>
          <button className="text-sm text-mut underline" onClick={() => setShowRejected((v) => !v)}>
            {showRejected ? "Sembunyikan" : "Tampilkan"} {rejected.length} usulan ditolak
          </button>
          {showRejected && <div className="mt-2">{rejected.map((t) => <TaskCard key={t.id} task={t} />)}</div>}
        </section>
      )}
    </div>
  );
}

async function moveTask(t: Task, status: TaskStatus) {
  const st = useOffice.getState();
  await act(async () => {
    const updated = await post<Task>(`/tasks/${t.id}/move`, { status });
    st.upsertTask(updated);
    if (status === "in_progress" && updated.assigneeAgentId) {
      const a = st.agents.find((x) => x.id === updated.assigneeAgentId);
      st.toast(`${a?.name ?? "Agen"} mulai mengerjakan "${updated.title}".`);
    }
  });
}

function TaskCard({ task, onDragStart, onDragEnd }: { task: Task; onDragStart?: () => void; onDragEnd?: () => void }) {
  const agents = useOffice((s) => s.agents);
  const myRole = useOffice((s) => s.myRole);
  const openDoc = useOffice((s) => s.openDoc);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const agent = agents.find((a) => a.id === task.assigneeAgentId);
  const proposer = agents.find((a) => a.id === task.proposedByAgentId);
  const pending = task.approvalStatus === "pending";
  const approver = canApprove(myRole);
  const idx = COLUMNS.findIndex((c) => c.status === task.status);
  const prio = PRIORITY[task.priority];
  const draggable = Boolean(onDragStart) && !pending;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    await act(fn);
    setBusy(false);
  };

  return (
    <article
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        onDragStart?.();
      }}
      onDragEnd={onDragEnd}
      className={`mb-2 rounded-[10px] border border-line bg-white px-3 py-2.5 ${draggable ? "cursor-grab active:cursor-grabbing" : ""}`}
    >
      <button className="block w-full text-left" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <p className="mb-1.5 text-sm font-medium">{task.title}</p>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-mut">
          {agent ? (
            <span className="flex items-center gap-1">
              <Avatar name={agent.name} color={agentColor(agent)} size={22} />
              {agent.name}
            </span>
          ) : (
            <span>Belum ada agen</span>
          )}
          <span className={`rounded-full px-2 py-0.5 ${prio.cls}`}>{prio.label}</span>
          {typeof task.metadata?.estimate === "string" && <span>· ukuran {task.metadata.estimate}</span>}
          {proposer && <span>· diusulkan {proposer.name}</span>}
          {task.status === "in_progress" && agent?.status === "working" && <span className="text-blue-700">· sedang dikerjakan…</span>}
        </div>
      </button>

      {task.blockedReason && <p className="mt-2 rounded-lg bg-amber-50 px-2 py-1.5 text-[13px] text-amber-900">Terhambat: {task.blockedReason}</p>}
      {task.approvalStatus === "rejected" && <p className="mt-2 text-[13px] text-mut">Ditolak{task.rejectionNote ? `: ${task.rejectionNote}` : ""}</p>}

      {task.result && (
        <div className={`mt-2 overflow-hidden rounded-lg bg-soft px-2 py-1.5 text-[13px] ${open ? "" : "max-h-24"}`}>
          <Markdown>{task.result}</Markdown>
        </div>
      )}

      {open && <TaskDetail task={task} />}

      <div className="mt-2 flex flex-wrap gap-1.5">
        {pending && approver && (
          <>
            <button disabled={busy} className="btn btn-primary" onClick={() => run(async () => useOffice.getState().upsertTask(await post<Task>(`/tasks/${task.id}/approve`, { auto_start: true })))}>
              Setujui{agent ? " & mulai" : ""}
            </button>
            <button
              disabled={busy}
              className="btn"
              onClick={() => {
                const note = window.prompt("Alasan menolak (opsional):") ?? undefined;
                void run(async () => useOffice.getState().upsertTask(await post<Task>(`/tasks/${task.id}/reject`, { note: note || undefined })));
              }}
            >
              Tolak
            </button>
          </>
        )}
        {pending && !approver && <span className="text-xs text-mut">Menunggu persetujuan owner/admin.</span>}
        {!pending && task.approvalStatus !== "rejected" && (
          <>
            {idx > 0 && (
              <button disabled={busy} className="btn" onClick={() => run(() => moveTask(task, COLUMNS[idx - 1]!.status))} aria-label={`Pindah ke ${COLUMNS[idx - 1]!.label}`}>
                ← {COLUMNS[idx - 1]!.label}
              </button>
            )}
            {idx < COLUMNS.length - 1 && (
              <button disabled={busy} className="btn btn-dark" onClick={() => run(() => moveTask(task, COLUMNS[idx + 1]!.status))} aria-label={`Pindah ke ${COLUMNS[idx + 1]!.label}`}>
                {task.status === "review" ? "Setujui hasil → Done" : `${COLUMNS[idx + 1]!.label} →`}
              </button>
            )}
          </>
        )}
        {task.resultDocumentId && (
          <button className="btn" onClick={() => openDoc(task.resultDocumentId)}>
            Buka di Canvas
          </button>
        )}
      </div>
    </article>
  );
}

function TaskDetail({ task }: { task: Task }) {
  const agents = useOffice((s) => s.agents);
  const [events, setEvents] = useState<TaskEvent[] | null>(null);
  const criteria = Array.isArray(task.metadata?.acceptance_criteria) ? task.metadata.acceptance_criteria : [];

  const update = (body: Record<string, unknown>) => act(async () => useOffice.getState().upsertTask(await patch<Task>(`/tasks/${task.id}`, body)));

  return (
    <div className="mt-2 flex flex-col gap-2 border-t border-line pt-2 text-[13px]">
      {task.description && <p className="whitespace-pre-wrap">{task.description}</p>}
      {criteria.length > 0 && (
        <div>
          <b className="text-xs text-mut">Kriteria selesai</b>
          <ul className="list-disc ps-4">
            {criteria.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <label className="flex items-center gap-1">
          Agen
          <select className="input h-8 py-0 text-[13px]" value={task.assigneeAgentId ?? ""} onChange={(e) => void update({ assignee_agent_id: e.target.value || null })}>
            <option value="">—</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.role})
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1">
          Prioritas
          <select className="input h-8 py-0 text-[13px]" value={task.priority} onChange={(e) => void update({ priority: e.target.value })}>
            {(Object.keys(PRIORITY) as TaskPriority[]).map((p) => (
              <option key={p} value={p}>
                {PRIORITY[p].label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {task.status === "in_progress" && task.assigneeAgentId && (
          <button className="btn" onClick={() => act(() => post(`/tasks/${task.id}/run`))}>
            Jalankan ulang agen
          </button>
        )}
        <button className="btn" onClick={() => act(async () => setEvents(await get<TaskEvent[]>(`/tasks/${task.id}/events`)))}>
          Riwayat
        </button>
        <button
          className="btn text-red-700"
          onClick={() => {
            if (!window.confirm(`Hapus kartu "${task.title}"?`)) return;
            void act(async () => {
              await del(`/tasks/${task.id}`);
              useOffice.getState().removeTask(task.id);
            });
          }}
        >
          Hapus
        </button>
      </div>
      {events && (
        <ol className="flex flex-col gap-0.5 text-xs text-mut">
          {events.map((ev) => {
            const who = ev.actorType === "agent" ? (agents.find((a) => a.id === ev.actorAgentId)?.name ?? "Agen") : ev.actorType === "user" ? "Anggota tim" : "Sistem";
            return (
              <li key={ev.id}>
                {new Date(ev.createdAt).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" })} · {who} · {EVENT_LABEL[ev.eventType] ?? ev.eventType}
                {ev.toValue ? ` → ${ev.toValue}` : ""}
                {ev.note ? ` (${ev.note})` : ""}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function NewTaskForm() {
  const agents = useOffice((s) => s.agents);
  const workspace = useOffice((s) => s.workspace);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assignee, setAssignee] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("medium");

  if (!open) {
    return (
      <button className="btn h-10 self-start" onClick={() => setOpen(true)}>
        + Tugas baru
      </button>
    );
  }
  return (
    <form
      className="flex flex-col gap-2 rounded-xl border border-line p-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!workspace || !title.trim()) return;
        void act(async () => {
          const t = await post<Task>(`/workspaces/${workspace.id}/tasks`, {
            title: title.trim(),
            description: description.trim() || undefined,
            priority,
            assignee_agent_id: assignee || null,
          });
          useOffice.getState().upsertTask(t);
          setTitle("");
          setDescription("");
          setOpen(false);
        });
      }}
    >
      <input className="input" placeholder="Judul tugas" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} autoFocus />
      <textarea className="input" rows={2} placeholder="Deskripsi (opsional)" value={description} onChange={(e) => setDescription(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        <select className="input h-9 flex-1 py-0 text-sm" value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label="Agen penanggung jawab">
          <option value="">Pilih agen (opsional)</option>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({a.role})
            </option>
          ))}
        </select>
        <select className="input h-9 py-0 text-sm" value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)} aria-label="Prioritas">
          {(Object.keys(PRIORITY) as TaskPriority[]).map((p) => (
            <option key={p} value={p}>
              {PRIORITY[p].label}
            </option>
          ))}
        </select>
      </div>
      <p className="text-xs text-mut">Pindahkan ke In Progress supaya agen mulai mengerjakan.</p>
      <div className="flex gap-1.5">
        <button className="btn btn-primary">Tambah</button>
        <button type="button" className="btn" onClick={() => setOpen(false)}>
          Batal
        </button>
      </div>
    </form>
  );
}
