import OpenAI from "openai";
import { env } from "../../config/env.js";
import { LlmError, type ChatRequest, type ChatResult, type LlmClient, type ToolCall } from "./types.js";

/**
 * Klien untuk 9router (atau gateway OpenAI-compatible lain). Model diisi dengan
 * nama combo 9router, misal "office-strong", sehingga fallback antar-provider
 * diurus oleh 9router.
 */
export class OpenAiCompatibleClient implements LlmClient {
  private readonly client: OpenAI;
  readonly supportsEmbeddings = Boolean(env.EMBEDDING_MODEL);

  constructor() {
    this.client = new OpenAI({
      baseURL: env.LLM_BASE_URL,
      apiKey: env.LLM_API_KEY || "9router-local",
      timeout: env.LLM_TIMEOUT_MS,
      maxRetries: env.LLM_MAX_RETRIES,
    });
  }

  async chat(req: ChatRequest, onDelta?: (delta: string) => void | Promise<void>): Promise<ChatResult> {
    try {
      const stream = await this.client.chat.completions.create(
        {
          model: req.model,
          messages: req.messages.map((m) => {
            if (m.role === "assistant" && m.tool_calls?.length) {
              return {
                role: "assistant" as const,
                content: m.content || null,
                tool_calls: m.tool_calls.map((tc) => ({
                  id: tc.id,
                  type: "function" as const,
                  function: { name: tc.name, arguments: tc.arguments },
                })),
              };
            }
            if (m.role === "assistant") return { role: "assistant" as const, content: m.content };
            return m;
          }),
          temperature: req.temperature,
          max_tokens: req.maxTokens ?? env.LLM_MAX_OUTPUT_TOKENS,
          stream: true,
          stream_options: { include_usage: true },
          ...(req.tools?.length
            ? {
                tools: req.tools.map((t) => ({
                  type: "function" as const,
                  function: { name: t.name, description: t.description, parameters: t.parameters },
                })),
              }
            : {}),
          ...(req.json && env.LLM_JSON_MODE ? { response_format: { type: "json_object" as const } } : {}),
        },
        { signal: req.signal },
      );

      let content = "";
      let model = req.model;
      let usage = { inputTokens: 0, outputTokens: 0 };
      const partialCalls = new Map<number, ToolCall>();

      for await (const chunk of stream) {
        if (chunk.model) model = chunk.model;
        if (chunk.usage) {
          usage = { inputTokens: chunk.usage.prompt_tokens ?? 0, outputTokens: chunk.usage.completion_tokens ?? 0 };
        }
        const delta = chunk.choices[0]?.delta;
        if (!delta) continue;
        if (delta.content) {
          content += delta.content;
          if (onDelta) await onDelta(delta.content);
        }
        for (const tc of delta.tool_calls ?? []) {
          const existing = partialCalls.get(tc.index) ?? { id: "", name: "", arguments: "" };
          if (tc.id) existing.id = tc.id;
          if (tc.function?.name) existing.name += tc.function.name;
          if (tc.function?.arguments) existing.arguments += tc.function.arguments;
          partialCalls.set(tc.index, existing);
        }
      }

      const toolCalls = [...partialCalls.values()].map((tc, i) => ({ ...tc, id: tc.id || `call_${i}` }));
      return { content, toolCalls, usage, model };
    } catch (err) {
      throw toLlmError(err);
    }
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (!env.EMBEDDING_MODEL) throw new LlmError("EMBEDDING_MODEL belum diisi", false);
    try {
      const res = await this.client.embeddings.create({
        model: env.EMBEDDING_MODEL,
        input: texts,
        dimensions: env.EMBEDDING_DIMENSIONS,
      });
      return res.data.map((d) => d.embedding);
    } catch (err) {
      throw toLlmError(err);
    }
  }
}

function toLlmError(err: unknown): LlmError {
  if (err instanceof LlmError) return err;
  if (err instanceof OpenAI.APIError) {
    const status = err.status ?? 0;
    const retryable = status === 429 || status >= 500 || status === 0;
    return new LlmError(`Gateway LLM error ${status}: ${err.message}`, retryable);
  }
  const msg = err instanceof Error ? err.message : String(err);
  return new LlmError(`Gagal menghubungi gateway LLM: ${msg}`, true);
}
