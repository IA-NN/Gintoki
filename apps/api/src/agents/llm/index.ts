import { env } from "../../config/env.js";
import { MockLlmClient } from "./mock-client.js";
import { OpenAiCompatibleClient } from "./openai-client.js";
import type { LlmClient } from "./types.js";

let client: LlmClient | null = null;

export function getLlm(): LlmClient {
  client ??= env.LLM_PROVIDER === "mock" ? new MockLlmClient() : new OpenAiCompatibleClient();
  return client;
}

/** Hanya untuk test. */
export function setLlm(c: LlmClient | null): void {
  client = c;
}

export * from "./types.js";
