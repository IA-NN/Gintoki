import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Server palsu yang meniru endpoint streaming OpenAI-compatible milik 9router. */
let server: Server;
let lastBody: any;

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      lastBody = JSON.parse(raw);
      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (obj: unknown) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
      const base = { id: "x", object: "chat.completion.chunk", created: 0, model: "claude-via-9router" };
      if (lastBody.tools) {
        send({ ...base, choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "search_memory", arguments: '{"que' } }] } }] });
        send({ ...base, choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: 'ry":"api"}' } }] } }] });
      } else {
        send({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "Halo " } }] });
        send({ ...base, choices: [{ index: 0, delta: { content: "Ilham" } }] });
      }
      send({ ...base, choices: [], usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 } });
      res.write("data: [DONE]\n\n");
      res.end();
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  process.env.LLM_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  process.env.LLM_PROVIDER = "openai";
});

afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("OpenAiCompatibleClient", () => {
  it("men-stream teks dan menghitung token", async () => {
    const { OpenAiCompatibleClient } = await import("../src/agents/llm/openai-client.js");
    const client = new OpenAiCompatibleClient();
    const deltas: string[] = [];
    const res = await client.chat({ model: "office-strong", messages: [{ role: "user", content: "hai" }] }, (d) => void deltas.push(d));
    expect(deltas.join("")).toBe("Halo Ilham");
    expect(res.content).toBe("Halo Ilham");
    expect(res.usage).toEqual({ inputTokens: 12, outputTokens: 3 });
    expect(res.model).toBe("claude-via-9router");
    expect(lastBody.model).toBe("office-strong");
    expect(lastBody.stream).toBe(true);
  });

  it("menyusun tool call yang dikirim bertahap", async () => {
    const { OpenAiCompatibleClient } = await import("../src/agents/llm/openai-client.js");
    const client = new OpenAiCompatibleClient();
    const res = await client.chat({
      model: "office-strong",
      messages: [{ role: "user", content: "cari" }],
      tools: [{ name: "search_memory", description: "x", parameters: { type: "object", properties: {} } }],
    });
    expect(res.toolCalls).toEqual([{ id: "call_1", name: "search_memory", arguments: '{"query":"api"}' }]);
    expect(lastBody.tools[0].function.name).toBe("search_memory");
  });
});
