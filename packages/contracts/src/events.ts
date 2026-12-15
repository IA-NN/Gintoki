import { z } from "zod";
import { AgentStatus, TaskApproval, TaskPriority, TaskStatus } from "./enums.js";

/**
 * Amplop event realtime: { type, workspace_id, room_id?, agent_id?, run_id?, payload, ts }.
 * Dikirim server lewat Socket.IO dengan nama event "event".
 */
export const EventType = z.enum([
  "agent.status",
  "message.created",
  "message.delta",
  "message.completed",
  "meeting.turn",
  "meeting.concluded",
  "task.updated",
  "task.approval_requested",
  "canvas.updated",
  "run.error",
  "presence.updated",
]);
export type EventType = z.infer<typeof EventType>;

export const AgentStatusPayload = z.object({
  status: AgentStatus,
  activity: z.string().nullable(),
});

export const MessagePayload = z.object({
  message_id: z.string(),
  sender_type: z.enum(["user", "agent", "system"]),
  sender_user_id: z.string().nullable(),
  sender_agent_id: z.string().nullable(),
  content: z.string(),
  content_type: z.string(),
  metadata: z.record(z.string(), z.unknown()).default({}),
  created_at: z.string(),
});

export const MessageDeltaPayload = z.object({
  message_id: z.string(),
  delta: z.string(),
});

export const MeetingTurnPayload = z.object({
  round: z.number().int(),
  speaker_agent_id: z.string().nullable(),
  speaker_name: z.string().nullable(),
  reason: z.string().default(""),
});

export const MeetingConcludedPayload = z.object({
  summary: z.string(),
  proposed_task_ids: z.array(z.string()),
});

export const TaskPayload = z.object({
  id: z.string(),
  title: z.string(),
  status: TaskStatus,
  priority: TaskPriority,
  approval_status: TaskApproval,
  assignee_agent_id: z.string().nullable(),
  result: z.string().nullable(),
  result_document_id: z.string().nullable(),
  blocked_reason: z.string().nullable(),
  position: z.number(),
  updated_at: z.string(),
});

export const CanvasPayload = z.object({
  document_id: z.string(),
  title: z.string(),
  version: z.number().int(),
  author_type: z.enum(["user", "agent", "system"]),
  change_summary: z.string().nullable(),
});

export const RunErrorPayload = z.object({
  message: z.string(),
  retryable: z.boolean(),
});

export const PresencePayload = z.object({
  online_user_ids: z.array(z.string()),
});

export const EventEnvelope = z.object({
  type: EventType,
  workspace_id: z.string(),
  room_id: z.string().optional(),
  agent_id: z.string().optional(),
  run_id: z.string().optional(),
  /** Jika terisi, event hanya dikirim ke user ini (dipakai untuk Direct Chat yang privat). */
  target_user_id: z.string().optional(),
  payload: z.unknown(),
  ts: z.string(),
});
export type EventEnvelope = z.infer<typeof EventEnvelope>;

export type EventPayloadMap = {
  "agent.status": z.infer<typeof AgentStatusPayload>;
  "message.created": z.infer<typeof MessagePayload>;
  "message.delta": z.infer<typeof MessageDeltaPayload>;
  "message.completed": z.infer<typeof MessagePayload>;
  "meeting.turn": z.infer<typeof MeetingTurnPayload>;
  "meeting.concluded": z.infer<typeof MeetingConcludedPayload>;
  "task.updated": z.infer<typeof TaskPayload>;
  "task.approval_requested": z.infer<typeof TaskPayload>;
  "canvas.updated": z.infer<typeof CanvasPayload>;
  "run.error": z.infer<typeof RunErrorPayload>;
  "presence.updated": z.infer<typeof PresencePayload>;
};

export type TypedEvent<T extends EventType> = Omit<EventEnvelope, "type" | "payload"> & {
  type: T;
  payload: EventPayloadMap[T];
};

/** Nama event Socket.IO yang dipakai klien. */
export const SOCKET_EVENT = "event" as const;
