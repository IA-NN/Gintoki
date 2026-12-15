/**
 * Tipe data REST dari backend (apps/api). Respons REST memakai camelCase (baris drizzle),
 * sedangkan payload event Socket.IO memakai snake_case (lihat @avo/contracts/events).
 */
import type { AgentRoleKey, AgentStatus, DocType, RoomStatus, RoomType, SenderType, TaskApproval, TaskPriority, TaskStatus, WorkspaceRole } from "@avo/contracts";

export type { AgentRoleKey, AgentStatus, DocType, RoomStatus, RoomType, SenderType, TaskApproval, TaskPriority, TaskStatus, WorkspaceRole };

export type Profile = { id: string; displayName: string; avatarConfig: Record<string, unknown>; createdAt: string };
export type MeResponse = { profile: Profile; workspaces: { id: string; name: string; role: WorkspaceRole }[] };

export type Workspace = { id: string; ownerId: string; name: string; layout: Record<string, unknown>; projectContext: string | null; createdAt: string };
export type Member = { user_id: string; role: WorkspaceRole; display_name: string | null; avatar_config: Record<string, unknown> };

export type Agent = {
  id: string;
  workspaceId: string;
  name: string;
  role: string;
  roleKey: AgentRoleKey | null;
  systemPrompt: string;
  model: string;
  temperature: number;
  skills: string[];
  status: AgentStatus;
  currentActivity: string | null;
  deskPosition: { x: number; y: number; z: number; rotation: number };
  avatarConfig: { color?: string; accessory?: string } & Record<string, unknown>;
  isActive: boolean;
};

export type WorkspaceDetail = { workspace: Workspace; my_role: WorkspaceRole; members: Member[]; agents: Agent[] };

export type Room = {
  id: string;
  workspaceId: string;
  type: RoomType;
  title: string | null;
  topic: string | null;
  status: RoomStatus;
  orchestration: { max_rounds?: number; turn_order?: string } & Record<string, unknown>;
  summary: string | null;
  taskId: string | null;
  createdBy: string | null;
  createdAt: string;
};

export type Participant = { id: string; roomId: string; participantType: "user" | "agent"; userId: string | null; agentId: string | null; isModerator: boolean };

export type Message = {
  id: string;
  roomId: string;
  senderType: SenderType;
  senderUserId: string | null;
  senderAgentId: string | null;
  content: string;
  contentType: string;
  metadata: Record<string, unknown>;
  isStreaming: boolean;
  createdAt: string;
  runId?: string | null;
};

export type Task = {
  id: string;
  workspaceId: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  position: number;
  assigneeAgentId: string | null;
  result: string | null;
  resultDocumentId: string | null;
  sourceRoomId: string | null;
  createdBy: string | null;
  proposedByAgentId: string | null;
  approvalStatus: TaskApproval;
  rejectionNote: string | null;
  blockedReason: string | null;
  metadata: { acceptance_criteria?: string[]; estimate?: string; assignee_role?: string } & Record<string, unknown>;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
};

export type TaskEvent = {
  id: string;
  taskId: string;
  actorType: SenderType;
  actorUserId: string | null;
  actorAgentId: string | null;
  eventType: string;
  fromValue: string | null;
  toValue: string | null;
  note: string | null;
  createdAt: string;
};

export type DocumentSummary = { id: string; title: string; docType: DocType; currentVersion: number; taskId: string | null; lockedByAgentId: string | null; updatedAt: string };
export type Document = DocumentSummary & { workspaceId: string; language: string | null; content: string; createdByType: SenderType; createdByAgentId: string | null };
export type DocumentVersion = { id: string; documentId: string; version: number; content: string; changeSummary: string | null; authorType: SenderType; authorUserId: string | null; authorAgentId: string | null; createdAt: string };
