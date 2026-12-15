import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { EventEnvelope, SOCKET_EVENT } from "@avo/contracts";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { authenticate, type AuthUser } from "../plugins/auth.js";
import { requireMember } from "../services/access.js";
import { CHANNEL_PREFIX, publish } from "./publisher.js";
import { createRedis } from "./redis.js";

const wsRoom = (workspaceId: string) => `ws:${workspaceId}`;
const userRoom = (workspaceId: string, userId: string) => `ws:${workspaceId}:user:${userId}`;

type SocketData = { user: AuthUser; workspaces: Set<string> };

/**
 * Gateway Socket.IO.
 * - Klien terhubung dengan auth.token (JWT Supabase) atau, di mode dev, auth.devUserId.
 * - Klien emit "join_workspace" { workspace_id } → server cek keanggotaan lalu memasukkan
 *   socket ke room per workspace dan room pribadi (untuk Direct Chat).
 * - Event dari Redis (kanal avo:ws:<id>) diteruskan sebagai event "event".
 */
export async function createGateway(server: HttpServer) {
  const io = new Server<Record<string, never>, Record<string, never>, Record<string, never>, SocketData>(server, {
    cors: { origin: env.CORS_ORIGIN.split(","), credentials: true },
    path: "/socket.io",
  });

  io.use(async (socket, next) => {
    try {
      const auth = socket.handshake.auth as { token?: string; devUserId?: string; devUserName?: string };
      const headers: Record<string, unknown> = {};
      if (auth.token) headers["authorization"] = `Bearer ${auth.token}`;
      if (auth.devUserId) headers["x-dev-user-id"] = auth.devUserId;
      if (auth.devUserName) headers["x-dev-user-name"] = auth.devUserName;
      socket.data.user = await authenticate(headers);
      socket.data.workspaces = new Set();
      next();
    } catch (err) {
      next(new Error((err as Error).message));
    }
  });

  async function broadcastPresence(workspaceId: string) {
    const sockets = await io.in(wsRoom(workspaceId)).fetchSockets();
    const online = [...new Set(sockets.map((s) => s.data.user.id))];
    await publish("presence.updated", workspaceId, { online_user_ids: online });
  }

  io.on("connection", (socket: Socket) => {
    const data = socket.data as SocketData;

    socket.on("join_workspace", async (msg: { workspace_id?: string }, ack?: (res: unknown) => void) => {
      try {
        const workspaceId = String(msg?.workspace_id ?? "");
        await requireMember(workspaceId, data.user.id);
        await socket.join([wsRoom(workspaceId), userRoom(workspaceId, data.user.id)]);
        data.workspaces.add(workspaceId);
        ack?.({ ok: true });
        await broadcastPresence(workspaceId);
      } catch (err) {
        ack?.({ ok: false, error: (err as Error).message });
      }
    });

    socket.on("leave_workspace", async (msg: { workspace_id?: string }) => {
      const workspaceId = String(msg?.workspace_id ?? "");
      await socket.leave(wsRoom(workspaceId));
      await socket.leave(userRoom(workspaceId, data.user.id));
      data.workspaces.delete(workspaceId);
      await broadcastPresence(workspaceId);
    });

    socket.on("disconnect", async () => {
      for (const id of data.workspaces) await broadcastPresence(id).catch(() => {});
    });
  });

  // Teruskan event dari Redis ke browser.
  const sub = createRedis();
  await sub.psubscribe(`${CHANNEL_PREFIX}*`);
  sub.on("pmessage", (_pattern, _channel, raw) => {
    const parsed = EventEnvelope.safeParse(JSON.parse(raw));
    if (!parsed.success) return logger.warn("event realtime tidak valid diabaikan");
    const event = parsed.data;
    const target = event.target_user_id ? userRoom(event.workspace_id, event.target_user_id) : wsRoom(event.workspace_id);
    const { target_user_id: _omit, ...publicEvent } = event;
    io.to(target).emit(SOCKET_EVENT as never, publicEvent as never);
  });

  return {
    io,
    close: async () => {
      await sub.quit();
      await new Promise<void>((resolve) => io.close(() => resolve()));
    },
  };
}
