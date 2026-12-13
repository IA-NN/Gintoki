import { date, doublePrecision, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { senderType, taskApproval, taskPriority, taskStatus } from "./enums.js";

export type TaskMetadata = {
  estimate?: "S" | "M" | "L";
  acceptance_criteria?: string[];
  depends_on?: string[];
  assignee_role?: string;
  criteria_check?: { criterion: string; met: boolean; note?: string }[];
};

export const tasks = pgTable("tasks", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull(),
  title: text("title").notNull(),
  description: text("description"),
  status: taskStatus("status").notNull().default("todo"),
  priority: taskPriority("priority").notNull().default("medium"),
  position: doublePrecision("position").notNull().default(0),
  assigneeAgentId: uuid("assignee_agent_id"),
  parentTaskId: uuid("parent_task_id"),
  result: text("result"),
  resultDocumentId: uuid("result_document_id"),
  sourceRoomId: uuid("source_room_id"),
  createdBy: uuid("created_by"),
  proposedByAgentId: uuid("proposed_by_agent_id"),
  approvalStatus: taskApproval("approval_status").notNull().default("not_required"),
  approvedBy: uuid("approved_by"),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  rejectionNote: text("rejection_note"),
  blockedReason: text("blocked_reason"),
  metadata: jsonb("metadata").$type<TaskMetadata>().notNull().default({}),
  dueDate: date("due_date"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});

export const taskEvents = pgTable("task_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  taskId: uuid("task_id").notNull(),
  actorType: senderType("actor_type").notNull(),
  actorUserId: uuid("actor_user_id"),
  actorAgentId: uuid("actor_agent_id"),
  eventType: text("event_type")
    .$type<"created" | "status_changed" | "assigned" | "commented" | "result_added" | "approved" | "rejected">()
    .notNull(),
  fromValue: text("from_value"),
  toValue: text("to_value"),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
