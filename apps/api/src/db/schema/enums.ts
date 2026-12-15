import { pgEnum } from "drizzle-orm/pg-core";

export const agentStatus = pgEnum("agent_status", ["idle", "thinking", "working", "in_meeting", "offline"]);
export const roomType = pgEnum("room_type", ["direct", "meeting"]);
export const roomStatus = pgEnum("room_status", ["active", "concluded", "archived"]);
export const participantType = pgEnum("participant_type", ["user", "agent"]);
export const senderType = pgEnum("sender_type", ["user", "agent", "system"]);
export const taskStatus = pgEnum("task_status", ["todo", "in_progress", "review", "done"]);
export const taskPriority = pgEnum("task_priority", ["low", "medium", "high", "urgent"]);
export const docType = pgEnum("doc_type", ["markdown", "code", "report", "canvas"]);
export const memoryType = pgEnum("memory_type", ["fact", "preference", "summary", "skill_note"]);
export const runStatus = pgEnum("run_status", ["queued", "running", "succeeded", "failed", "cancelled"]);
export const workspaceRole = pgEnum("workspace_role", ["owner", "admin", "member"]);
export const taskApproval = pgEnum("task_approval", ["not_required", "pending", "approved", "rejected"]);
