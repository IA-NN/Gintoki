import { z } from "zod";
import { formatMemories, searchMemories } from "../memory/index.js";
import type { AgentTool } from "./types.js";

const schema = z.object({ query: z.string().min(1).describe("Apa yang ingin diingat") });

export const searchMemoryTool: AgentTool<typeof schema> = {
  name: "search_memory",
  description: "Cari fakta, keputusan rapat, atau hasil tugas yang pernah kamu simpan di kantor ini.",
  schema,
  async run(args, ctx) {
    return formatMemories(await searchMemories(ctx.agent.id, args.query, 5));
  },
};
