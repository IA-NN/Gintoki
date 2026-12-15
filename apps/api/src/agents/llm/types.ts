export type ToolCall = { id: string; name: string; arguments: string };

export type ChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; tool_calls?: ToolCall[] }
  | { role: "tool"; content: string; tool_call_id: string };

export type ToolDefinition = {
  name: string;
  description: string;
  /** JSON Schema untuk argumen tool. */
  parameters: Record<string, unknown>;
};

export type ChatRequest = {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  tools?: ToolDefinition[];
  /** Minta model membalas JSON (response_format json_object) jika LLM_JSON_MODE aktif. */
  json?: boolean;
  signal?: AbortSignal;
};

export type ChatResult = {
  content: string;
  toolCalls: ToolCall[];
  usage: { inputTokens: number; outputTokens: number };
  model: string;
};

export interface LlmClient {
  /** Memanggil model. onDelta dipanggil untuk setiap potongan teks yang di-stream. */
  chat(req: ChatRequest, onDelta?: (delta: string) => void | Promise<void>): Promise<ChatResult>;
  /** Embedding teks. Melempar error jika model embedding belum dikonfigurasi. */
  embed(texts: string[]): Promise<number[][]>;
  readonly supportsEmbeddings: boolean;
}

export class LlmError extends Error {
  constructor(
    message: string,
    public readonly retryable: boolean,
  ) {
    super(message);
  }
}
