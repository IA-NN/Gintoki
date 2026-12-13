import { and, asc, eq } from "drizzle-orm";
import type { AddMemberBody, CreateWorkspaceBody, UpdateAgentBody } from "@avo/contracts";
import { db } from "../db/client.js";
import { agents, profiles, workspaceMembers, workspaces } from "../db/schema/index.js";
import { DEFAULT_AGENTS, defaultSystemPrompt } from "../agents/defaults.js";
import { conflict, notFound, badRequest } from "../plugins/errors.js";
import { publish } from "../realtime/publisher.js";
import { requireApprover, requireMember } from "./access.js";

export async function getMe(userId: string) {
  const [profile] = await db.select().from(profiles).where(eq(profiles.id, userId));
  const memberships = await db
    .select({ id: workspaces.id, name: workspaces.name, role: workspaceMembers.role })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(eq(workspaceMembers.userId, userId));
  return { profile: profile ?? null, workspaces: memberships };
}

/** Buat kantor baru. Trigger DB menjadikan pembuat sebagai owner; lima agen bawaan ikut dibuat. */
export async function createWorkspace(userId: string, body: CreateWorkspaceBody) {
  const [profile] = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, userId));
  if (!profile) throw badRequest("Profil belum ada. Pastikan user sudah terdaftar di Supabase Auth.");
  return db.transaction(async (tx) => {
    const [ws] = await tx.insert(workspaces).values({ ownerId: userId, name: body.name }).returning();
    if (body.seed_agents) {
      await tx.insert(agents).values(
        DEFAULT_AGENTS.map((a) => ({
          workspaceId: ws!.id,
          name: a.name,
          role: a.role,
          roleKey: a.roleKey,
          systemPrompt: defaultSystemPrompt(a.roleKey),
          model: a.model,
          temperature: a.temperature,
          skills: a.skills,
          deskPosition: a.deskPosition,
          avatarConfig: a.avatarConfig,
        })),
      );
    }
    return ws!;
  });
}

export async function getWorkspace(workspaceId: string, userId: string) {
  const role = await requireMember(workspaceId, userId);
  const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
  if (!ws) throw notFound("Kantor");
  const members = await db
    .select({ user_id: workspaceMembers.userId, role: workspaceMembers.role, display_name: profiles.displayName, avatar_config: profiles.avatarConfig })
    .from(workspaceMembers)
    .innerJoin(profiles, eq(profiles.id, workspaceMembers.userId))
    .where(eq(workspaceMembers.workspaceId, workspaceId));
  const agentList = await db.select().from(agents).where(eq(agents.workspaceId, workspaceId)).orderBy(asc(agents.name));
  return { workspace: ws, my_role: role, members, agents: agentList };
}

export async function updateWorkspace(workspaceId: string, userId: string, body: { name?: string; project_context?: string | null }) {
  await requireApprover(workspaceId, userId);
  const [ws] = await db
    .update(workspaces)
    .set({ ...(body.name ? { name: body.name } : {}), ...(body.project_context !== undefined ? { projectContext: body.project_context } : {}) })
    .where(eq(workspaces.id, workspaceId))
    .returning();
  return ws;
}

export async function addMember(workspaceId: string, userId: string, body: AddMemberBody) {
  await requireApprover(workspaceId, userId);
  const [profile] = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, body.user_id));
  if (!profile) throw notFound("User");
  const inserted = await db
    .insert(workspaceMembers)
    .values({ workspaceId, userId: body.user_id, role: body.role })
    .onConflictDoNothing()
    .returning();
  if (inserted.length === 0) throw conflict("User sudah menjadi anggota");
  return inserted[0];
}

export async function listAgents(workspaceId: string, userId: string) {
  await requireMember(workspaceId, userId);
  return db.select().from(agents).where(eq(agents.workspaceId, workspaceId)).orderBy(asc(agents.name));
}

/** Owner/admin mengatur prompt, model (combo 9router), dan posisi meja agen. */
export async function updateAgent(workspaceId: string, agentId: string, userId: string, body: UpdateAgentBody) {
  await requireApprover(workspaceId, userId);
  const [a] = await db
    .update(agents)
    .set({
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.system_prompt !== undefined ? { systemPrompt: body.system_prompt } : {}),
      ...(body.model !== undefined ? { model: body.model } : {}),
      ...(body.temperature !== undefined ? { temperature: body.temperature } : {}),
      ...(body.skills !== undefined ? { skills: body.skills } : {}),
      ...(body.is_active !== undefined ? { isActive: body.is_active } : {}),
      ...(body.desk_position !== undefined ? { deskPosition: body.desk_position } : {}),
      ...(body.avatar_config !== undefined ? { avatarConfig: body.avatar_config } : {}),
    })
    .where(and(eq(agents.id, agentId), eq(agents.workspaceId, workspaceId)))
    .returning();
  if (!a) throw notFound("Agen");
  await publish("agent.status", workspaceId, { status: a.status, activity: a.currentActivity }, { agentId: a.id });
  return a;
}
