import type { AgentMode, AgentRoleKey } from "@avo/contracts";
import { env } from "../config/env.js";
import type { messages } from "../db/schema/index.js";
import type { ChatMessage } from "./llm/types.js";
import { prompts, renderTemplate } from "./prompts/index.js";
import type { AgentProfile, OfficeContext } from "./registry.js";

const ROLE_LABEL: Record<string, string> = { owner: "owner", admin: "admin", member: "member" };

export function formatMembers(office: OfficeContext): string {
  if (office.members.length === 0) return "- (belum ada anggota)";
  return office.members.map((m) => `- ${m.name} (${ROLE_LABEL[m.role] ?? m.role})`).join("\n");
}

export function approverNames(office: OfficeContext): string {
  const names = office.members.filter((m) => m.role === "owner" || m.role === "admin").map((m) => m.name);
  return names.length ? names.join(", ") : "owner kantor";
}

export function formatRoster(office: OfficeContext, self?: AgentProfile): string {
  return office.agents
    .filter((a) => a.id !== self?.id)
    .map((a) => `- ${a.name}: ${a.role}${a.roleKey ? ` [${a.roleKey}]` : ""}. Keahlian: ${a.skills.join(", ") || "-"}`)
    .join("\n");
}

export function formatDate(d = new Date()): string {
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "full", timeZone: env.TIMEZONE }).format(d);
}

export type PromptOptions = {
  mode: AgentMode;
  speakerName: string;
  memoryText: string;
  projectContext?: string | null;
  /** Protokol tambahan (meeting / task / moderator / canvas) yang sudah dirender. */
  protocol?: string;
};

/**
 * Susun system prompt: Base Prompt + Role Prompt (dari kolom agents.system_prompt)
 * + protokol mode, lalu isi variabel runtime.
 */
export function buildSystemPrompt(agent: AgentProfile, office: OfficeContext, opts: PromptOptions): string {
  const vars = {
    agent_name: agent.name,
    office_name: office.workspace.name,
    office_members: formatMembers(office),
    speaker_name: opts.speakerName,
    approver_names: approverNames(office),
    team_roster: formatRoster(office, agent),
    project_context: opts.projectContext || office.workspace.projectContext || "Belum ada ringkasan proyek.",
    agent_memory: opts.memoryText,
    mode: opts.mode,
    current_date: formatDate(),
  };
  const parts = [prompts.base(), agent.systemPrompt];
  if (opts.protocol) parts.push(opts.protocol);
  return renderTemplate(parts.join("\n\n"), vars);
}

export function renderProtocol(kind: "meeting" | "task" | "moderator" | "canvas", vars: Record<string, string | number>, office: OfficeContext): string {
  return renderTemplate(prompts[kind](), {
    office_members: office.members.map((m) => m.name).join(", ") || "-",
    approver_names: approverNames(office),
    ...vars,
  });
}

type MessageRow = typeof messages.$inferSelect;

/**
 * Ubah riwayat room jadi pesan chat. Pesan agen ini sendiri = assistant,
 * pesan orang/agen lain = user dengan awalan nama supaya model tahu siapa bicara.
 */
export function historyToMessages(
  rows: MessageRow[],
  self: AgentProfile,
  names: { users: Map<string, string>; agents: Map<string, AgentProfile> },
): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const m of rows) {
    if (!m.content.trim()) continue;
    if (m.senderType === "agent" && m.senderAgentId === self.id) {
      out.push({ role: "assistant", content: m.content });
    } else if (m.senderType === "agent") {
      const a = m.senderAgentId ? names.agents.get(m.senderAgentId) : undefined;
      out.push({ role: "user", content: `[${a ? `${a.name} (${a.role})` : "Agen"}]: ${m.content}` });
    } else if (m.senderType === "user") {
      const n = (m.senderUserId && names.users.get(m.senderUserId)) || "Anggota tim";
      out.push({ role: "user", content: `[${n}]: ${m.content}` });
    } else {
      out.push({ role: "user", content: `[Sistem]: ${m.content}` });
    }
  }
  // Beberapa provider menolak dua pesan berturut-turut dengan role sama: gabungkan.
  const merged: ChatMessage[] = [];
  for (const msg of out) {
    const prev = merged[merged.length - 1];
    if (prev && prev.role === msg.role && (msg.role === "user" || msg.role === "assistant")) {
      prev.content += `\n\n${msg.content}`;
    } else merged.push({ ...msg });
  }
  return merged;
}

export function roleKeyOf(agent: AgentProfile): AgentRoleKey | null {
  return agent.roleKey ?? null;
}
