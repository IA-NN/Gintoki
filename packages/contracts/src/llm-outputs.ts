import { z } from "zod";
import { AgentRoleKey } from "./enums.js";

/**
 * Skema JSON yang dikembalikan agen (lihat dokumen System Prompt).
 * Model di combo 9router belum tentu mendukung structured output, jadi backend
 * memvalidasi dengan skema ini dan mengulang panggilan sekali jika gagal.
 */

const PriorityLoose = z
  .string()
  .transform((v) => v.toLowerCase())
  .pipe(z.enum(["low", "medium", "high", "urgent"]))
  .catch("medium");

export const ProposedTask = z.object({
  title: z.string().min(1).max(200),
  description: z.string().default(""),
  assignee_role: AgentRoleKey,
  priority: PriorityLoose.default("medium"),
  estimate: z.enum(["S", "M", "L"]).catch("M").default("M"),
  acceptance_criteria: z.array(z.string()).default([]),
  depends_on: z.array(z.string()).default([]),
});
export type ProposedTask = z.infer<typeof ProposedTask>;

export const MeetingTurnType = z.enum(["opinion", "question", "proposal", "objection", "decision", "pass"]);

export const MeetingTurnOutput = z.object({
  type: MeetingTurnType,
  message: z.string().default(""),
  handoff_to: z.string().nullable().default(null),
  confidence: z.coerce.number().min(0).max(1).catch(0.5).default(0.5),
  proposed_tasks: z.array(ProposedTask).default([]),
});
export type MeetingTurnOutput = z.infer<typeof MeetingTurnOutput>;

export const TaskRunOutput = z.object({
  status: z.enum(["in_progress", "review", "blocked"]),
  result: z.string().default(""),
  canvas_output: z
    .object({
      title: z.string().min(1),
      content: z.string(),
      type: z.enum(["doc", "code", "report"]).default("doc"),
    })
    .nullable()
    .default(null),
  criteria_check: z
    .array(z.object({ criterion: z.string(), met: z.boolean(), note: z.string().optional().default("") }))
    .default([]),
  blocker: z.string().nullable().default(null),
  subtasks: z
    .array(
      z.object({
        title: z.string().min(1),
        assignee_role: AgentRoleKey,
        description: z.string().default(""),
      }),
    )
    .default([]),
});
export type TaskRunOutput = z.infer<typeof TaskRunOutput>;

/** Output moderator (PM) saat memilih pembicara berikutnya di Meeting Room. */
export const ModeratorPick = z.object({
  next_speaker: z.string().nullable(),
  reason: z.string().default(""),
  should_conclude: z.boolean().default(false),
});
export type ModeratorPick = z.infer<typeof ModeratorPick>;
