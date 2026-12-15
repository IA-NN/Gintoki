import type { AgentRoleKey } from "@avo/contracts";
import type { DeskPosition } from "../db/schema/agents.js";
import { prompts } from "./prompts/index.js";

export type DefaultAgent = {
  roleKey: AgentRoleKey;
  name: string;
  role: string;
  model: string;
  temperature: number;
  skills: string[];
  deskPosition: DeskPosition;
  avatarConfig: Record<string, unknown>;
};

/**
 * Lima agen bawaan. Nama hanya placeholder. Combo 9router "office-strong" dan
 * "office-fast" adalah ASUMSI: buat combo dengan nama ini di dashboard 9router,
 * atau ubah kolom agents.model lewat PATCH /agents/:id.
 * Posisi meja mengikuti mockup: lima meja di sisi kiri, Meeting Room di kanan.
 */
export const DEFAULT_AGENTS: DefaultAgent[] = [
  {
    roleKey: "pm",
    name: "Nadia",
    role: "Project Manager",
    model: "office-strong",
    temperature: 0.4,
    skills: ["Perencanaan sprint", "MoSCoW", "User story", "Estimasi", "Manajemen risiko", "PRD"],
    deskPosition: { x: -8, y: 0, z: -6, rotation: 0 },
    avatarConfig: { color: "#6366f1", accessory: "clipboard" },
  },
  {
    roleKey: "developer",
    name: "Raka",
    role: "Senior Full-Stack Developer",
    model: "office-strong",
    temperature: 0.2,
    skills: ["TypeScript", "Next.js", "Node.js", "FastAPI", "PostgreSQL", "Integrasi LLM"],
    deskPosition: { x: -8, y: 0, z: -2, rotation: 0 },
    avatarConfig: { color: "#10b981", accessory: "headphones" },
  },
  {
    roleKey: "content",
    name: "Sari",
    role: "Content Strategist",
    model: "office-fast",
    temperature: 0.8,
    skills: ["Copywriting", "SEO", "Brand voice", "Content plan", "Microcopy"],
    deskPosition: { x: -8, y: 0, z: 2, rotation: 0 },
    avatarConfig: { color: "#f59e0b", accessory: "notebook" },
  },
  {
    roleKey: "designer",
    name: "Dimas",
    role: "UI/UX Designer",
    model: "office-fast",
    temperature: 0.6,
    skills: ["User flow", "Wireframe", "Design token", "Tailwind", "Aksesibilitas"],
    deskPosition: { x: -8, y: 0, z: 6, rotation: 0 },
    avatarConfig: { color: "#ec4899", accessory: "beret" },
  },
  {
    roleKey: "analyst",
    name: "Bima",
    role: "Data Analyst",
    model: "office-strong",
    temperature: 0.2,
    skills: ["SQL", "Python pandas", "Statistik", "A/B test", "Visualisasi data"],
    deskPosition: { x: -4, y: 0, z: 8, rotation: 90 },
    avatarConfig: { color: "#0ea5e9", accessory: "glasses" },
  },
];

export function defaultSystemPrompt(roleKey: AgentRoleKey): string {
  return prompts.role(roleKey);
}
