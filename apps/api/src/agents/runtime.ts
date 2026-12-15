import { eq } from "drizzle-orm";
import type { AgentStatus } from "@avo/contracts";
import { db } from "../db/client.js";
import { agentRuns, agents, messages } from "../db/schema/index.js";
import { publish } from "../realtime/publisher.js";
import type { AgentProfile } from "./registry.js";

type Trigger = "direct_chat" | "meeting_turn" | "task_execution" | "summarize";

export async function startRun(input: {
  agent: AgentProfile;
  trigger: Trigger;
  roomId?: string | null;
  taskId?: string | null;
}): Promise<{ runId: string; startedAt: number }> {
  const [run] = await db
    .insert(agentRuns)
    .values({
      agentId: input.agent.id,
      trigger: input.trigger,
      roomId: input.roomId ?? null,
      taskId: input.taskId ?? null,
      status: "running",
      model: input.agent.model,
      startedAt: new Date(),
    })
    .returning({ id: agentRuns.id });
  return { runId: run!.id, startedAt: Date.now() };
}

export async function finishRun(
  runId: string,
  startedAt: number,
  result: { ok: true; usage: { inputTokens: number; outputTokens: number }; model?: string } | { ok: false; error: string },
): Promise<void> {
  await db
    .update(agentRuns)
    .set({
      status: result.ok ? "succeeded" : "failed",
      finishedAt: new Date(),
      latencyMs: Date.now() - startedAt,
      ...(result.ok
        ? { inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens, ...(result.model ? { model: result.model } : {}) }
        : { error: result.error.slice(0, 2000) }),
    })
    .where(eq(agentRuns.id, runId));
}

export async function setAgentStatus(agent: AgentProfile, status: AgentStatus, activity: string | null): Promise<void> {
  await db.update(agents).set({ status, currentActivity: activity }).where(eq(agents.id, agent.id));
  await publish("agent.status", agent.workspaceId, { status, activity }, { agentId: agent.id });
}

export type MessageRow = typeof messages.$inferSelect;

export function messagePayload(m: MessageRow) {
  return {
    message_id: m.id,
    sender_type: m.senderType,
    sender_user_id: m.senderUserId,
    sender_agent_id: m.senderAgentId,
    content: m.content,
    content_type: m.contentType,
    metadata: m.metadata,
    created_at: m.createdAt.toISOString(),
  };
}

/** Siapkan pesan agen kosong (is_streaming = true) supaya UI bisa menampilkan teks bertahap. */
export async function createStreamingMessage(input: {
  workspaceId: string;
  roomId: string;
  agentId: string;
  runId: string;
  targetUserId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<MessageRow> {
  const [m] = await db
    .insert(messages)
    .values({
      roomId: input.roomId,
      senderType: "agent",
      senderAgentId: input.agentId,
      content: "",
      runId: input.runId,
      isStreaming: true,
      metadata: input.metadata ?? {},
    })
    .returning();
  await publish("message.created", input.workspaceId, messagePayload(m!), {
    roomId: input.roomId,
    agentId: input.agentId,
    runId: input.runId,
    targetUserId: input.targetUserId,
  });
  return m!;
}

export async function completeMessage(
  workspaceId: string,
  messageId: string,
  patch: { content: string; contentType?: MessageRow["contentType"]; metadata?: Record<string, unknown> },
  opts: { targetUserId?: string | null } = {},
): Promise<MessageRow> {
  const [m] = await db
    .update(messages)
    .set({
      content: patch.content,
      isStreaming: false,
      ...(patch.contentType ? { contentType: patch.contentType } : {}),
      ...(patch.metadata ? { metadata: patch.metadata } : {}),
    })
    .where(eq(messages.id, messageId))
    .returning();
  await publish("message.completed", workspaceId, messagePayload(m!), {
    roomId: m!.roomId,
    agentId: m!.senderAgentId,
    runId: m!.runId,
    targetUserId: opts.targetUserId,
  });
  return m!;
}

/**
 * Mengumpulkan token yang di-stream lalu mengirimnya sebagai message.delta per
 * ~60 ms, supaya Redis dan browser tidak dibanjiri satu event per token.
 */
export function createDeltaBuffer(flush: (text: string) => Promise<void>, intervalMs = 60) {
  let buf = "";
  let last = 0;
  return {
    async push(delta: string) {
      buf += delta;
      if (Date.now() - last >= intervalMs) {
        const text = buf;
        buf = "";
        last = Date.now();
        await flush(text);
      }
    },
    async end() {
      if (buf) {
        const text = buf;
        buf = "";
        await flush(text);
      }
    },
  };
}
