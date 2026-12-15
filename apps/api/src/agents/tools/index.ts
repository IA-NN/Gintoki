import { z } from "zod";
import type { ToolDefinition } from "../llm/types.js";
import { askAgentTool } from "./askAgent.js";
import { proposeTasksTool } from "./proposeTasks.js";
import { searchMemoryTool } from "./searchMemory.js";
import type { AgentTool, ToolContext } from "./types.js";
import { writeCanvasTool } from "./writeCanvas.js";

export type { ToolContext } from "./types.js";

const ALL_TOOLS: AgentTool[] = [searchMemoryTool, writeCanvasTool, proposeTasksTool, askAgentTool] as AgentTool[];

export function toolsForAgent(roleKey: string | null): AgentTool[] {
  return ALL_TOOLS.filter((t) => !t.roles || (roleKey !== null && t.roles.includes(roleKey)));
}

export function toToolDefinitions(tools: AgentTool[]): ToolDefinition[] {
  return tools.map((t) => {
    const { $schema: _ignored, ...parameters } = z.toJSONSchema(t.schema) as Record<string, unknown>;
    return { name: t.name, description: t.description, parameters };
  });
}

/** Jalankan satu panggilan tool. Error dikembalikan sebagai teks supaya model bisa memperbaiki. */
export async function runTool(tools: AgentTool[], name: string, rawArgs: string, ctx: ToolContext): Promise<string> {
  const tool = tools.find((t) => t.name === name);
  if (!tool) return `Tool ${name} tidak tersedia.`;
  let args: unknown;
  try {
    args = rawArgs ? JSON.parse(rawArgs) : {};
  } catch {
    return "Argumen tool bukan JSON valid.";
  }
  const parsed = tool.schema.safeParse(args);
  if (!parsed.success) {
    return `Argumen tidak valid: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`;
  }
  try {
    return await tool.run(parsed.data, ctx);
  } catch (err) {
    return `Tool gagal: ${(err as Error).message}`;
  }
}
