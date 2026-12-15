import { boolean, integer, jsonb, numeric, pgTable, smallint, text, timestamp, uuid, vector } from "drizzle-orm/pg-core";
import { agentStatus, memoryType, runStatus } from "./enums.js";

export type DeskPosition = { x: number; y: number; z: number; rotation: number };

export const agents = pgTable("agents", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull(),
  name: text("name").notNull(),
  role: text("role").notNull(),
  roleKey: text("role_key").$type<"pm" | "developer" | "content" | "designer" | "analyst" | null>(),
  systemPrompt: text("system_prompt").notNull(),
  model: text("model").notNull(),
  temperature: numeric("temperature", { precision: 3, scale: 2, mode: "number" }).notNull().default(0.7),
  skills: jsonb("skills").$type<string[]>().notNull().default([]),
  status: agentStatus("status").notNull().default("idle"),
  currentActivity: text("current_activity"),
  deskPosition: jsonb("desk_position").$type<DeskPosition>().notNull(),
  avatarConfig: jsonb("avatar_config").$type<Record<string, unknown>>().notNull().default({}),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const agentRuns = pgTable("agent_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  agentId: uuid("agent_id").notNull(),
  roomId: uuid("room_id"),
  taskId: uuid("task_id"),
  trigger: text("trigger").$type<"direct_chat" | "meeting_turn" | "task_execution" | "summarize">().notNull(),
  status: runStatus("status").notNull().default("queued"),
  model: text("model"),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  latencyMs: integer("latency_ms"),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

export const agentMemories = pgTable("agent_memories", {
  id: uuid("id").primaryKey().defaultRandom(),
  agentId: uuid("agent_id").notNull(),
  workspaceId: uuid("workspace_id").notNull(),
  memoryType: memoryType("memory_type").notNull(),
  content: text("content").notNull(),
  embedding: vector("embedding", { dimensions: 1536 }),
  importance: smallint("importance").notNull().default(3),
  sourceRoomId: uuid("source_room_id"),
  sourceTaskId: uuid("source_task_id"),
  lastAccessedAt: timestamp("last_accessed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
