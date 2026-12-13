import { describe, expect, it } from "vitest";
import { MeetingTurnOutput, TaskRunOutput } from "@avo/contracts";
import { chatJson, extractJson, JsonOutputError } from "../src/agents/llm/json.js";
import type { ChatRequest, ChatResult, LlmClient } from "../src/agents/llm/types.js";

function fakeLlm(replies: string[]): LlmClient & { calls: ChatRequest[] } {
  const calls: ChatRequest[] = [];
  return {
    calls,
    supportsEmbeddings: false,
    async chat(req): Promise<ChatResult> {
      calls.push(req);
      return { content: replies.shift() ?? "", toolCalls: [], usage: { inputTokens: 1, outputTokens: 1 }, model: "fake" };
    },
    async embed() {
      return [];
    },
  };
}

describe("extractJson", () => {
  it("membaca JSON di dalam code fence", () => {
    expect(extractJson('Ini dia:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
  it("membaca JSON yang diapit teks", () => {
    expect(extractJson('Oke {"type":"pass"} sip')).toEqual({ type: "pass" });
  });
  it("gagal jika tidak ada JSON", () => {
    expect(() => extractJson("tidak ada")).toThrow();
  });
});

describe("chatJson", () => {
  const req: ChatRequest = { model: "m", messages: [{ role: "system", content: "s" }] };

  it("mengulang sekali saat JSON tidak valid", async () => {
    const llm = fakeLlm(["bukan json", '{"type":"opinion","message":"halo"}']);
    const { data, results } = await chatJson(llm, req, MeetingTurnOutput);
    expect(data.message).toBe("halo");
    expect(data.proposed_tasks).toEqual([]);
    expect(results).toHaveLength(2);
    expect(llm.calls[1]!.messages.at(-1)!.content).toContain("tidak valid");
  });

  it("melempar error setelah dua kali gagal", async () => {
    const llm = fakeLlm(["x", '{"status":"selesai"}']);
    await expect(chatJson(llm, req, TaskRunOutput)).rejects.toBeInstanceOf(JsonOutputError);
  });

  it("menormalkan nilai longgar dari model", async () => {
    const llm = fakeLlm([
      JSON.stringify({
        type: "decision",
        message: "ok",
        confidence: "0.9",
        proposed_tasks: [{ title: "Buat API", assignee_role: "developer", priority: "HIGH", estimate: "XL" }],
      }),
    ]);
    const { data } = await chatJson(llm, req, MeetingTurnOutput);
    expect(data.confidence).toBe(0.9);
    expect(data.proposed_tasks[0]).toMatchObject({ priority: "high", estimate: "M", acceptance_criteria: [] });
  });
});
