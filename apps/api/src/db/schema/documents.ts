import { integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { docType, senderType } from "./enums.js";

export const documents = pgTable("documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  workspaceId: uuid("workspace_id").notNull(),
  title: text("title").notNull(),
  docType: docType("doc_type").notNull().default("markdown"),
  language: text("language"),
  content: text("content").notNull().default(""),
  currentVersion: integer("current_version").notNull().default(1),
  taskId: uuid("task_id"),
  roomId: uuid("room_id"),
  lockedByAgentId: uuid("locked_by_agent_id"),
  createdByType: senderType("created_by_type").notNull(),
  createdByUserId: uuid("created_by_user_id"),
  createdByAgentId: uuid("created_by_agent_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const documentVersions = pgTable("document_versions", {
  id: uuid("id").primaryKey().defaultRandom(),
  documentId: uuid("document_id").notNull(),
  version: integer("version").notNull(),
  content: text("content").notNull(),
  changeSummary: text("change_summary"),
  authorType: senderType("author_type").notNull(),
  authorUserId: uuid("author_user_id"),
  authorAgentId: uuid("author_agent_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
