import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { CreateMeetingBody, SendMessageBody } from "@avo/contracts";
import * as rooms from "../services/rooms.js";

const WsParams = z.object({ workspaceId: z.uuid() });
const RoomParams = z.object({ roomId: z.uuid() });

export const roomRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get("/workspaces/:workspaceId/rooms", { schema: { params: WsParams } }, async (req) => rooms.listRooms(req.params.workspaceId, req.user.id));

  app.get("/rooms/:roomId", { schema: { params: RoomParams } }, async (req) => rooms.getRoom(req.params.roomId, req.user.id));

  app.get(
    "/rooms/:roomId/messages",
    { schema: { params: RoomParams, querystring: z.object({ before: z.iso.datetime().optional(), limit: z.coerce.number().int().min(1).max(200).default(50) }) } },
    async (req) => rooms.listMessages(req.params.roomId, req.user.id, req.query),
  );

  /** 202: jawaban agen datang lewat WebSocket (message.delta / message.completed). */
  app.post("/rooms/:roomId/messages", { schema: { params: RoomParams, body: SendMessageBody } }, async (req, reply) => {
    reply.code(202);
    return rooms.sendMessage(req.params.roomId, req.user.id, req.body.content);
  });

  app.post("/workspaces/:workspaceId/meetings", { schema: { params: WsParams, body: CreateMeetingBody } }, async (req, reply) => {
    reply.code(202);
    return rooms.createMeeting(req.params.workspaceId, req.user.id, req.body);
  });

  app.post("/rooms/:roomId/stop", { schema: { params: RoomParams } }, async (req) => rooms.stopMeeting(req.params.roomId, req.user.id));
};
