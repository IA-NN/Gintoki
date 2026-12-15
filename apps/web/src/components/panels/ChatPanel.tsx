"use client";

import { useEffect, useState } from "react";
import { post } from "@/lib/api";
import { agentColor, statusText, STATUS_CLASS } from "@/lib/agents";
import { useOffice } from "@/lib/store";
import type { Message, Room } from "@/lib/types";
import { Avatar } from "@/components/ui/Avatar";
import { Composer, MessageList } from "./MessageList";

/** Direct Chat 1-on-1 dengan agen di mejanya. Room dibuat/diambil lewat POST /agents/:id/direct. */
export function ChatPanel() {
  const agents = useOffice((s) => s.agents);
  const workspace = useOffice((s) => s.workspace);
  const agentId = useOffice((s) => s.directAgentId);
  const openDirect = useOffice((s) => s.openDirect);
  const [roomIds, setRoomIds] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const roomId = agentId ? roomIds[agentId] : undefined;
  const messages = useOffice((s) => (roomId ? s.messages[roomId] : undefined));
  const agent = agents.find((a) => a.id === agentId);

  useEffect(() => {
    if (!workspace || !agentId || roomIds[agentId]) return;
    let stop = false;
    setError(null);
    (async () => {
      try {
        const room = await post<Room>(`/workspaces/${workspace.id}/agents/${agentId}/direct`);
        if (stop) return;
        setRoomIds((m) => ({ ...m, [agentId]: room.id }));
        await useOffice.getState().loadMessages(room.id);
      } catch (e) {
        if (!stop) setError((e as Error).message);
      }
    })();
    return () => {
      stop = true;
    };
  }, [workspace, agentId, roomIds]);

  const busy = messages?.some((m) => m.isStreaming) ?? false;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex gap-1.5 overflow-x-auto border-b border-line px-3 py-2.5" role="group" aria-label="Pilih agen">
        {agents.map((a) => (
          <button
            key={a.id}
            aria-pressed={a.id === agentId}
            onClick={() => openDirect(a.id)}
            className={`flex h-10 flex-none items-center gap-1.5 rounded-[10px] border pe-2.5 ps-1 text-sm ${a.id === agentId ? "border-ink bg-soft" : "border-line bg-white"}`}
          >
            <Avatar name={a.name} color={agentColor(a)} size={30} />
            {a.name}
          </button>
        ))}
      </div>
      {agent && (
        <div className="border-b border-line px-3.5 py-2.5">
          <h2 className="text-lg">
            {agent.name} · {agent.role}
          </h2>
          <p className="mt-0.5 flex items-center gap-1.5 text-[13px] text-mut">
            <span className={`h-2 w-2 rounded-full ${STATUS_CLASS[agent.status]}`} />
            {statusText(agent)}
            {agent.skills.length > 0 && <span className="truncate">· {agent.skills.slice(0, 4).join(", ")}</span>}
          </p>
        </div>
      )}
      {error ? (
        <p className="p-4 text-sm text-accent-ink">{error}</p>
      ) : (
        <MessageList messages={messages} empty={agent ? `Mulai ngobrol dengan ${agent.name}. Chat ini hanya terlihat oleh kamu.` : "Pilih agen dulu."} />
      )}
      <Composer
        disabled={!roomId}
        placeholder={agent ? `Tulis pesan ke ${agent.name}…` : "Tulis pesan…"}
        onSend={async (content) => {
          if (!roomId) return;
          const res = await post<{ message: Message }>(`/rooms/${roomId}/messages`, { content });
          useOffice.getState().addMessage({ ...res.message, isStreaming: false });
        }}
      />
      {busy && <p className="sr-only">{agent?.name} sedang menjawab</p>}
    </div>
  );
}
