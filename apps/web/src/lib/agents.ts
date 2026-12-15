import type { Agent, AgentStatus } from "./types";

/** Tampilan tiap peran di kantor: posisi meja (x, z) mengikuti mockup, warna baju, dan label singkat. */
export const ROLE_LOOK: Record<string, { short: string; pos: [number, number]; seat: [number, number]; shirt: string; pants: string; skin: string; hair: string }> = {
  pm: { short: "PM", pos: [-11, -4], seat: [13.2, -3], shirt: "#f97316", pants: "#334155", skin: "#ffd25c", hair: "#3b2416" },
  developer: { short: "Developer", pos: [-6, -4], seat: [9, -4.9], shirt: "#2563eb", pants: "#1e293b", skin: "#f2c58f", hair: "#111827" },
  content: { short: "Konten", pos: [-1, -4], seat: [11, -4.9], shirt: "#db2777", pants: "#3f3f46", skin: "#e8b48a", hair: "#5b2a12" },
  designer: { short: "UI/UX", pos: [-8.5, 3], seat: [9, -1.1], shirt: "#7c3aed", pants: "#27272a", skin: "#c98d5e", hair: "#1c1917" },
  analyst: { short: "Data", pos: [-3.5, 3], seat: [11, -1.1], shirt: "#0d9488", pants: "#1f2937", skin: "#f0bf86", hair: "#292524" },
};
const EXTRA_DESKS: [number, number][] = [[1.5, 3], [-11, 3], [-13, -0.5]];
const EXTRA_SEATS: [number, number][] = [[7, -3], [13.2, -1.5], [13.2, -4.5]];

export function agentLook(agent: Agent, index: number) {
  const base = agent.roleKey ? ROLE_LOOK[agent.roleKey] : undefined;
  const k = Math.max(0, index - 5) % EXTRA_DESKS.length;
  return {
    short: base?.short ?? agent.role,
    pos: base?.pos ?? EXTRA_DESKS[k]!,
    seat: base?.seat ?? EXTRA_SEATS[k]!,
    shirt: base?.shirt ?? agent.avatarConfig.color ?? "#64748b",
    pants: base?.pants ?? "#1f2937",
    skin: base?.skin ?? "#f0bf86",
    hair: base?.hair ?? "#292524",
  };
}

export function agentColor(agent: Agent | undefined): string {
  if (!agent) return "#64748b";
  return (agent.roleKey && ROLE_LOOK[agent.roleKey]?.shirt) || agent.avatarConfig.color || "#64748b";
}

export const STATUS_LABEL: Record<AgentStatus, string> = {
  idle: "Santai",
  thinking: "Berpikir…",
  working: "Bekerja",
  in_meeting: "Rapat",
  offline: "Offline",
};

export const STATUS_CLASS: Record<AgentStatus, string> = {
  idle: "bg-slate-500",
  thinking: "bg-violet-600",
  working: "bg-blue-600",
  in_meeting: "bg-orange-700",
  offline: "bg-slate-400",
};

export function statusText(agent: Agent): string {
  if (agent.currentActivity && agent.status !== "idle") return agent.currentActivity;
  return STATUS_LABEL[agent.status];
}
