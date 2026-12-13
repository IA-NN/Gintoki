import { z } from "zod";

// Nilai enum harus sama persis dengan tipe enum di database (001_initial_schema.sql).
export const AgentStatus = z.enum(["idle", "thinking", "working", "in_meeting", "offline"]);
export type AgentStatus = z.infer<typeof AgentStatus>;

export const RoomType = z.enum(["direct", "meeting"]);
export type RoomType = z.infer<typeof RoomType>;

export const RoomStatus = z.enum(["active", "concluded", "archived"]);
export type RoomStatus = z.infer<typeof RoomStatus>;

export const TaskStatus = z.enum(["todo", "in_progress", "review", "done"]);
export type TaskStatus = z.infer<typeof TaskStatus>;

export const TaskPriority = z.enum(["low", "medium", "high", "urgent"]);
export type TaskPriority = z.infer<typeof TaskPriority>;

export const TaskApproval = z.enum(["not_required", "pending", "approved", "rejected"]);
export type TaskApproval = z.infer<typeof TaskApproval>;

export const DocType = z.enum(["markdown", "code", "report", "canvas"]);
export type DocType = z.infer<typeof DocType>;

export const WorkspaceRole = z.enum(["owner", "admin", "member"]);
export type WorkspaceRole = z.infer<typeof WorkspaceRole>;

export const SenderType = z.enum(["user", "agent", "system"]);
export type SenderType = z.infer<typeof SenderType>;

/** Kunci peran agen, dipakai di prompt (assignee_role) dan di kolom agents.role. */
export const AgentRoleKey = z.enum(["pm", "developer", "content", "designer", "analyst"]);
export type AgentRoleKey = z.infer<typeof AgentRoleKey>;

export const AgentMode = z.enum(["direct_chat", "meeting", "task", "canvas"]);
export type AgentMode = z.infer<typeof AgentMode>;
