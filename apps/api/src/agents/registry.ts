import { and, asc, eq, inArray } from "drizzle-orm";
import type { AgentRoleKey } from "@avo/contracts";
import { db } from "../db/client.js";
import { agents, profiles, workspaceMembers, workspaces } from "../db/schema/index.js";

export type AgentProfile = typeof agents.$inferSelect;

/** Profil agen dimuat dari DB setiap run, jadi perubahan prompt/model langsung berlaku. */
export async function getAgent(agentId: string): Promise<AgentProfile | undefined> {
  const [a] = await db.select().from(agents).where(eq(agents.id, agentId));
  return a;
}

export async function listAgents(workspaceId: string, activeOnly = true): Promise<AgentProfile[]> {
  const where = activeOnly
    ? and(eq(agents.workspaceId, workspaceId), eq(agents.isActive, true))
    : eq(agents.workspaceId, workspaceId);
  return db.select().from(agents).where(where).orderBy(asc(agents.createdAt));
}

export async function getAgentsByIds(ids: string[]): Promise<AgentProfile[]> {
  if (ids.length === 0) return [];
  return db.select().from(agents).where(inArray(agents.id, ids));
}

export async function findAgentByRole(workspaceId: string, roleKey: AgentRoleKey): Promise<AgentProfile | undefined> {
  const [a] = await db
    .select()
    .from(agents)
    .where(and(eq(agents.workspaceId, workspaceId), eq(agents.roleKey, roleKey), eq(agents.isActive, true)))
    .limit(1);
  return a;
}

export type OfficeContext = {
  workspace: typeof workspaces.$inferSelect;
  members: { userId: string; name: string; role: string }[];
  agents: AgentProfile[];
};

export async function loadOfficeContext(workspaceId: string): Promise<OfficeContext> {
  const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
  if (!workspace) throw new Error(`Workspace ${workspaceId} tidak ada`);
  const members = await db
    .select({ userId: workspaceMembers.userId, name: profiles.displayName, role: workspaceMembers.role })
    .from(workspaceMembers)
    .innerJoin(profiles, eq(profiles.id, workspaceMembers.userId))
    .where(eq(workspaceMembers.workspaceId, workspaceId));
  return { workspace, members, agents: await listAgents(workspaceId) };
}
