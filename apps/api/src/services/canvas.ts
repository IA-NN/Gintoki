import { eq } from "drizzle-orm";
import type { AskAgentOnCanvasBody } from "@avo/contracts";
import { db } from "../db/client.js";
import { agentRuns, agents } from "../db/schema/index.js";
import { getAgent } from "../agents/registry.js";
import { badRequest, conflict } from "../plugins/errors.js";
import { getTaskQueue } from "../workers/queues.js";
import { requireDocumentAccess, requireMember } from "./access.js";
import { desc } from "drizzle-orm";

/** Minta agen menulis/merevisi dokumen Canvas (dijalankan worker). */
export async function askAgentOnCanvas(documentId: string, userId: string, body: AskAgentOnCanvasBody) {
  const doc = await requireDocumentAccess(documentId, userId);
  const agent = await getAgent(body.agent_id);
  if (!agent || agent.workspaceId !== doc.workspaceId) throw badRequest("Agen tidak ada di kantor ini");
  if (doc.lockedByAgentId) throw conflict("Dokumen sedang ditulis agen lain");
  await getTaskQueue().add("canvas_edit", {
    kind: "canvas_edit",
    documentId,
    agentId: agent.id,
    workspaceId: doc.workspaceId,
    instruction: body.instruction,
    requestedBy: userId,
  });
  return { queued: true };
}

/** Log run agen terbaru (debugging & perkiraan biaya). */
export async function listRuns(workspaceId: string, userId: string, limit = 50) {
  await requireMember(workspaceId, userId);
  return db
    .select({ run: agentRuns, agent_name: agents.name })
    .from(agentRuns)
    .innerJoin(agents, eq(agents.id, agentRuns.agentId))
    .where(eq(agents.workspaceId, workspaceId))
    .orderBy(desc(agentRuns.createdAt))
    .limit(limit);
}
