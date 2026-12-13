import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { AddMemberBody, CreateWorkspaceBody, UpdateAgentBody } from "@avo/contracts";
import * as ws from "../services/workspaces.js";
import { openDirectRoom } from "../services/rooms.js";
import { listRuns } from "../services/canvas.js";

const WsParams = z.object({ workspaceId: z.uuid() });

export const workspaceRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/me", async (req) => ws.getMe(req.user.id));

  app.post("/workspaces", { schema: { body: CreateWorkspaceBody } }, async (req, reply) => {
    reply.code(201);
    return ws.createWorkspace(req.user.id, req.body);
  });

  app.get("/workspaces/:workspaceId", { schema: { params: WsParams } }, async (req) => ws.getWorkspace(req.params.workspaceId, req.user.id));

  app.patch(
    "/workspaces/:workspaceId",
    { schema: { params: WsParams, body: z.object({ name: z.string().min(1).max(100).optional(), project_context: z.string().max(8000).nullable().optional() }) } },
    async (req) => ws.updateWorkspace(req.params.workspaceId, req.user.id, req.body),
  );

  app.post("/workspaces/:workspaceId/members", { schema: { params: WsParams, body: AddMemberBody } }, async (req, reply) => {
    reply.code(201);
    return ws.addMember(req.params.workspaceId, req.user.id, req.body);
  });

  app.get("/workspaces/:workspaceId/agents", { schema: { params: WsParams } }, async (req) => ws.listAgents(req.params.workspaceId, req.user.id));

  app.patch(
    "/workspaces/:workspaceId/agents/:agentId",
    { schema: { params: WsParams.extend({ agentId: z.uuid() }), body: UpdateAgentBody } },
    async (req) => ws.updateAgent(req.params.workspaceId, req.params.agentId, req.user.id, req.body),
  );

  /** Buka Direct Chat dengan agen (klik meja agen di kantor 3D). */
  app.post(
    "/workspaces/:workspaceId/agents/:agentId/direct",
    { schema: { params: WsParams.extend({ agentId: z.uuid() }) } },
    async (req) => openDirectRoom(req.params.workspaceId, req.params.agentId, req.user.id),
  );

  app.get(
    "/workspaces/:workspaceId/runs",
    { schema: { params: WsParams, querystring: z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) }) } },
    async (req) => listRuns(req.params.workspaceId, req.user.id, req.query.limit),
  );
};
