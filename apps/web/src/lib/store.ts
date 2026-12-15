"use client";

import { create } from "zustand";
import type { EventEnvelope, EventPayloadMap } from "@avo/contracts";
import { get } from "./api";
import type { Agent, DocumentSummary, Member, Message, Room, Task, Workspace, WorkspaceDetail, WorkspaceRole } from "./types";

export type Tab = "chat" | "meeting" | "kanban" | "canvas";
export type CameraView = "all" | "work" | "meet" | "board";
export type Toast = { id: number; text: string; tone: "info" | "error" | "success" };

type State = {
  userId: string | null;
  workspace: Workspace | null;
  myRole: WorkspaceRole | null;
  members: Member[];
  agents: Agent[];
  tasks: Task[];
  rooms: Room[];
  documents: DocumentSummary[];
  messages: Record<string, Message[]>;
  online: string[];
  /** Agen yang sedang bicara di rapat (disorot di kantor 3D). */
  speaking: { roomId: string; agentId: string | null; reason: string } | null;
  /** Naik setiap ada canvas.updated, supaya editor tahu harus memuat ulang. */
  docVersions: Record<string, number>;
  connected: boolean;
  toasts: Toast[];

  tab: Tab;
  directAgentId: string | null;
  meetingRoomId: string | null;
  activeDocId: string | null;
  camera: { view: CameraView; n: number };

  load: (workspaceId: string, userId: string | null) => Promise<void>;
  resync: () => Promise<void>;
  refreshTasks: () => Promise<void>;
  refreshRooms: () => Promise<void>;
  refreshDocuments: () => Promise<void>;
  loadMessages: (roomId: string) => Promise<void>;
  addMessage: (m: Message) => void;
  upsertTask: (t: Task) => void;
  removeTask: (id: string) => void;
  upsertRoom: (r: Room) => void;
  setAgent: (a: Agent) => void;
  handleEvent: (e: EventEnvelope) => void;
  setConnected: (v: boolean) => void;
  toast: (text: string, tone?: Toast["tone"]) => void;
  dismissToast: (id: number) => void;
  openDirect: (agentId: string) => void;
  openMeeting: (roomId: string | null) => void;
  openDoc: (docId: string | null) => void;
  setTab: (t: Tab) => void;
  moveCamera: (v: CameraView) => void;
};

let toastSeq = 1;
let taskRefetch: ReturnType<typeof setTimeout> | null = null;

function fromMessagePayload(p: EventPayloadMap["message.created"], roomId: string, runId: string | undefined, streaming: boolean): Message {
  return {
    id: p.message_id,
    roomId,
    senderType: p.sender_type,
    senderUserId: p.sender_user_id,
    senderAgentId: p.sender_agent_id,
    content: p.content,
    contentType: p.content_type,
    metadata: p.metadata ?? {},
    isStreaming: streaming,
    createdAt: p.created_at,
    runId: runId ?? null,
  };
}

export const useOffice = create<State>((set, getState) => ({
  userId: null,
  workspace: null,
  myRole: null,
  members: [],
  agents: [],
  tasks: [],
  rooms: [],
  documents: [],
  messages: {},
  online: [],
  speaking: null,
  docVersions: {},
  connected: false,
  toasts: [],
  tab: "chat",
  directAgentId: null,
  meetingRoomId: null,
  activeDocId: null,
  camera: { view: "all", n: 0 },

  async load(workspaceId, userId) {
    const [detail, tasks, rooms, documents] = await Promise.all([
      get<WorkspaceDetail>(`/workspaces/${workspaceId}`),
      get<Task[]>(`/workspaces/${workspaceId}/tasks`),
      get<Room[]>(`/workspaces/${workspaceId}/rooms`),
      get<DocumentSummary[]>(`/workspaces/${workspaceId}/documents`),
    ]);
    const agents = sortAgents(detail.agents);
    set({
      userId,
      workspace: detail.workspace,
      myRole: detail.my_role,
      members: detail.members,
      agents,
      tasks,
      rooms,
      documents,
      messages: {},
      directAgentId: getState().directAgentId ?? agents[0]?.id ?? null,
    });
  },

  async resync() {
    const ws = getState().workspace;
    if (!ws) return;
    const detail = await get<WorkspaceDetail>(`/workspaces/${ws.id}`);
    set({ agents: sortAgents(detail.agents), members: detail.members, myRole: detail.my_role });
    await Promise.all([getState().refreshTasks(), getState().refreshRooms(), getState().refreshDocuments()]);
    // Pesan room yang sedang terbuka mungkin terlewat saat koneksi putus.
    await Promise.all(Object.keys(getState().messages).map((id) => getState().loadMessages(id)));
  },

  async refreshTasks() {
    const ws = getState().workspace;
    if (ws) set({ tasks: await get<Task[]>(`/workspaces/${ws.id}/tasks`) });
  },
  async refreshRooms() {
    const ws = getState().workspace;
    if (ws) set({ rooms: await get<Room[]>(`/workspaces/${ws.id}/rooms`) });
  },
  async refreshDocuments() {
    const ws = getState().workspace;
    if (ws) set({ documents: await get<DocumentSummary[]>(`/workspaces/${ws.id}/documents`) });
  },
  async loadMessages(roomId) {
    const list = await get<Message[]>(`/rooms/${roomId}/messages?limit=100`);
    set((s) => ({ messages: { ...s.messages, [roomId]: list } }));
  },

  addMessage(m) {
    set((s) => {
      const list = s.messages[m.roomId];
      if (!list) return { messages: { ...s.messages, [m.roomId]: [m] } };
      const i = list.findIndex((x) => x.id === m.id);
      const next = i >= 0 ? list.map((x, j) => (j === i ? { ...x, ...m } : x)) : [...list, m];
      return { messages: { ...s.messages, [m.roomId]: next } };
    });
  },
  upsertTask(t) {
    set((s) => {
      const i = s.tasks.findIndex((x) => x.id === t.id);
      return { tasks: i >= 0 ? s.tasks.map((x) => (x.id === t.id ? { ...x, ...t } : x)) : [...s.tasks, t] };
    });
  },
  removeTask(id) {
    set((s) => ({ tasks: s.tasks.filter((t) => t.id !== id) }));
  },
  upsertRoom(r) {
    set((s) => {
      const i = s.rooms.findIndex((x) => x.id === r.id);
      return { rooms: i >= 0 ? s.rooms.map((x) => (x.id === r.id ? { ...x, ...r } : x)) : [r, ...s.rooms] };
    });
  },
  setAgent(a) {
    set((s) => ({ agents: s.agents.map((x) => (x.id === a.id ? { ...x, ...a } : x)) }));
  },

  handleEvent(e) {
    const s = getState();
    if (!s.workspace || e.workspace_id !== s.workspace.id) return;
    switch (e.type) {
      case "agent.status": {
        const p = e.payload as EventPayloadMap["agent.status"];
        if (e.agent_id) set((st) => ({ agents: st.agents.map((a) => (a.id === e.agent_id ? { ...a, status: p.status, currentActivity: p.activity } : a)) }));
        break;
      }
      case "message.created":
      case "message.completed": {
        if (!e.room_id) break;
        const p = e.payload as EventPayloadMap["message.created"];
        const streaming = e.type === "message.created" && p.sender_type === "agent" && p.content === "";
        if (s.messages[e.room_id]) s.addMessage(fromMessagePayload(p, e.room_id, e.run_id, streaming));
        if (!s.rooms.some((r) => r.id === e.room_id)) void s.refreshRooms();
        break;
      }
      case "message.delta": {
        if (!e.room_id) break;
        const p = e.payload as EventPayloadMap["message.delta"];
        set((st) => {
          const list = st.messages[e.room_id!];
          if (!list) return {};
          return { messages: { ...st.messages, [e.room_id!]: list.map((m) => (m.id === p.message_id ? { ...m, content: m.content + p.delta } : m)) } };
        });
        break;
      }
      case "meeting.turn": {
        const p = e.payload as EventPayloadMap["meeting.turn"];
        set({ speaking: { roomId: e.room_id ?? "", agentId: p.speaker_agent_id, reason: p.reason } });
        if (e.room_id && !s.rooms.some((r) => r.id === e.room_id)) void s.refreshRooms();
        break;
      }
      case "meeting.concluded": {
        const p = e.payload as EventPayloadMap["meeting.concluded"];
        set({ speaking: null });
        // Event bisa datang sebelum respons POST /meetings (worker cepat), jadi ambil ulang daftar room juga.
        void s.refreshRooms();
        if (e.room_id) {
          const room = s.rooms.find((r) => r.id === e.room_id);
          if (room) s.upsertRoom({ ...room, status: "concluded", summary: p.summary });
        }
        void s.refreshTasks();
        s.toast(
          p.proposed_task_ids.length ? `Rapat selesai. ${p.proposed_task_ids.length} usulan tugas menunggu persetujuan di Kanban.` : "Rapat selesai. Ringkasan ada di Meeting Room.",
          "success",
        );
        break;
      }
      case "task.updated":
      case "task.approval_requested": {
        const p = e.payload as EventPayloadMap["task.updated"];
        const existing = s.tasks.find((t) => t.id === p.id);
        if (existing) {
          s.upsertTask({
            ...existing,
            title: p.title,
            status: p.status,
            priority: p.priority,
            approvalStatus: p.approval_status,
            assigneeAgentId: p.assignee_agent_id,
            result: p.result,
            resultDocumentId: p.result_document_id,
            blockedReason: p.blocked_reason,
            position: p.position,
            updatedAt: p.updated_at,
          });
        }
        // Kartu baru atau field lain berubah: ambil ulang daftar lengkap (digabung jika beruntun).
        if (!existing || e.type === "task.approval_requested") {
          if (taskRefetch) clearTimeout(taskRefetch);
          taskRefetch = setTimeout(() => void getState().refreshTasks(), 250);
        }
        if (e.type === "task.approval_requested") s.toast(`Usulan tugas baru: "${p.title}". Menunggu persetujuan.`);
        break;
      }
      case "canvas.updated": {
        const p = e.payload as EventPayloadMap["canvas.updated"];
        set((st) => ({ docVersions: { ...st.docVersions, [p.document_id]: p.version } }));
        void s.refreshDocuments();
        if (p.author_type === "agent") {
          const who = s.agents.find((a) => a.id === e.agent_id)?.name ?? "Agen";
          s.toast(`${who} memperbarui dokumen "${p.title}" (v${p.version}).`);
        }
        break;
      }
      case "run.error": {
        const p = e.payload as EventPayloadMap["run.error"];
        s.toast(p.message, "error");
        if (e.room_id && s.speaking?.roomId === e.room_id) set({ speaking: null });
        break;
      }
      case "presence.updated": {
        const p = e.payload as EventPayloadMap["presence.updated"];
        set({ online: p.online_user_ids });
        break;
      }
    }
  },

  setConnected(v) {
    set({ connected: v });
  },
  toast(text, tone = "info") {
    const id = toastSeq++;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, tone }] }));
    setTimeout(() => getState().dismissToast(id), tone === "error" ? 8000 : 4500);
  },
  dismissToast(id) {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
  openDirect(agentId) {
    set({ directAgentId: agentId, tab: "chat" });
  },
  openMeeting(roomId) {
    set({ meetingRoomId: roomId, tab: "meeting" });
  },
  openDoc(docId) {
    set({ activeDocId: docId, tab: "canvas" });
  },
  setTab(t) {
    set({ tab: t });
  },
  moveCamera(view) {
    set((s) => ({ camera: { view, n: s.camera.n + 1 } }));
  },
}));

const ROLE_ORDER = ["pm", "developer", "content", "designer", "analyst"];
function sortAgents(list: Agent[]): Agent[] {
  return [...list].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}
function rank(a: Agent) {
  const i = ROLE_ORDER.indexOf(a.roleKey ?? "");
  return i < 0 ? 99 : i;
}

/** Hak menyetujui usulan PM dan mengatur agen (asumsi: owner + admin). */
export const canApprove = (role: WorkspaceRole | null) => role === "owner" || role === "admin";
