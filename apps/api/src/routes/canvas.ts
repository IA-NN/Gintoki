import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { AskAgentOnCanvasBody, CreateDocumentBody, UpdateDocumentBody } from "@avo/contracts";
import * as docs from "../services/documents.js";
import { askAgentOnCanvas } from "../services/canvas.js";
import { requireDocumentAccess } from "../services/access.js";

const WsParams = z.object({ workspaceId: z.uuid() });
const DocParams = z.object({ documentId: z.uuid() });

export const canvasRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/workspaces/:workspaceId/documents", { schema: { params: WsParams } }, async (req) => docs.listDocuments(req.params.workspaceId, req.user.id));

  app.post("/workspaces/:workspaceId/documents", { schema: { params: WsParams, body: CreateDocumentBody } }, async (req, reply) => {
    reply.code(201);
    return docs.createDocumentByUser(req.params.workspaceId, req.user.id, req.body);
  });

  app.get("/documents/:documentId", { schema: { params: DocParams } }, async (req) => requireDocumentAccess(req.params.documentId, req.user.id));

  /** Simpan versi baru. 409 jika base_version kedaluwarsa, 423 jika agen sedang menulis. */
  app.put("/documents/:documentId", { schema: { params: DocParams, body: UpdateDocumentBody } }, async (req) =>
    docs.updateDocumentByUser(req.params.documentId, req.user.id, req.body),
  );

  app.get("/documents/:documentId/versions", { schema: { params: DocParams } }, async (req) => docs.listVersions(req.params.documentId, req.user.id));

  app.post(
    "/documents/:documentId/versions/:version/restore",
    { schema: { params: DocParams.extend({ version: z.coerce.number().int().positive() }) } },
    async (req) => docs.restoreVersion(req.params.documentId, req.params.version, req.user.id),
  );

  app.post("/documents/:documentId/ask-agent", { schema: { params: DocParams, body: AskAgentOnCanvasBody } }, async (req, reply) => {
    reply.code(202);
    return askAgentOnCanvas(req.params.documentId, req.user.id, req.body);
  });
};
