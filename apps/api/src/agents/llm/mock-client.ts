import type { ChatRequest, ChatResult, LlmClient } from "./types.js";

/**
 * LLM palsu untuk development dan test (LLM_PROVIDER=mock). Jawabannya
 * deterministik dan selalu sesuai skema JSON, jadi seluruh alur (chat, rapat,
 * Kanban, Canvas) bisa dicoba tanpa 9router.
 */
export class MockLlmClient implements LlmClient {
  readonly supportsEmbeddings = true;

  async chat(req: ChatRequest, onDelta?: (delta: string) => void | Promise<void>): Promise<ChatResult> {
    const system = req.messages.find((m) => m.role === "system")?.content ?? "";
    const lastUser = [...req.messages].reverse().find((m) => m.role === "user")?.content ?? "";
    const agentName = /Kamu adalah ([^,]+),/.exec(system)?.[1] ?? "Agen";
    const isPm = system.includes("# PERAN: Project Manager");

    let content: string;
    if (system.includes("# TUGAS MODERATOR")) {
      const candidates = (/KANDIDAT: (.*)/.exec(system)?.[1] ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s && s !== "-");
      content = JSON.stringify({
        next_speaker: candidates[0] ?? null,
        reason: candidates[0] ? "Perlu sudut pandang dari peran ini" : "Semua sudah bicara",
        should_conclude: candidates.length === 0,
      });
    } else if (system.includes("# PROTOKOL MEETING ROOM")) {
      const closing = lastUser.includes("[TUTUP RAPAT]");
      content = JSON.stringify(
        isPm && closing
          ? {
              type: "decision",
              message: `Oke tim, aku rangkum ya. Keputusan: kita lanjut dengan usulan yang dibahas. (${agentName}, mock)`,
              handoff_to: null,
              confidence: 0.8,
              proposed_tasks: [
                {
                  title: "Susun draf spesifikasi fitur",
                  description: "Berdasarkan hasil rapat",
                  assignee_role: "developer",
                  priority: "high",
                  estimate: "M",
                  acceptance_criteria: ["Spesifikasi mencakup API dan skema data"],
                  depends_on: [],
                },
              ],
            }
          : {
              type: "opinion",
              message: `Dari sisi aku (${agentName}), ini masukan singkat untuk topik ini. (mock)`,
              handoff_to: null,
              confidence: 0.7,
              proposed_tasks: [],
            },
      );
    } else if (system.includes("# PROTOKOL KANBAN")) {
      content = JSON.stringify({
        status: "review",
        result: `Tugas selesai dikerjakan oleh ${agentName} (mock).`,
        canvas_output: { title: "Hasil tugas (mock)", content: "# Hasil\n\nIni hasil kerja contoh.", type: "doc" },
        criteria_check: [],
        blocker: null,
        subtasks: [],
      });
    } else if (system.includes("# INSTRUKSI CANVAS")) {
      content = `# Dokumen\n\nDitulis ulang oleh ${agentName} (mock) sesuai instruksi: ${lastUser.slice(0, 200)}`;
    } else if (req.tools?.some((t) => t.name === "propose_tasks") && /rencana|usul/i.test(lastUser) && !req.messages.some((m) => m.role === "tool")) {
      return {
        content: "",
        toolCalls: [
          {
            id: "mock_call_1",
            name: "propose_tasks",
            arguments: JSON.stringify({
              tasks: [
                {
                  title: "Buat wireframe halaman utama",
                  description: "Usulan dari chat (mock)",
                  assignee_role: "designer",
                  priority: "medium",
                  estimate: "S",
                  acceptance_criteria: ["Wireframe mencakup desktop dan mobile"],
                },
              ],
            }),
          },
        ],
        usage: { inputTokens: 100, outputTokens: 20 },
        model: req.model,
      };
    } else {
      content = `Halo! Aku ${agentName}. Kamu bilang: "${lastUser.replace(/^\[[^\]]+\]:\s*/, "").slice(0, 120)}". Ini jawaban contoh dari mode mock.`;
    }

    if (onDelta && !req.json) {
      for (const piece of content.match(/\S+\s*/g) ?? []) {
        await onDelta(piece);
        await new Promise((r) => setTimeout(r, 5));
      }
    }
    return {
      content,
      toolCalls: [],
      usage: { inputTokens: Math.ceil(system.length / 4), outputTokens: Math.ceil(content.length / 4) },
      model: `mock:${req.model}`,
    };
  }

  async embed(texts: string[]): Promise<number[][]> {
    // Vektor deterministik sederhana (bag of chars) supaya pencarian memori tetap bisa diuji.
    return texts.map((t) => {
      const v = new Array<number>(1536).fill(0);
      for (let i = 0; i < t.length; i++) v[t.charCodeAt(i) % 1536]! += 1;
      const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
      return v.map((x) => x / norm);
    });
  }
}
