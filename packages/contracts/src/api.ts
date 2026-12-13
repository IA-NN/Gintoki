import { z } from "zod";
import { DocType, TaskPriority, TaskStatus, WorkspaceRole } from "./enums.js";

/** Body request REST. Dipakai backend untuk validasi dan frontend untuk tipe. */

export const CreateWorkspaceBody = z.object({
  name: z.string().min(1).max(100),
  /** Jika true (default), lima agen bawaan langsung dibuat. */
  seed_agents: z.boolean().default(true),
});

export const AddMemberBody = z.object({
  user_id: z.uuid(),
  role: WorkspaceRole.exclude(["owner"]).default("member"),
});

export const UpdateAgentBody = z
  .object({
    name: z.string().min(1).max(50),
    system_prompt: z.string().min(1),
    model: z.string().min(1),
    temperature: z.number().min(0).max(2),
    skills: z.array(z.string()),
    is_active: z.boolean(),
    desk_position: z.object({ x: z.number(), y: z.number(), z: z.number(), rotation: z.number() }),
    avatar_config: z.record(z.string(), z.unknown()),
  })
  .partial();

export const SendMessageBody = z.object({
  content: z.string().min(1).max(8000),
});

export const CreateMeetingBody = z.object({
  title: z.string().min(1).max(200),
  topic: z.string().min(1).max(4000),
  /** Agen peserta. PM selalu ikut sebagai moderator walau tidak disebut. */
  agent_ids: z.array(z.uuid()).min(1),
  max_rounds: z.number().int().min(1).max(8).default(3),
});

export const CreateTaskBody = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(8000).optional(),
  priority: TaskPriority.default("medium"),
  assignee_agent_id: z.uuid().nullable().optional(),
  parent_task_id: z.uuid().nullable().optional(),
  due_date: z.iso.date().nullable().optional(),
});

export const UpdateTaskBody = z
  .object({
    title: z.string().min(1).max(200),
    description: z.string().max(8000).nullable(),
    priority: TaskPriority,
    assignee_agent_id: z.uuid().nullable(),
    due_date: z.iso.date().nullable(),
  })
  .partial();

export const MoveTaskBody = z.object({
  status: TaskStatus,
  position: z.number().optional(),
});

export const RejectTaskBody = z.object({
  note: z.string().max(2000).optional(),
});

export const CreateDocumentBody = z.object({
  title: z.string().min(1).max(200),
  doc_type: DocType.default("markdown"),
  language: z.string().max(40).nullable().optional(),
  content: z.string().default(""),
  task_id: z.uuid().nullable().optional(),
});

export const UpdateDocumentBody = z.object({
  content: z.string(),
  title: z.string().min(1).max(200).optional(),
  change_summary: z.string().max(500).optional(),
  /** Versi yang dilihat klien; ditolak 409 jika sudah ada versi lebih baru. */
  base_version: z.number().int().positive(),
});

export const AskAgentOnCanvasBody = z.object({
  agent_id: z.uuid(),
  instruction: z.string().min(1).max(4000),
});

export type CreateWorkspaceBody = z.infer<typeof CreateWorkspaceBody>;
export type AddMemberBody = z.infer<typeof AddMemberBody>;
export type UpdateAgentBody = z.infer<typeof UpdateAgentBody>;
export type SendMessageBody = z.infer<typeof SendMessageBody>;
export type CreateMeetingBody = z.infer<typeof CreateMeetingBody>;
export type CreateTaskBody = z.infer<typeof CreateTaskBody>;
export type UpdateTaskBody = z.infer<typeof UpdateTaskBody>;
export type MoveTaskBody = z.infer<typeof MoveTaskBody>;
export type RejectTaskBody = z.infer<typeof RejectTaskBody>;
export type CreateDocumentBody = z.infer<typeof CreateDocumentBody>;
export type UpdateDocumentBody = z.infer<typeof UpdateDocumentBody>;
export type AskAgentOnCanvasBody = z.infer<typeof AskAgentOnCanvasBody>;
