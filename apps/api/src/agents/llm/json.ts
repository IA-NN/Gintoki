import type { z } from "zod";
import type { ChatMessage, ChatRequest, ChatResult, LlmClient } from "./types.js";

/** Ambil objek JSON dari teks model (membuang ```json fence atau teks di sekitarnya). */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const candidate = (fenced?.[1] ?? text).trim();
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(candidate.slice(start, end + 1));
    throw new Error("Tidak ada objek JSON di jawaban model");
  }
}

export class JsonOutputError extends Error {}

/**
 * Panggil model yang wajib membalas JSON, validasi dengan zod, dan ulangi sekali
 * jika gagal (sesuai catatan implementasi di dokumen System Prompt).
 */
export async function chatJson<S extends z.ZodType>(
  llm: LlmClient,
  req: ChatRequest,
  schema: S,
): Promise<{ data: z.infer<S>; results: ChatResult[] }> {
  const results: ChatResult[] = [];
  let messages: ChatMessage[] = req.messages;
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await llm.chat({ ...req, messages, json: true });
    results.push(res);
    try {
      const parsed = schema.safeParse(extractJson(res.content));
      if (parsed.success) return { data: parsed.data, results };
      lastError = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    } catch (err) {
      lastError = (err as Error).message;
    }
    messages = [
      ...req.messages,
      { role: "assistant", content: res.content },
      {
        role: "user",
        content: `Format jawabanmu tidak valid (${lastError}). Kirim ulang HANYA JSON valid sesuai skema, tanpa teks lain.`,
      },
    ];
  }
  throw new JsonOutputError(`Model gagal mengembalikan JSON valid: ${lastError}`);
}

export function sumUsage(results: ChatResult[]) {
  return results.reduce(
    (acc, r) => ({
      inputTokens: acc.inputTokens + r.usage.inputTokens,
      outputTokens: acc.outputTokens + r.usage.outputTokens,
    }),
    { inputTokens: 0, outputTokens: 0 },
  );
}
