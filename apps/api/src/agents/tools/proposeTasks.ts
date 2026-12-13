import { z } from "zod";
import { ProposedTask } from "@avo/contracts";
import { createProposedTasks } from "../../services/tasks.js";
import type { AgentTool } from "./types.js";

const schema = z.object({ tasks: z.array(ProposedTask).min(1).max(10) });

export const proposeTasksTool: AgentTool<typeof schema> = {
  name: "propose_tasks",
  description:
    "Usulkan paket tugas ke Kanban. Semua tugas berstatus menunggu persetujuan approver dan BELUM dikerjakan sampai disetujui.",
  schema,
  roles: ["pm"],
  async run(args, ctx) {
    const created = await createProposedTasks({
      workspaceId: ctx.agent.workspaceId,
      proposedByAgentId: ctx.agent.id,
      proposals: args.tasks,
      sourceRoomId: ctx.roomId,
    });
    const lines = created.map((t) => `- ${t.title}`).join("\n");
    return `${created.length} tugas usulan masuk Kanban dan menunggu persetujuan:\n${lines}`;
  },
};
