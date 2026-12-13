import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { db } from "../../db/client.js";
import { messages } from "../../db/schema/index.js";
import { eq } from "drizzle-orm";
import { publish } from "../../realtime/publisher.js";
import { buildSystemPrompt, historyToMessages } from "../context.js";
import { getLlm } from "../llm/index.js";
import type { ChatMessage } from "../llm/types.js";
import { formatMemories, searchMemories } from "../memory/index.js";
import { getAgent, loadOfficeContext, type AgentProfile, type OfficeContext } from "../registry.js";
import {
  completeMessage,
  createDeltaBuffer,
  createStreamingMessage,
  finishRun,
  setAgentStatus,
  startRun,
} from "../runtime.js";
import { runTool, toolsForAgent, toToolDefinitions } from "../tools/index.js";
import type { AgentTool } from "../tools/types.js";
import { loadRoomHistory, memberName, nameMaps } from "./common.js";

/**
 * Direct Chat (1-on-1): load_context -> call_model <-> run_tools -> finalize.
 * Konteks = system prompt + CHAT_HISTORY_LIMIT pesan terakhir + MEMORY_TOP_K memori.
 */
const State = Annotation.Root({
  workspaceId: Annotation<string>,
  roomId: Annotation<string>,
  agentId: Annotation<string>,
  userId: Annotation<string>,
  runId: Annotation<string>,
  startedAt: Annotation<number>,
  agent: Annotation<AgentProfile>,
  office: Annotation<OfficeContext>,
  tools: Annotation<AgentTool[]>,
  chat: Annotation<ChatMessage[]>,
  messageId: Annotation<string>,
  content: Annotation<string>,
  iterations: Annotation<number>,
  pendingToolCalls: Annotation<{ id: string; name: string; arguments: string }[]>,
  usage: Annotation<{ inputTokens: number; outputTokens: number }>,
  model: Annotation<string>,
});
type S = typeof State.State;

async function loadContext(s: S): Promise<Partial<S>> {
  const agent = await getAgent(s.agentId);
  if (!agent) throw new Error("Agen tidak ditemukan");
  const office = await loadOfficeContext(s.workspaceId);
  const history = await loadRoomHistory(s.roomId, env.CHAT_HISTORY_LIMIT);
  const lastUser = [...history].reverse().find((m) => m.senderType === "user")?.content ?? "";
  const memories = await searchMemories(agent.id, lastUser, env.MEMORY_TOP_K);
  const system = buildSystemPrompt(agent, office, {
    mode: "direct_chat",
    speakerName: memberName(office, s.userId),
    memoryText: formatMemories(memories),
  });
  const tools = env.LLM_TOOLS_ENABLED ? toolsForAgent(agent.roleKey) : [];
  await setAgentStatus(agent, "thinking", `Membalas ${memberName(office, s.userId)}`);
  const msg = await createStreamingMessage({
    workspaceId: s.workspaceId,
    roomId: s.roomId,
    agentId: agent.id,
    runId: s.runId,
    targetUserId: s.userId,
  });
  return {
    agent,
    office,
    tools,
    chat: [{ role: "system", content: system }, ...historyToMessages(history.filter((m) => m.id !== msg.id), agent, nameMaps(office))],
    messageId: msg.id,
    content: "",
    iterations: 0,
    usage: { inputTokens: 0, outputTokens: 0 },
    model: agent.model,
  };
}

async function callModel(s: S): Promise<Partial<S>> {
  const buffer = createDeltaBuffer((delta) =>
    publish("message.delta", s.workspaceId, { message_id: s.messageId, delta }, {
      roomId: s.roomId,
      agentId: s.agentId,
      runId: s.runId,
      targetUserId: s.userId,
    }),
  );
  const res = await getLlm().chat(
    {
      model: s.agent.model,
      temperature: s.agent.temperature,
      messages: s.chat,
      tools: s.iterations < env.MAX_TOOL_ITERATIONS ? toToolDefinitions(s.tools) : undefined,
    },
    (d) => buffer.push(d),
  );
  await buffer.end();
  const usage = {
    inputTokens: s.usage.inputTokens + res.usage.inputTokens,
    outputTokens: s.usage.outputTokens + res.usage.outputTokens,
  };
  const content = s.content + res.content;
  if (res.toolCalls.length) {
    return {
      usage,
      model: res.model,
      content,
      pendingToolCalls: res.toolCalls,
      chat: [...s.chat, { role: "assistant", content: res.content, tool_calls: res.toolCalls }],
    };
  }
  return { usage, model: res.model, content, pendingToolCalls: [] };
}

async function runTools(s: S): Promise<Partial<S>> {
  const results: ChatMessage[] = [];
  for (const call of s.pendingToolCalls) {
    await setAgentStatus(s.agent, "working", `Memakai ${call.name}`);
    const output = await runTool(s.tools, call.name, call.arguments, {
      agent: s.agent,
      office: s.office,
      roomId: s.roomId,
      speakerUserId: s.userId,
      speakerName: memberName(s.office, s.userId),
    });
    logger.debug({ tool: call.name }, "tool selesai");
    results.push({ role: "tool", tool_call_id: call.id, content: output });
  }
  await setAgentStatus(s.agent, "thinking", `Membalas ${memberName(s.office, s.userId)}`);
  return { chat: [...s.chat, ...results], pendingToolCalls: [], iterations: s.iterations + 1 };
}

async function finalize(s: S): Promise<Partial<S>> {
  const toolNames = s.chat.flatMap((m) => (m.role === "assistant" && m.tool_calls ? m.tool_calls.map((t) => t.name) : []));
  await completeMessage(
    s.workspaceId,
    s.messageId,
    {
      content: s.content.trim() || "(selesai)",
      contentType: toolNames.includes("propose_tasks") ? "task_proposal" : "text",
      metadata: { model: s.model, tools_used: toolNames },
    },
    { targetUserId: s.userId },
  );
  await finishRun(s.runId, s.startedAt, { ok: true, usage: s.usage, model: s.model });
  await setAgentStatus(s.agent, "idle", null);
  return {};
}

export const directChatGraph = new StateGraph(State)
  .addNode("load_context", loadContext)
  .addNode("call_model", callModel)
  .addNode("run_tools", runTools)
  .addNode("finalize", finalize)
  .addEdge(START, "load_context")
  .addEdge("load_context", "call_model")
  .addConditionalEdges("call_model", (s: S) => (s.pendingToolCalls.length ? "run_tools" : "finalize"), ["run_tools", "finalize"])
  .addEdge("run_tools", "call_model")
  .addEdge("finalize", END)
  .compile();

/**
 * Mulai Direct Chat. Membuat agent_run lalu menjalankan graph di latar belakang
 * (tidak ditunggu HTTP). Mengembalikan run_id dan promise penyelesaiannya.
 * Error dikirim ke browser sebagai run.error.
 */
export async function startDirectChat(input: { workspaceId: string; roomId: string; agentId: string; userId: string }) {
  const agent = await getAgent(input.agentId);
  if (!agent) throw new Error("Agen tidak ditemukan");
  const { runId, startedAt } = await startRun({ agent, trigger: "direct_chat", roomId: input.roomId });
  const done = (async () => {
    let messageId: string | undefined;
    try {
      const stream = await directChatGraph.stream({ ...input, runId, startedAt }, { recursionLimit: 25, streamMode: "values" });
      for await (const s of stream) messageId ??= s.messageId;
    } catch (err) {
      const message = (err as Error).message;
      logger.error({ err, runId }, "Direct chat gagal");
      await finishRun(runId, startedAt, { ok: false, error: message });
      if (messageId) await db.delete(messages).where(eq(messages.id, messageId));
      await setAgentStatus(agent, "idle", null);
      await publish(
        "run.error",
        input.workspaceId,
        { message: `${agent.name} gagal menjawab: ${message}`, retryable: true },
        { roomId: input.roomId, agentId: agent.id, runId, targetUserId: input.userId },
      );
    }
  })();
  return { runId, done };
}
