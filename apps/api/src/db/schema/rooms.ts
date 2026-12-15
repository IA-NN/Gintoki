import { boolean, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { participantType, roomStatus, roomType, senderType } from "./enums.js";

export type RoomOrchestration = { max_rounds: number; turn_order: "moderator" | "round_robin" };

export const rooms = pgTable("rooms", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull(),
  type: roomType("type").notNull(),
  title: text("title").notNull(),
  topic: text("topic"),
  status: roomStatus("status").notNull().default("active"),
  orchestration: jsonb("orchestration").$type<RoomOrchestration>().notNull(),
  summary: text("summary"),
  taskId: uuid("task_id"),
  createdBy: uuid("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const roomParticipants = pgTable("room_participants", {
  id: uuid("id").primaryKey().defaultRandom(),
  roomId: uuid("room_id").notNull(),
  participantType: participantType("participant_type").notNull(),
  userId: uuid("user_id"),
  agentId: uuid("agent_id"),
  isModerator: boolean("is_moderator").notNull().default(false),
  joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
});

export const messages = pgTable("messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  roomId: uuid("room_id").notNull(),
  senderType: senderType("sender_type").notNull(),
  senderUserId: uuid("sender_user_id"),
  senderAgentId: uuid("sender_agent_id"),
  content: text("content").notNull().default(""),
  contentType: text("content_type").$type<"text" | "code" | "task_proposal" | "document_ref">().notNull().default("text"),
  replyToId: uuid("reply_to_id"),
  runId: uuid("run_id"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
  isStreaming: boolean("is_streaming").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
