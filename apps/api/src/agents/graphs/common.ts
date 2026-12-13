import { desc, eq } from "drizzle-orm";
import { db } from "../../db/client.js";
import { messages } from "../../db/schema/index.js";
import type { AgentProfile, OfficeContext } from "../registry.js";

export async function loadRoomHistory(roomId: string, limit: number) {
  const rows = await db.select().from(messages).where(eq(messages.roomId, roomId)).orderBy(desc(messages.createdAt)).limit(limit);
  return rows.reverse();
}

export function nameMaps(office: OfficeContext) {
  return {
    users: new Map(office.members.map((m) => [m.userId, m.name])),
    agents: new Map<string, AgentProfile>(office.agents.map((a) => [a.id, a])),
  };
}

export function memberName(office: OfficeContext, userId: string | null | undefined): string {
  return office.members.find((m) => m.userId === userId)?.name ?? "Anggota tim";
}
