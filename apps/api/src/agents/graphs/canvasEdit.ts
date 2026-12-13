import { eq } from "drizzle-orm";
import { logger } from "../../config/logger.js";
import { db } from "../../db/client.js";
import { documents } from "../../db/schema/index.js";
import { publish } from "../../realtime/publisher.js";
import { lockForAgent, saveVersion, unlock } from "../../services/documents.js";
import { buildSystemPrompt, renderProtocol } from "../context.js";
import { getLlm } from "../llm/index.js";
import { getAgent, loadOfficeContext } from "../registry.js";
import { finishRun, setAgentStatus, startRun } from "../runtime.js";
import { memberName } from "./common.js";

/** Agen menulis ulang dokumen Canvas sesuai instruksi (mode canvas). Dijalankan worker. */
export async function runCanvasEdit(input: { documentId: string; agentId: string; workspaceId: string; instruction: string; requestedBy: string }) {
  const agent = await getAgent(input.agentId);
  if (!agent) throw new Error("Agen tidak ditemukan");
  const [doc] = await db.select().from(documents).where(eq(documents.id, input.documentId));
  if (!doc) throw new Error("Dokumen tidak ditemukan");
  if (!(await lockForAgent(doc.id, agent.id))) {
    await publish("run.error", input.workspaceId, { message: "Dokumen sedang ditulis agen lain", retryable: true }, { agentId: agent.id });
    return;
  }
  const { runId, startedAt } = await startRun({ agent, trigger: "task_execution", taskId: doc.taskId });
  try {
    await setAgentStatus(agent, "working", `Menulis di Canvas: ${doc.title}`);
    const office = await loadOfficeContext(input.workspaceId);
    const system = buildSystemPrompt(agent, office, {
      mode: "canvas",
      speakerName: memberName(office, input.requestedBy),
      memoryText: "Belum ada memori.",
      protocol: renderProtocol("canvas", { canvas_title: doc.title, canvas_doc: doc.content || "(kosong)" }, office),
    });
    const res = await getLlm().chat({
      model: agent.model,
      temperature: agent.temperature,
      maxTokens: 4000,
      messages: [
        { role: "system", content: system },
        { role: "user", content: `[${memberName(office, input.requestedBy)}]: ${input.instruction}` },
      ],
    });
    await saveVersion({
      documentId: doc.id,
      author: { type: "agent", agentId: agent.id },
      content: res.content.replace(/^```(?:markdown|md)?\n([\s\S]*)\n```$/m, "$1").trim(),
      changeSummary: input.instruction.slice(0, 200),
    });
    await finishRun(runId, startedAt, { ok: true, usage: res.usage, model: res.model });
  } catch (err) {
    logger.error({ err }, "Edit canvas gagal");
    await finishRun(runId, startedAt, { ok: false, error: (err as Error).message });
    await publish("run.error", input.workspaceId, { message: `${agent.name} gagal menulis dokumen: ${(err as Error).message}`, retryable: true }, { agentId: agent.id });
    throw err;
  } finally {
    await unlock(doc.id);
    await setAgentStatus(agent, "idle", null);
  }
}
