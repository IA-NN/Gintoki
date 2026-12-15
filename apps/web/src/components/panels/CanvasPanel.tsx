"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, get, post, put } from "@/lib/api";
import { agentColor } from "@/lib/agents";
import { useOffice } from "@/lib/store";
import type { Document, DocumentVersion, DocType } from "@/lib/types";
import { Avatar } from "@/components/ui/Avatar";
import { Markdown } from "@/components/ui/Markdown";

const DOC_TYPE_LABEL: Record<DocType, string> = { markdown: "Dokumen", code: "Kode", report: "Laporan", canvas: "Canvas" };

/** Shared Canvas: dokumen bersama yang bisa ditulis manusia dan agen, dengan riwayat versi. */
export function CanvasPanel() {
  const docId = useOffice((s) => s.activeDocId);
  return docId ? <DocEditor docId={docId} /> : <DocList />;
}

function DocList() {
  const documents = useOffice((s) => s.documents);
  const workspace = useOffice((s) => s.workspace);
  const agents = useOffice((s) => s.agents);
  const openDoc = useOffice((s) => s.openDoc);
  const [title, setTitle] = useState("");
  const [docType, setDocType] = useState<DocType>("markdown");

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5">
      <form
        className="flex flex-wrap gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!workspace || !title.trim()) return;
          try {
            const d = await post<Document>(`/workspaces/${workspace.id}/documents`, { title: title.trim(), doc_type: docType, content: "" });
            setTitle("");
            await useOffice.getState().refreshDocuments();
            openDoc(d.id);
          } catch (err) {
            useOffice.getState().toast((err as Error).message, "error");
          }
        }}
      >
        <input className="input min-w-40 flex-1" placeholder="Judul dokumen baru" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
        <select className="input" value={docType} onChange={(e) => setDocType(e.target.value as DocType)} aria-label="Jenis dokumen">
          {(Object.keys(DOC_TYPE_LABEL) as DocType[]).map((t) => (
            <option key={t} value={t}>
              {DOC_TYPE_LABEL[t]}
            </option>
          ))}
        </select>
        <button className="h-11 rounded-[10px] bg-ink px-4 font-semibold text-white">Buat</button>
      </form>
      {documents.length === 0 && <p className="text-sm text-mut">Belum ada dokumen. Hasil tugas agen otomatis muncul di sini.</p>}
      <ul className="flex flex-col gap-2">
        {[...documents]
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .map((d) => {
            const locker = agents.find((a) => a.id === d.lockedByAgentId);
            return (
              <li key={d.id}>
                <button onClick={() => openDoc(d.id)} className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-left hover:border-ink">
                  <b className="block truncate text-sm">{d.title}</b>
                  <span className="text-xs text-mut">
                    {DOC_TYPE_LABEL[d.docType]} · v{d.currentVersion} · {new Date(d.updatedAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}
                    {locker && ` · ${locker.name} sedang menulis…`}
                  </span>
                </button>
              </li>
            );
          })}
      </ul>
    </div>
  );
}

function DocEditor({ docId }: { docId: string }) {
  const agents = useOffice((s) => s.agents);
  const openDoc = useOffice((s) => s.openDoc);
  const liveVersion = useOffice((s) => s.docVersions[docId]);
  const [doc, setDoc] = useState<Document | null>(null);
  const [draft, setDraft] = useState("");
  const [mode, setMode] = useState<"view" | "edit">("view");
  const [saving, setSaving] = useState(false);
  const [writer, setWriter] = useState<string | null>(null);
  const [panel, setPanel] = useState<"none" | "ask" | "history">("none");
  const dirty = doc !== null && draft !== doc.content;

  const load = useCallback(async () => {
    try {
      const d = await get<Document>(`/documents/${docId}`);
      setDoc(d);
      setDraft(d.content);
      setWriter(d.lockedByAgentId);
    } catch (e) {
      useOffice.getState().toast((e as Error).message, "error");
      openDoc(null);
    }
  }, [docId, openDoc]);

  useEffect(() => {
    setDoc(null);
    setMode("view");
    setPanel("none");
    void load();
  }, [load]);

  // Versi baru dari server (agen atau rekan tim).
  const outdated = doc !== null && liveVersion !== undefined && liveVersion > doc.currentVersion;
  useEffect(() => {
    if (outdated && !dirty) void load();
    if (outdated) setWriter(null);
  }, [outdated, dirty, load]);

  // Agen yang diminta menulis gagal: lepas status "sedang menulis".
  useEffect(
    () =>
      useOffice.subscribe((s, prev) => {
        if (s.toasts.length > prev.toasts.length && s.toasts.at(-1)?.tone === "error") setWriter(null);
      }),
    [],
  );

  if (!doc) return <p className="p-4 text-sm text-mut">Memuat dokumen…</p>;
  const writerAgent = agents.find((a) => a.id === writer);
  const isCode = doc.docType === "code";

  const save = async () => {
    setSaving(true);
    try {
      const d = await put<Document>(`/documents/${doc.id}`, { content: draft, base_version: doc.currentVersion });
      setDoc(d);
      setDraft(d.content);
      useOffice.getState().toast(`Tersimpan sebagai versi ${d.currentVersion}.`, "success");
      void useOffice.getState().refreshDocuments();
    } catch (e) {
      const msg = e instanceof ApiError && e.status === 409 ? "Dokumen sudah diubah orang/agen lain. Salin perubahanmu, lalu muat ulang." : (e as Error).message;
      useOffice.getState().toast(msg, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-line px-3.5 py-2.5">
        <button className="mb-1 text-xs text-mut underline" onClick={() => openDoc(null)}>
          ← Semua dokumen
        </button>
        <h2 className="text-lg">{doc.title}</h2>
        <p className="text-[13px] text-mut">
          {DOC_TYPE_LABEL[doc.docType]} · versi {doc.currentVersion}
          {dirty && " · belum disimpan"}
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button className="btn" aria-pressed={mode === "view"} onClick={() => setMode(mode === "view" ? "edit" : "view")} disabled={Boolean(writer)}>
            {mode === "view" ? "Edit" : "Pratinjau"}
          </button>
          {dirty && (
            <>
              <button className="btn btn-primary" disabled={saving || Boolean(writer)} onClick={() => void save()}>
                {saving ? "Menyimpan…" : "Simpan"}
              </button>
              <button className="btn" onClick={() => setDraft(doc.content)}>
                Batalkan
              </button>
            </>
          )}
          <button className="btn" aria-pressed={panel === "ask"} onClick={() => setPanel(panel === "ask" ? "none" : "ask")}>
            Minta agen menulis
          </button>
          <button className="btn" aria-pressed={panel === "history"} onClick={() => setPanel(panel === "history" ? "none" : "history")}>
            Riwayat versi
          </button>
        </div>
      </div>

      {writerAgent && (
        <p className="flex items-center gap-1.5 border-b border-line bg-blue-50 px-3.5 py-2 text-[13px] text-blue-900">
          <Avatar name={writerAgent.name} color={agentColor(writerAgent)} size={20} />
          {writerAgent.name} sedang menulis di dokumen ini…
        </p>
      )}
      {outdated && dirty && (
        <p className="flex flex-wrap items-center gap-2 border-b border-line bg-amber-50 px-3.5 py-2 text-[13px] text-amber-900">
          Ada versi {liveVersion} yang lebih baru.
          <button className="underline" onClick={() => void load()}>
            Muat ulang (perubahanmu dibuang)
          </button>
        </p>
      )}

      {panel === "ask" && (
        <AskAgent
          docId={doc.id}
          onSent={(agentId) => {
            setWriter(agentId);
            setPanel("none");
            setMode("view");
          }}
        />
      )}
      {panel === "history" && (
        <History
          docId={doc.id}
          current={doc.currentVersion}
          onRestored={(d) => {
            setDoc(d);
            setDraft(d.content);
            setPanel("none");
          }}
        />
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {mode === "edit" ? (
          <textarea
            className={`block h-full min-h-[300px] w-full resize-none p-4 text-sm outline-none ${isCode ? "bg-[#15171c] font-mono text-[#e6e9ef]" : "font-mono"}`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-label="Isi dokumen"
            spellCheck={!isCode}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "s") {
                e.preventDefault();
                if (dirty) void save();
              }
            }}
          />
        ) : (
          <div className="p-4">
            {draft.trim() ? (
              isCode && !draft.trimStart().startsWith("```") ? (
                <pre className="overflow-x-auto rounded-lg bg-[#15171c] p-3 font-mono text-[12.5px] text-[#e6e9ef]">{draft}</pre>
              ) : (
                <Markdown>{draft}</Markdown>
              )
            ) : (
              <p className="text-sm text-mut">Dokumen masih kosong. Klik Edit, atau minta agen menulis.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function AskAgent({ docId, onSent }: { docId: string; onSent: (agentId: string) => void }) {
  const agents = useOffice((s) => s.agents);
  const [agentId, setAgentId] = useState(agents[0]?.id ?? "");
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex flex-col gap-2 border-b border-line bg-soft p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!agentId || !instruction.trim()) return;
        setBusy(true);
        try {
          await post(`/documents/${docId}/ask-agent`, { agent_id: agentId, instruction: instruction.trim() });
          onSent(agentId);
        } catch (err) {
          useOffice.getState().toast((err as Error).message, "error");
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Pilih agen">
        {agents.map((a) => (
          <button
            type="button"
            role="radio"
            aria-checked={a.id === agentId}
            key={a.id}
            onClick={() => setAgentId(a.id)}
            className={`flex h-9 items-center gap-1.5 rounded-lg border pe-2.5 ps-1 text-sm ${a.id === agentId ? "border-ink bg-white" : "border-line bg-white/60 text-mut"}`}
          >
            <Avatar name={a.name} color={agentColor(a)} size={26} />
            {a.name}
          </button>
        ))}
      </div>
      <textarea
        className="input"
        rows={3}
        placeholder="mis. Tambahkan bagian FAQ di akhir, atau rapikan kodenya dan beri komentar"
        value={instruction}
        onChange={(e) => setInstruction(e.target.value)}
        required
        maxLength={4000}
      />
      <button disabled={busy} className="btn btn-primary self-start">
        {busy ? "Mengirim…" : "Kirim ke agen"}
      </button>
    </form>
  );
}

function History({ docId, current, onRestored }: { docId: string; current: number; onRestored: (d: Document) => void }) {
  const agents = useOffice((s) => s.agents);
  const [versions, setVersions] = useState<DocumentVersion[] | null>(null);
  const [preview, setPreview] = useState<DocumentVersion | null>(null);

  useEffect(() => {
    void get<DocumentVersion[]>(`/documents/${docId}/versions`)
      .then(setVersions)
      .catch((e: Error) => useOffice.getState().toast(e.message, "error"));
  }, [docId, current]);

  if (!versions) return <p className="border-b border-line p-3 text-sm text-mut">Memuat riwayat…</p>;
  return (
    <div className="max-h-[45%] overflow-y-auto border-b border-line bg-soft p-3">
      <ol className="flex flex-col gap-1.5">
        {versions.map((v) => {
          const who = v.authorType === "agent" ? (agents.find((a) => a.id === v.authorAgentId)?.name ?? "Agen") : v.authorType === "user" ? "Anggota tim" : "Sistem";
          return (
            <li key={v.id} className="rounded-lg bg-white px-2.5 py-2 text-[13px]">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span>
                  <b>v{v.version}</b> · {who} · {new Date(v.createdAt).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" })}
                </span>
                <span className="flex gap-1">
                  <button className="btn h-7 px-2 text-xs" onClick={() => setPreview(preview?.id === v.id ? null : v)}>
                    {preview?.id === v.id ? "Tutup" : "Lihat"}
                  </button>
                  {v.version !== current && (
                    <button
                      className="btn h-7 px-2 text-xs"
                      onClick={async () => {
                        try {
                          onRestored(await post<Document>(`/documents/${docId}/versions/${v.version}/restore`));
                          useOffice.getState().toast(`Versi ${v.version} dikembalikan.`, "success");
                        } catch (e) {
                          useOffice.getState().toast((e as Error).message, "error");
                        }
                      }}
                    >
                      Pulihkan
                    </button>
                  )}
                </span>
              </div>
              {v.changeSummary && <p className="text-mut">{v.changeSummary}</p>}
              {preview?.id === v.id && (
                <div className="mt-1.5 max-h-60 overflow-y-auto rounded border border-line p-2">
                  <Markdown>{v.content}</Markdown>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
