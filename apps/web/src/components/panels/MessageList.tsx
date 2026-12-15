"use client";

import { useEffect, useRef } from "react";
import { agentColor } from "@/lib/agents";
import { useOffice } from "@/lib/store";
import type { Message } from "@/lib/types";
import { Avatar } from "@/components/ui/Avatar";
import { Markdown } from "@/components/ui/Markdown";

const TURN_LABEL: Record<string, string> = {
  opinion: "Pendapat",
  question: "Pertanyaan",
  proposal: "Usulan",
  objection: "Keberatan",
  decision: "Keputusan",
};

export function MessageList({ messages, empty }: { messages: Message[] | undefined; empty: React.ReactNode }) {
  const agents = useOffice((s) => s.agents);
  const members = useOffice((s) => s.members);
  const userId = useOffice((s) => s.userId);
  const endRef = useRef<HTMLDivElement>(null);
  const last = messages?.at(-1);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages?.length, last?.content]);

  if (!messages) return <p className="p-4 text-sm text-mut">Memuat pesan…</p>;

  return (
    <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto p-3.5" aria-live="polite">
      {messages.length === 0 && <div className="m-auto max-w-[280px] text-center text-sm text-mut">{empty}</div>}
      {messages.map((m) => {
        if (m.senderType === "system") {
          return (
            <p key={m.id} className="self-center rounded-xl border border-dashed border-line px-3 py-1.5 text-center text-[13px] text-mut">
              {m.content}
            </p>
          );
        }
        if (m.senderType === "user") {
          const mine = m.senderUserId === userId;
          const who = members.find((x) => x.user_id === m.senderUserId)?.display_name ?? "Anggota tim";
          return (
            <div key={m.id} className={`flex max-w-[92%] items-start gap-2 ${mine ? "flex-row-reverse self-end" : ""}`}>
              <Avatar name={who} color={mine ? "#15171c" : "#0e7490"} size={28} />
              <div className={`rounded-xl px-3 py-2 text-sm whitespace-pre-wrap ${mine ? "bg-ink text-white" : "bg-soft"}`}>
                {!mine && <small className="mb-0.5 block text-xs font-semibold text-mut">{who}</small>}
                {m.content}
              </div>
            </div>
          );
        }
        const agent = agents.find((a) => a.id === m.senderAgentId);
        const turn = typeof m.metadata?.turn_type === "string" ? TURN_LABEL[m.metadata.turn_type] : undefined;
        return (
          <div key={m.id} className="flex max-w-[92%] items-start gap-2">
            <Avatar name={agent?.name ?? "A"} color={agentColor(agent)} size={28} />
            <div className="min-w-0 rounded-xl bg-soft px-3 py-2 text-sm">
              <small className="mb-0.5 flex items-center gap-1.5 text-xs font-semibold text-mut">
                {agent?.name ?? "Agen"}
                {turn && <span className="rounded-full bg-white px-1.5 font-medium">{turn}</span>}
              </small>
              {m.isStreaming && !m.content ? (
                <span className="typing" aria-label={`${agent?.name ?? "Agen"} sedang mengetik`}>
                  <span />
                  <span />
                  <span />
                </span>
              ) : (
                <>
                  <Markdown>{m.content}</Markdown>
                  {m.isStreaming && <span className="caret" />}
                </>
              )}
            </div>
          </div>
        );
      })}
      <div ref={endRef} />
    </div>
  );
}

export function Composer({ onSend, placeholder, disabled }: { onSend: (text: string) => Promise<void>; placeholder: string; disabled?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const submit = async () => {
    const el = ref.current;
    const text = el?.value.trim();
    if (!el || !text) return;
    el.value = "";
    try {
      await onSend(text);
    } catch (e) {
      el.value = text;
      useOffice.getState().toast((e as Error).message, "error");
    }
  };
  return (
    <form
      className="flex items-end gap-2 border-t border-line p-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <label className="sr-only" htmlFor="composer">
        Pesan
      </label>
      <textarea
        id="composer"
        ref={ref}
        rows={1}
        disabled={disabled}
        placeholder={placeholder}
        className="input max-h-32 min-h-11 flex-1 resize-none py-2.5"
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void submit();
          }
        }}
      />
      <button disabled={disabled} className="h-11 rounded-[10px] bg-ink px-4 font-semibold text-white">
        Kirim
      </button>
    </form>
  );
}
