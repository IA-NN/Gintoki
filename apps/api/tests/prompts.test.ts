import { describe, expect, it } from "vitest";
import { buildSystemPrompt, historyToMessages, renderProtocol } from "../src/agents/context.js";
import { DEFAULT_AGENTS, defaultSystemPrompt } from "../src/agents/defaults.js";
import type { AgentProfile, OfficeContext } from "../src/agents/registry.js";

const agents: AgentProfile[] = DEFAULT_AGENTS.map((a, i) => ({
  id: `agent-${i}`,
  workspaceId: "ws",
  name: a.name,
  role: a.role,
  roleKey: a.roleKey,
  systemPrompt: defaultSystemPrompt(a.roleKey),
  model: a.model,
  temperature: a.temperature,
  skills: a.skills,
  status: "idle",
  currentActivity: null,
  deskPosition: a.deskPosition,
  avatarConfig: {},
  isActive: true,
  createdAt: new Date(),
  updatedAt: new Date(),
}));

const office: OfficeContext = {
  workspace: { id: "ws", ownerId: "u1", name: "Kantor Gintoki", layout: {}, projectContext: "Aplikasi AI Virtual Office", createdAt: new Date() },
  members: [
    { userId: "u1", name: "Ilham", role: "owner" },
    { userId: "u2", name: "Rina", role: "member" },
  ],
  agents,
};

describe("buildSystemPrompt", () => {
  for (const agent of agents) {
    it(`mengisi semua variabel untuk ${agent.name}`, () => {
      const prompt = buildSystemPrompt(agent, office, {
        mode: "meeting",
        speakerName: "Ilham",
        memoryText: "- fakta",
        protocol: renderProtocol("meeting", {}, office),
      });
      expect(prompt).not.toMatch(/\{\{[a-z_]+\}\}/);
      expect(prompt).toContain(`Kamu adalah ${agent.name}`);
      expect(prompt).toContain("Yang berhak menyetujui tugas: Ilham");
      expect(prompt).toContain("# PROTOKOL MEETING ROOM");
      // Roster tidak memuat agen itu sendiri.
      expect(prompt).not.toContain(`- ${agent.name}:`);
    });
  }

  it("protokol tugas memuat kartu", () => {
    const text = renderProtocol("task", { task: "Judul: Buat API" }, office);
    expect(text).toContain("Judul: Buat API");
    expect(text).not.toMatch(/\{\{[a-z_]+\}\}/);
  });
});

describe("historyToMessages", () => {
  it("memberi label nama dan menggabungkan role yang sama", () => {
    const self = agents[1]!;
    const base = { roomId: "r", contentType: "text" as const, replyToId: null, runId: null, metadata: {}, isStreaming: false, createdAt: new Date() };
    const out = historyToMessages(
      [
        { ...base, id: "1", senderType: "user", senderUserId: "u1", senderAgentId: null, content: "Halo" },
        { ...base, id: "2", senderType: "agent", senderUserId: null, senderAgentId: agents[0]!.id, content: "Aku setuju" },
        { ...base, id: "3", senderType: "agent", senderUserId: null, senderAgentId: self.id, content: "Oke" },
      ],
      self,
      { users: new Map([["u1", "Ilham"]]), agents: new Map(agents.map((a) => [a.id, a])) },
    );
    expect(out).toHaveLength(2);
    expect(out[0]!.content).toContain("[Ilham]: Halo");
    expect(out[0]!.content).toContain("[Nadia (Project Manager)]: Aku setuju");
    expect(out[1]).toEqual({ role: "assistant", content: "Oke" });
  });
});
