import type { z } from "zod";
import type { OfficeContext, AgentProfile } from "../registry.js";

export type ToolContext = {
  agent: AgentProfile;
  office: OfficeContext;
  roomId: string | null;
  speakerUserId: string | null;
  speakerName: string;
};

export type AgentTool<S extends z.ZodType = z.ZodType> = {
  name: string;
  description: string;
  schema: S;
  /** Hanya agen dengan peran ini yang mendapat tool (kosong = semua). */
  roles?: string[];
  run(args: z.infer<S>, ctx: ToolContext): Promise<string>;
};
