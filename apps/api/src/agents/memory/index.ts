import { and, desc, eq, sql as dsql } from "drizzle-orm";
import { db } from "../../db/client.js";
import { agentMemories } from "../../db/schema/index.js";
import { logger } from "../../config/logger.js";
import { getLlm } from "../llm/index.js";

export type MemoryHit = { id: string; content: string; memoryType: string; importance: number };

/**
 * Cari memori agen yang paling relevan. Jika model embedding tersedia, pakai
 * pgvector (fungsi match_agent_memories). Jika belum (EMBEDDING_MODEL kosong,
 * ASUMSI saat ini), ambil memori berdasarkan kepentingan lalu waktu.
 */
export async function searchMemories(agentId: string, query: string, k: number): Promise<MemoryHit[]> {
  const llm = getLlm();
  let hits: MemoryHit[] = [];
  if (llm.supportsEmbeddings && query.trim()) {
    try {
      const [vec] = await llm.embed([query]);
      const rows = await db.execute<{ id: string; content: string; memory_type: string; importance: number }>(
        dsql`select id, content, memory_type, importance
             from public.match_agent_memories(${agentId}::uuid, ${JSON.stringify(vec)}::vector, ${k})`,
      );
      hits = rows.map((r) => ({ id: r.id, content: r.content, memoryType: r.memory_type, importance: r.importance }));
    } catch (err) {
      logger.warn({ err }, "Pencarian memori vektor gagal, pakai fallback");
    }
  }
  if (hits.length === 0) {
    const rows = await db
      .select()
      .from(agentMemories)
      .where(eq(agentMemories.agentId, agentId))
      .orderBy(desc(agentMemories.importance), desc(agentMemories.createdAt))
      .limit(k);
    hits = rows.map((r) => ({ id: r.id, content: r.content, memoryType: r.memoryType, importance: r.importance }));
  }
  if (hits.length) {
    await db
      .update(agentMemories)
      .set({ lastAccessedAt: new Date() })
      .where(and(eq(agentMemories.agentId, agentId), dsql`${agentMemories.id} in ${hits.map((h) => h.id)}`));
  }
  return hits;
}

export async function saveMemory(input: {
  agentId: string;
  workspaceId: string;
  content: string;
  memoryType?: "fact" | "preference" | "summary" | "skill_note";
  importance?: number;
  sourceRoomId?: string | null;
  sourceTaskId?: string | null;
}): Promise<void> {
  const llm = getLlm();
  let embedding: number[] | null = null;
  if (llm.supportsEmbeddings) {
    try {
      [embedding = null] = (await llm.embed([input.content])) as [number[]?];
    } catch (err) {
      logger.warn({ err }, "Embedding memori gagal, disimpan tanpa vektor");
    }
  }
  await db.insert(agentMemories).values({
    agentId: input.agentId,
    workspaceId: input.workspaceId,
    content: input.content.slice(0, 4000),
    memoryType: input.memoryType ?? "summary",
    importance: input.importance ?? 3,
    sourceRoomId: input.sourceRoomId ?? null,
    sourceTaskId: input.sourceTaskId ?? null,
    embedding,
  });
}

export function formatMemories(hits: MemoryHit[]): string {
  if (hits.length === 0) return "Belum ada memori.";
  return hits.map((h) => `- (${h.memoryType}) ${h.content}`).join("\n");
}
