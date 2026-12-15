"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError } from "@/lib/api";
import { currentUserId, isLoggedIn } from "@/lib/auth";
import { connectOffice } from "@/lib/socket";
import { useOffice, type Tab } from "@/lib/store";
import { Avatar } from "./ui/Avatar";
import { Logo } from "./ui/Logo";
import { Toasts } from "./ui/Toasts";
import { CanvasPanel } from "./panels/CanvasPanel";
import { ChatPanel } from "./panels/ChatPanel";
import { KanbanPanel } from "./panels/KanbanPanel";
import { MeetingPanel } from "./panels/MeetingPanel";

// Three.js hanya jalan di browser.
const OfficeScene = dynamic(() => import("./office/OfficeScene"), {
  ssr: false,
  loading: () => <div className="grid h-full min-h-[420px] place-items-center bg-scene font-display text-lg">Menyiapkan kantor…</div>,
});

export function OfficeApp({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const workspace = useOffice((s) => s.workspace);

  useEffect(() => {
    let disconnect: (() => void) | null = null;
    let cancelled = false;
    (async () => {
      if (!(await isLoggedIn())) return router.replace("/");
      try {
        await useOffice.getState().load(workspaceId, await currentUserId());
        if (cancelled) return;
        disconnect = await connectOffice(workspaceId);
        if (cancelled) disconnect();
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return router.replace("/");
        setError((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
      disconnect?.();
    };
  }, [workspaceId, router]);

  if (error) {
    return (
      <main className="mx-auto flex max-w-md flex-col gap-3 p-8">
        <h1 className="text-2xl">Kantor tidak bisa dibuka</h1>
        <p className="text-accent-ink">{error}</p>
        <Link href="/" className="underline">
          Kembali ke daftar kantor
        </Link>
      </main>
    );
  }
  if (!workspace) return <main className="grid h-full place-items-center bg-scene font-display text-lg">Menyiapkan kantor…</main>;

  return (
    <div className="flex h-full flex-col">
      <Header />
      <main className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="h-[55vh] flex-none lg:h-auto lg:flex-1">
          <OfficeScene />
        </div>
        <Sidebar />
      </main>
      <Toasts />
    </div>
  );
}

function Header() {
  const workspace = useOffice((s) => s.workspace);
  const members = useOffice((s) => s.members);
  const online = useOffice((s) => s.online);
  const userId = useOffice((s) => s.userId);
  const connected = useOffice((s) => s.connected);
  const onlineMembers = members.filter((m) => online.includes(m.user_id));
  const others = onlineMembers.filter((m) => m.user_id !== userId).length;
  return (
    <header className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line px-4 py-2.5">
      <Link href="/" className="flex items-center gap-2.5" aria-label="Kembali ke daftar kantor">
        <Logo />
        <div>
          <h1 className="text-xl">AI Virtual Office</h1>
          <div className="text-sm text-mut">{workspace?.name}</div>
        </div>
      </Link>
      <span className={`rounded-full px-2.5 py-1 text-[13px] ${connected ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}>
        {connected ? "● Realtime tersambung" : "○ Menyambung ulang…"}
      </span>
      <div className="ms-auto flex items-center gap-1.5" aria-label="Anggota tim yang online">
        {onlineMembers.slice(0, 5).map((m) => (
          <Avatar key={m.user_id} name={m.display_name ?? "?"} color={m.user_id === userId ? "#15171c" : "#0e7490"} size={32} title={m.display_name ?? undefined} />
        ))}
        <small className="ms-1 text-[13px] text-mut">{others > 0 ? `Kamu + ${others} rekan online` : "Kamu online"}</small>
      </div>
    </header>
  );
}

function Sidebar() {
  const tab = useOffice((s) => s.tab);
  const setTab = useOffice((s) => s.setTab);
  const pending = useOffice((s) => s.tasks.filter((t) => t.approvalStatus === "pending").length);
  const meetingLive = useOffice((s) => s.rooms.some((r) => r.type === "meeting" && r.status === "active"));
  const tabs: { id: Tab; label: string; badge?: number | string }[] = [
    { id: "chat", label: "Chat" },
    { id: "meeting", label: "Rapat", badge: meetingLive ? "●" : undefined },
    { id: "kanban", label: "Kanban", badge: pending || undefined },
    { id: "canvas", label: "Canvas" },
  ];
  return (
    <aside className="flex min-h-[520px] flex-1 flex-col border-line lg:w-[440px] lg:flex-none lg:border-s max-lg:border-t">
      <div className="flex border-b border-line" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`h-12 flex-1 border-b-3 text-[15px] font-semibold ${tab === t.id ? "border-accent text-ink" : "border-transparent text-mut"}`}
          >
            {t.label}
            {t.badge !== undefined && <span className="ms-1.5 inline-block min-w-5 rounded-full bg-accent px-1.5 text-xs leading-5 text-white">{t.badge}</span>}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
        {tab === "chat" && <ChatPanel />}
        {tab === "meeting" && <MeetingPanel />}
        {tab === "kanban" && <KanbanPanel />}
        {tab === "canvas" && <CanvasPanel />}
      </div>
    </aside>
  );
}
