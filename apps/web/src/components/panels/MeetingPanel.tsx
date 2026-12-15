"use client";

import { useEffect, useState } from "react";
import { post } from "@/lib/api";
import { agentColor } from "@/lib/agents";
import { useOffice } from "@/lib/store";
import type { Message, Room } from "@/lib/types";
import { Avatar } from "@/components/ui/Avatar";
import { Markdown } from "@/components/ui/Markdown";
import { Composer, MessageList } from "./MessageList";

const STATUS_LABEL: Record<Room["status"], string> = { active: "Berjalan", concluded: "Selesai", archived: "Dihentikan" };

/** Meeting Room: daftar rapat, form rapat baru, dan tampilan diskusi agen secara realtime. */
export function MeetingPanel() {
  const roomId = useOffice((s) => s.meetingRoomId);
  return roomId ? <MeetingView roomId={roomId} /> : <MeetingHome />;
}

function MeetingHome() {
  const rooms = useOffice((s) => s.rooms);
  const openMeeting = useOffice((s) => s.openMeeting);
  const meetings = rooms.filter((r) => r.type === "meeting").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3.5">
      <NewMeetingForm />
      <section>
        <h3 className="mb-2 text-base">Riwayat rapat</h3>
        {meetings.length === 0 && <p className="text-sm text-mut">Belum ada rapat.</p>}
        <ul className="flex flex-col gap-2">
          {meetings.map((r) => (
            <li key={r.id}>
              <button onClick={() => openMeeting(r.id)} className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-left hover:border-ink">
                <span className="flex items-center justify-between gap-2">
                  <b className="truncate text-sm">{r.title ?? "Rapat"}</b>
                  <span className={`flex-none rounded-full px-2 py-0.5 text-xs ${r.status === "active" ? "bg-orange-100 text-orange-800" : "bg-soft text-mut"}`}>
                    {STATUS_LABEL[r.status]}
                  </span>
                </span>
                {r.topic && <span className="mt-0.5 line-clamp-2 block text-xs text-mut">{r.topic}</span>}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function NewMeetingForm() {
  const agents = useOffice((s) => s.agents);
  const workspace = useOffice((s) => s.workspace);
  const pm = agents.find((a) => a.roleKey === "pm");
  const others = agents.filter((a) => a.id !== pm?.id && a.isActive);
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [rounds, setRounds] = useState(3);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (picked.length === 0 && others.length) setPicked(others.map((a) => a.id));
    // Default: semua agen diundang.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [others.length]);

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <form
      className="flex flex-col gap-2.5 rounded-xl border border-dashed border-accent bg-accent-soft p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!workspace || !topic.trim() || picked.length === 0) return;
        setBusy(true);
        try {
          const room = await post<Room>(`/workspaces/${workspace.id}/meetings`, {
            title: title.trim() || topic.trim().slice(0, 60),
            topic: topic.trim(),
            agent_ids: picked,
            max_rounds: rounds,
          });
          const st = useOffice.getState();
          if (!st.rooms.some((r) => r.id === room.id)) st.upsertRoom(room);
          st.openMeeting(room.id);
          st.moveCamera("meet");
        } catch (err) {
          useOffice.getState().toast((err as Error).message, "error");
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3 className="text-base">Mulai rapat baru</h3>
      <p className="-mt-1 text-xs text-mut">{pm ? `${pm.name} (PM) memimpin rapat dan merangkum hasilnya jadi usulan tugas.` : "Kantor ini belum punya agen PM."}</p>
      <input className="input" placeholder="Judul rapat (opsional)" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
      <textarea
        className="input"
        rows={3}
        required
        placeholder="Apa yang mau dibahas? mis. Rencana landing page untuk peluncuran fitur Meeting Room"
        value={topic}
        onChange={(e) => setTopic(e.target.value)}
        maxLength={4000}
      />
      <fieldset className="flex flex-wrap gap-1.5">
        <legend className="mb-1 text-xs font-semibold text-mut">Peserta</legend>
        {others.map((a) => (
          <label key={a.id} className={`flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border pe-2.5 ps-1 text-sm ${picked.includes(a.id) ? "border-ink bg-white" : "border-line bg-white/60 text-mut"}`}>
            <input type="checkbox" className="sr-only" checked={picked.includes(a.id)} onChange={() => toggle(a.id)} />
            <Avatar name={a.name} color={agentColor(a)} size={26} />
            {a.name}
          </label>
        ))}
      </fieldset>
      <label className="flex items-center gap-2 text-sm">
        Jumlah ronde
        <select className="input h-9 py-0" value={rounds} onChange={(e) => setRounds(Number(e.target.value))}>
          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <button disabled={busy || !pm || picked.length === 0} className="btn-chunky h-11 rounded-xl bg-accent font-display text-base font-semibold text-white">
        {busy ? "Memanggil agen…" : "Mulai rapat"}
      </button>
    </form>
  );
}

function MeetingView({ roomId }: { roomId: string }) {
  const room = useOffice((s) => s.rooms.find((r) => r.id === roomId));
  const messages = useOffice((s) => s.messages[roomId]);
  const speaking = useOffice((s) => (s.speaking?.roomId === roomId ? s.speaking : null));
  const agents = useOffice((s) => s.agents);
  const openMeeting = useOffice((s) => s.openMeeting);
  const setTab = useOffice((s) => s.setTab);
  const [stopping, setStopping] = useState(false);
  const speaker = agents.find((a) => a.id === speaking?.agentId);

  useEffect(() => {
    void useOffice.getState().loadMessages(roomId).catch((e: Error) => useOffice.getState().toast(e.message, "error"));
    if (!useOffice.getState().rooms.some((r) => r.id === roomId)) void useOffice.getState().refreshRooms();
  }, [roomId]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-line px-3.5 py-2.5">
        <button className="mb-1 text-xs text-mut underline" onClick={() => openMeeting(null)}>
          ← Semua rapat
        </button>
        <div className="flex items-start justify-between gap-2">
          <h2 className="text-lg">{room?.title ?? "Rapat"}</h2>
          {room?.status === "active" && (
            <button
              className="btn flex-none"
              disabled={stopping}
              onClick={async () => {
                setStopping(true);
                try {
                  const r = await post<Room>(`/rooms/${roomId}/stop`);
                  useOffice.getState().upsertRoom(r);
                  useOffice.getState().toast("Rapat akan berhenti setelah giliran ini.");
                } catch (e) {
                  useOffice.getState().toast((e as Error).message, "error");
                } finally {
                  setStopping(false);
                }
              }}
            >
              Akhiri rapat
            </button>
          )}
        </div>
        <p className="mt-0.5 text-[13px] text-mut">
          {room ? STATUS_LABEL[room.status] : ""}
          {room?.orchestration?.max_rounds ? ` · maks ${room.orchestration.max_rounds} ronde` : ""}
        </p>
        {speaker && room?.status === "active" && (
          <p className="mt-1.5 flex items-center gap-1.5 rounded-lg bg-orange-50 px-2 py-1 text-[13px] text-orange-900">
            <Avatar name={speaker.name} color={agentColor(speaker)} size={20} />
            <b>{speaker.name}</b> bicara{speaking?.reason ? `: ${speaking.reason}` : ""}
          </p>
        )}
      </div>
      <MessageList messages={messages} empty="Rapat sedang disiapkan. Agen berjalan ke Meeting Room…" />
      {room?.summary && room.status !== "active" && (
        <div className="max-h-[40%] overflow-y-auto border-t border-line bg-accent-soft p-3">
          <h3 className="mb-1 text-base">Ringkasan rapat</h3>
          <Markdown>{room.summary}</Markdown>
          <button className="btn btn-primary mt-2" onClick={() => setTab("kanban")}>
            Lihat usulan tugas di Kanban
          </button>
        </div>
      )}
      {room?.status === "active" && (
        <Composer
          placeholder="Sela rapat: kasih arahan ke agen…"
          onSend={async (content) => {
            const res = await post<{ message: Message }>(`/rooms/${roomId}/messages`, { content });
            useOffice.getState().addMessage({ ...res.message, isStreaming: false });
          }}
        />
      )}
    </div>
  );
}
