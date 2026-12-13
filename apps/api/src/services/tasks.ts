import { and, asc, desc, eq, max } from "drizzle-orm";
import type { AgentRoleKey, CreateTaskBody, MoveTaskBody, ProposedTask, UpdateTaskBody } from "@avo/contracts";
import { db } from "../db/client.js";
import { taskEvents, tasks, type TaskMetadata } from "../db/schema/index.js";
import { conflict, forbidden, badRequest } from "../plugins/errors.js";
import { publish } from "../realtime/publisher.js";
import { findAgentByRole, getAgent } from "../agents/registry.js";
import { enqueueTaskExecution } from "../workers/queues.js";
import { requireApprover, requireMember, requireTaskAccess } from "./access.js";

export type TaskRow = typeof tasks.$inferSelect;

export function taskPayload(t: TaskRow) {
  return {
    id: t.id,
    title: t.title,
    status: t.status,
    priority: t.priority,
    approval_status: t.approvalStatus,
    assignee_agent_id: t.assigneeAgentId,
    result: t.result,
    result_document_id: t.resultDocumentId,
    blocked_reason: t.blockedReason,
    position: t.position,
    updated_at: t.updatedAt.toISOString(),
  };
}

export async function publishTask(t: TaskRow, type: "task.updated" | "task.approval_requested" = "task.updated") {
  await publish(type, t.workspaceId, taskPayload(t), { agentId: t.assigneeAgentId });
}

type Actor = { type: "user"; userId: string } | { type: "agent"; agentId: string } | { type: "system" };

export async function recordTaskEvent(
  taskId: string,
  actor: Actor,
  eventType: (typeof taskEvents.$inferInsert)["eventType"],
  from?: string | null,
  to?: string | null,
  note?: string | null,
) {
  await db.insert(taskEvents).values({
    taskId,
    actorType: actor.type,
    actorUserId: actor.type === "user" ? actor.userId : null,
    actorAgentId: actor.type === "agent" ? actor.agentId : null,
    eventType,
    fromValue: from ?? null,
    toValue: to ?? null,
    note: note ?? null,
  });
}

async function nextPosition(workspaceId: string, status: TaskRow["status"]): Promise<number> {
  const [row] = await db
    .select({ p: max(tasks.position) })
    .from(tasks)
    .where(and(eq(tasks.workspaceId, workspaceId), eq(tasks.status, status)));
  return (row?.p ?? 0) + 1000;
}

export async function listTasks(workspaceId: string, userId: string) {
  await requireMember(workspaceId, userId);
  return db.select().from(tasks).where(eq(tasks.workspaceId, workspaceId)).orderBy(asc(tasks.status), asc(tasks.position));
}

/** Tugas buatan anggota tim langsung masuk To Do tanpa persetujuan. */
export async function createTaskByUser(workspaceId: string, userId: string, body: CreateTaskBody) {
  await requireMember(workspaceId, userId);
  if (body.assignee_agent_id) await assertAgentInWorkspace(body.assignee_agent_id, workspaceId);
  const [t] = await db
    .insert(tasks)
    .values({
      workspaceId,
      title: body.title,
      description: body.description ?? null,
      priority: body.priority,
      assigneeAgentId: body.assignee_agent_id ?? null,
      parentTaskId: body.parent_task_id ?? null,
      dueDate: body.due_date ?? null,
      createdBy: userId,
      position: await nextPosition(workspaceId, "todo"),
    })
    .returning();
  await recordTaskEvent(t!.id, { type: "user", userId }, "created", null, "todo");
  await publishTask(t!);
  return t!;
}

/**
 * Tugas usulan agen (biasanya PM): status todo + approval pending. Tidak akan
 * dikerjakan sebelum owner/admin menyetujui (dijaga juga oleh CHECK di DB).
 */
export async function createProposedTasks(input: {
  workspaceId: string;
  proposedByAgentId: string;
  proposals: (Pick<ProposedTask, "title" | "description" | "assignee_role"> & Partial<ProposedTask>)[];
  sourceRoomId?: string | null;
  parentTaskId?: string | null;
}): Promise<TaskRow[]> {
  const created: TaskRow[] = [];
  let position = await nextPosition(input.workspaceId, "todo");
  for (const p of input.proposals) {
    const assignee = await findAgentByRole(input.workspaceId, p.assignee_role as AgentRoleKey);
    const metadata: TaskMetadata = {
      estimate: p.estimate,
      acceptance_criteria: p.acceptance_criteria ?? [],
      depends_on: p.depends_on ?? [],
      assignee_role: p.assignee_role,
    };
    const [t] = await db
      .insert(tasks)
      .values({
        workspaceId: input.workspaceId,
        title: p.title.slice(0, 200),
        description: p.description || null,
        priority: p.priority ?? "medium",
        assigneeAgentId: assignee?.id ?? null,
        parentTaskId: input.parentTaskId ?? null,
        sourceRoomId: input.sourceRoomId ?? null,
        proposedByAgentId: input.proposedByAgentId,
        approvalStatus: "pending",
        metadata,
        position: (position += 1000),
      })
      .returning();
    await recordTaskEvent(t!.id, { type: "agent", agentId: input.proposedByAgentId }, "created", null, "proposed");
    await publishTask(t!, "task.approval_requested");
    created.push(t!);
  }
  return created;
}

async function assertAgentInWorkspace(agentId: string, workspaceId: string) {
  const agent = await getAgent(agentId);
  if (!agent || agent.workspaceId !== workspaceId) throw badRequest("Agen tidak ada di kantor ini");
  return agent;
}

export async function updateTask(taskId: string, userId: string, body: UpdateTaskBody) {
  const { task } = await requireTaskAccess(taskId, userId);
  if (body.assignee_agent_id) await assertAgentInWorkspace(body.assignee_agent_id, task.workspaceId);
  const [t] = await db
    .update(tasks)
    .set({
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(body.priority !== undefined ? { priority: body.priority } : {}),
      ...(body.assignee_agent_id !== undefined ? { assigneeAgentId: body.assignee_agent_id } : {}),
      ...(body.due_date !== undefined ? { dueDate: body.due_date } : {}),
    })
    .where(eq(tasks.id, taskId))
    .returning();
  if (body.assignee_agent_id !== undefined && body.assignee_agent_id !== task.assigneeAgentId) {
    await recordTaskEvent(taskId, { type: "user", userId }, "assigned", task.assigneeAgentId, body.assignee_agent_id);
  }
  await publishTask(t!);
  return t!;
}

/**
 * Pindah kolom oleh manusia. Aturan:
 * - Tugas usulan yang belum disetujui tidak boleh keluar dari To Do.
 * - Pindah ke In Progress dengan agen penanggung jawab = agen mulai bekerja (job di antrean).
 */
export async function moveTask(taskId: string, userId: string, body: MoveTaskBody) {
  const { task } = await requireTaskAccess(taskId, userId);
  if (body.status !== "todo" && (task.approvalStatus === "pending" || task.approvalStatus === "rejected")) {
    throw conflict("Tugas usulan PM harus disetujui dulu sebelum dikerjakan");
  }
  const position = body.position ?? (body.status === task.status ? task.position : await nextPosition(task.workspaceId, body.status));
  const [t] = await db
    .update(tasks)
    .set({ status: body.status, position, ...(body.status !== "in_progress" ? { blockedReason: null } : {}) })
    .where(eq(tasks.id, taskId))
    .returning();
  if (task.status !== body.status) {
    await recordTaskEvent(taskId, { type: "user", userId }, "status_changed", task.status, body.status);
  }
  await publishTask(t!);
  if (body.status === "in_progress" && task.status !== "in_progress" && t!.assigneeAgentId) {
    await enqueueTaskExecution(t!.id, t!.workspaceId, userId);
  }
  return t!;
}

/** Setujui tugas usulan. Jika sudah ada agen penanggung jawab, agen langsung mulai bekerja. */
export async function approveTask(taskId: string, userId: string, autoStart = true) {
  const { task } = await requireTaskAccess(taskId, userId);
  await requireApprover(task.workspaceId, userId);
  if (task.approvalStatus !== "pending") throw conflict("Tugas ini tidak sedang menunggu persetujuan");
  const start = autoStart && Boolean(task.assigneeAgentId);
  const [t] = await db
    .update(tasks)
    .set({
      approvalStatus: "approved",
      approvedBy: userId,
      approvedAt: new Date(),
      ...(start ? { status: "in_progress" as const, position: await nextPosition(task.workspaceId, "in_progress") } : {}),
    })
    .where(eq(tasks.id, taskId))
    .returning();
  await recordTaskEvent(taskId, { type: "user", userId }, "approved");
  if (start) await recordTaskEvent(taskId, { type: "user", userId }, "status_changed", "todo", "in_progress");
  await publishTask(t!);
  if (start) await enqueueTaskExecution(t!.id, t!.workspaceId, userId);
  return t!;
}

export async function rejectTask(taskId: string, userId: string, note?: string) {
  const { task } = await requireTaskAccess(taskId, userId);
  await requireApprover(task.workspaceId, userId);
  if (task.approvalStatus !== "pending") throw conflict("Tugas ini tidak sedang menunggu persetujuan");
  const [t] = await db
    .update(tasks)
    .set({ approvalStatus: "rejected", rejectionNote: note ?? null })
    .where(eq(tasks.id, taskId))
    .returning();
  await recordTaskEvent(taskId, { type: "user", userId }, "rejected", null, null, note);
  await publishTask(t!);
  return t!;
}

export async function deleteTask(taskId: string, userId: string) {
  const { task, role } = await requireTaskAccess(taskId, userId);
  if (task.createdBy !== userId && role === "member") throw forbidden("Hanya pembuat tugas, owner, atau admin yang boleh menghapus");
  await db.delete(tasks).where(eq(tasks.id, taskId));
}

export async function listTaskEvents(taskId: string, userId: string) {
  await requireTaskAccess(taskId, userId);
  return db.select().from(taskEvents).where(eq(taskEvents.taskId, taskId)).orderBy(desc(taskEvents.createdAt));
}
