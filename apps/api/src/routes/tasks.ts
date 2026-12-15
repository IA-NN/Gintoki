import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { CreateTaskBody, MoveTaskBody, RejectTaskBody, UpdateTaskBody } from "@avo/contracts";
import * as tasks from "../services/tasks.js";
import { requireTaskAccess } from "../services/access.js";
import { conflict } from "../plugins/errors.js";
import { enqueueTaskExecution } from "../workers/queues.js";

const WsParams = z.object({ workspaceId: z.uuid() });
const TaskParams = z.object({ taskId: z.uuid() });

export const taskRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/workspaces/:workspaceId/tasks", { schema: { params: WsParams } }, async (req) => tasks.listTasks(req.params.workspaceId, req.user.id));

  app.post("/workspaces/:workspaceId/tasks", { schema: { params: WsParams, body: CreateTaskBody } }, async (req, reply) => {
    reply.code(201);
    return tasks.createTaskByUser(req.params.workspaceId, req.user.id, req.body);
  });

  app.patch("/tasks/:taskId", { schema: { params: TaskParams, body: UpdateTaskBody } }, async (req) => tasks.updateTask(req.params.taskId, req.user.id, req.body));

  app.delete("/tasks/:taskId", { schema: { params: TaskParams } }, async (req, reply) => {
    await tasks.deleteTask(req.params.taskId, req.user.id);
    reply.code(204);
  });

  /** Geser kartu antar kolom. Pindah ke In Progress dengan agen = agen mulai bekerja. */
  app.post("/tasks/:taskId/move", { schema: { params: TaskParams, body: MoveTaskBody } }, async (req) => tasks.moveTask(req.params.taskId, req.user.id, req.body));

  app.post(
    "/tasks/:taskId/approve",
    { schema: { params: TaskParams, body: z.object({ auto_start: z.boolean().default(true) }).default({ auto_start: true }) } },
    async (req) => tasks.approveTask(req.params.taskId, req.user.id, req.body.auto_start),
  );

  app.post("/tasks/:taskId/reject", { schema: { params: TaskParams, body: RejectTaskBody } }, async (req) => tasks.rejectTask(req.params.taskId, req.user.id, req.body.note));

  /** Jalankan ulang agen untuk kartu yang sudah In Progress (misal setelah blocker diselesaikan). */
  app.post("/tasks/:taskId/run", { schema: { params: TaskParams } }, async (req, reply) => {
    const { task } = await requireTaskAccess(req.params.taskId, req.user.id);
    if (task.status !== "in_progress" || !task.assigneeAgentId) throw conflict("Kartu harus In Progress dan punya agen penanggung jawab");
    await enqueueTaskExecution(task.id, task.workspaceId, req.user.id);
    reply.code(202);
    return { queued: true };
  });

  app.get("/tasks/:taskId/events", { schema: { params: TaskParams } }, async (req) => tasks.listTaskEvents(req.params.taskId, req.user.id));
};
