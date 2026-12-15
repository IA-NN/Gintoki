import { z } from "zod";
import { buildSystemPrompt } from "../context.js";
import { getLlm } from "../llm/index.js";
import { finishRun, startRun } from "../runtime.js";
import type { AgentTool } from "./types.js";

const schema = z.object({
  agent_name: z.string().describe("Nama rekan AI yang ditanya"),
  question: z.string().min(1).describe("Pertanyaan singkat dan spesifik"),
});

export const askAgentTool: AgentTool<typeof schema> = {
  name: "ask_agent",
  description: "Tanya satu rekan AI lain untuk masukan singkat dari sudut pandang perannya.",
  schema,
  async run(args, ctx) {
    const target = ctx.office.agents.find((a) => a.name.toLowerCase() === args.agent_name.trim().toLowerCase());
    if (!target) return `Tidak ada rekan bernama ${args.agent_name}.`;
    if (target.id === ctx.agent.id) return "Kamu tidak perlu bertanya ke dirimu sendiri.";
    const { runId, startedAt } = await startRun({ agent: target, trigger: "direct_chat", roomId: ctx.roomId });
    try {
      const system = buildSystemPrompt(target, ctx.office, {
        mode: "direct_chat",
        speakerName: ctx.agent.name,
        memoryText: "Belum ada memori.",
      });
      const res = await getLlm().chat({
        model: target.model,
        temperature: target.temperature,
        maxTokens: 600,
        messages: [
          { role: "system", content: system },
          { role: "user", content: `[${ctx.agent.name} (${ctx.agent.role})]: ${args.question}\n\nJawab singkat, maks 120 kata.` },
        ],
      });
      await finishRun(runId, startedAt, { ok: true, usage: res.usage, model: res.model });
      return `${target.name}: ${res.content}`;
    } catch (err) {
      await finishRun(runId, startedAt, { ok: false, error: (err as Error).message });
      return `Gagal bertanya ke ${target.name}: ${(err as Error).message}`;
    }
  },
};
