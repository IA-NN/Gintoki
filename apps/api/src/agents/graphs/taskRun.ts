import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { eq } from "drizzle-orm";
import { TaskRunOutput } from "@avo/contracts";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { db } from "../../db/client.js";
import { documents, tasks, type TaskMetadata } from "../../db/schema/index.js";
import { publish } from "../../realtime/publisher.js";
import { createDocument } from "../../services/documents.js";
import { createProposedTasks, publishTask, recordTaskEvent, type TaskRow } from "../../services/tasks.js";
import { buildSystemPrompt, renderProtocol } from "../context.js";
import { getLlm } from "../llm/index.js";
import { chatJson, sumUsage } from "../llm/json.js";
import { formatMemories, saveMemory, searchMemories } from "../memory/index.js";
import { getAgent, loadOfficeContext, type AgentProfile, type OfficeContext } from "../registry.js";
import { finishRun, setAgentStatus, startRun } from "../runtime.js";
import { memberName } from "./common.js";

/**
 * Eksekusi kartu Kanban (dijalankan worker): load -> execute -> apply.
 * Agen hanya boleh memindahkan kartu ke Review (atau tetap In Progress jika
 * terhalang). Pindah ke Done selalu dilakukan manusia.
 */
const State = Annotation.Root({
  taskId: Annotation<string>,
  requestedBy: Annotation<string | null>,
  task: Annotation<TaskRow>,
  agent: Annotation<AgentProfile>,
  office: Annotation<OfficeContext>,
  output: Annotation<TaskRunOutput>,
});
type S = typeof State.State;

function formatTask(t: TaskRow): string {
  const meta = t.metadata as TaskMetadata;
  const criteria = meta.acceptance_criteria?.length ? meta.acceptance_criteria.map((c) => `  - ${c}`).join("\n") : "  - (tidak ada, tentukan sendiri yang wajar)";
  return [
    `Judul: ${t.title}`,
    `Deskripsi: ${t.description ?? "-"}`,
    `Status: ${t.status}`,
    `Prioritas: ${t.priority}`,
    meta.estimate ? `Estimasi: ${meta.estimate}` : null,
    t.result ? `Hasil sebelumnya: ${t.result}` : null,
    t.blockedReason ? `Terhalang sebelumnya karena: ${t.blockedReason}` : null,
    `Acceptance criteria:\n${criteria}`,
  ]
    .filter(Boolean)
    .join("\n");
}

async function load(s: S): Promise<Partial<S>> {
  const [task] = await db.select().from(tasks).where(eq(tasks.id, s.taskId));
  if (!task) throw new Error("Tugas tidak ditemukan");
  if (task.status !== "in_progress") throw new Error(`Tugas berstatus ${task.status}, bukan in_progress`);
  if (!task.assigneeAgentId) throw new Error("Tugas belum punya agen penanggung jawab");
  const agent = await getAgent(task.assigneeAgentId);
  if (!agent) throw new Error("Agen penanggung jawab tidak ditemukan");
  return { task, agent, office: await loadOfficeContext(task.workspaceId) };
}

async function execute(s: S): Promise<Partial<S>> {
  const { agent, task, office } = s;
  await setAgentStatus(agent, "working", `Mengerjakan: ${task.title}`);
  const { runId, startedAt } = await startRun({ agent, trigger: "task_execution", taskId: task.id });
  try {
    const memories = await searchMemories(agent.id, `${task.title}\n${task.description ?? ""}`, env.MEMORY_TOP_K);
    let linkedDoc = "";
    if (task.resultDocumentId) {
      const [doc] = await db.select().from(documents).where(eq(documents.id, task.resultDocumentId));
      if (doc) linkedDoc = `\n\nDokumen Canvas terkait "${doc.title}" (versi ${doc.currentVersion}):\n${doc.content.slice(0, 6000)}`;
    }
    const system = buildSystemPrompt(agent, office, {
      mode: "task",
      speakerName: s.requestedBy ? memberName(office, s.requestedBy) : "Sistem Kanban",
      memoryText: formatMemories(memories),
      protocol: renderProtocol("task", { task: formatTask(task) }, office),
    });
    const { data, results } = await chatJson(
      getLlm(),
      {
        model: agent.model,
        temperature: agent.temperature,
        messages: [
          { role: "system", content: system },
          { role: "user", content: `Kerjakan kartu ini sekarang.${linkedDoc}` },
        ],
      },
      TaskRunOutput,
    );
    await finishRun(runId, startedAt, { ok: true, usage: sumUsage(results), model: results.at(-1)?.model });
    return { output: data };
  } catch (err) {
    await finishRun(runId, startedAt, { ok: false, error: (err as Error).message });
    throw err;
  }
}

async function apply(s: S): Promise<Partial<S>> {
  const { agent, task, output } = s;
  const actor = { type: "agent" as const, agentId: agent.id };

  let resultDocumentId = task.resultDocumentId;
  if (output.canvas_output) {
    const doc = await createDocument({
      workspaceId: task.workspaceId,
      author: actor,
      title: output.canvas_output.title,
      content: output.canvas_output.content,
      docType: output.canvas_output.type === "doc" ? "markdown" : output.canvas_output.type,
      taskId: task.id,
      changeSummary: `Hasil tugas "${task.title}"`,
    });
    resultDocumentId = doc.id;
  }

  const nextStatus = output.status === "review" ? "review" : "in_progress";
  const [updated] = await db
    .update(tasks)
    .set({
      status: nextStatus,
      result: output.result,
      resultDocumentId,
      blockedReason: output.status === "blocked" ? (output.blocker ?? "Terhalang tanpa alasan") : null,
      metadata: { ...(task.metadata as TaskMetadata), criteria_check: output.criteria_check },
    })
    .where(eq(tasks.id, task.id))
    .returning();
  await recordTaskEvent(task.id, actor, "result_added", null, null, output.result.slice(0, 500));
  if (nextStatus !== task.status) await recordTaskEvent(task.id, actor, "status_changed", task.status, nextStatus);
  if (output.status === "blocked") await recordTaskEvent(task.id, actor, "commented", null, "blocked", output.blocker);
  await publishTask(updated!);

  if (output.subtasks.length) {
    await createProposedTasks({
      workspaceId: task.workspaceId,
      proposedByAgentId: agent.id,
      parentTaskId: task.id,
      proposals: output.subtasks.map((st) => ({ ...st, priority: task.priority })),
    });
  }
  await saveMemory({
    agentId: agent.id,
    workspaceId: task.workspaceId,
    content: `Tugas "${task.title}" (${output.status}): ${output.result}`.slice(0, 1500),
    memoryType: "summary",
    importance: 3,
    sourceTaskId: task.id,
  });
  await setAgentStatus(agent, "idle", null);
  return {};
}

export const taskRunGraph = new StateGraph(State)
  .addNode("load", load)
  .addNode("execute", execute)
  .addNode("apply", apply)
  .addEdge(START, "load")
  .addEdge("load", "execute")
  .addEdge("execute", "apply")
  .addEdge("apply", END)
  .compile();

export async function runTask(input: { taskId: string; workspaceId: string; requestedBy: string | null }): Promise<void> {
  try {
    await taskRunGraph.invoke({ taskId: input.taskId, requestedBy: input.requestedBy });
  } catch (err) {
    logger.error({ err, taskId: input.taskId }, "Eksekusi tugas gagal");
    const [task] = await db.select().from(tasks).where(eq(tasks.id, input.taskId));
    if (task?.assigneeAgentId) {
      const agent = await getAgent(task.assigneeAgentId);
      if (agent) await setAgentStatus(agent, "idle", null);
    }
    await publish("run.error", input.workspaceId, { message: `Tugas gagal dikerjakan: ${(err as Error).message}`, retryable: true }, { agentId: task?.assigneeAgentId });
    throw err;
  }
}
