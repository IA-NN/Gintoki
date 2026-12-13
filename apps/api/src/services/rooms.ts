import { and, desc, eq, inArray, lt, or } from "drizzle-orm";
import type { CreateMeetingBody } from "@avo/contracts";
import { db } from "../db/client.js";
import { messages, roomParticipants, rooms } from "../db/schema/index.js";
import { startDirectChat } from "../agents/graphs/directChat.js";
import { findAgentByRole, getAgent, getAgentsByIds } from "../agents/registry.js";
import { messagePayload } from "../agents/runtime.js";
import { badRequest, conflict, notFound } from "../plugins/errors.js";
import { publish } from "../realtime/publisher.js";
import { getMeetingQueue } from "../workers/queues.js";
import { requireMember, requireRoomAccess } from "./access.js";

/** Ambil (atau buat) room Direct Chat milik pasangan user + agen. Privat untuk user itu. */
export async function openDirectRoom(workspaceId: string, agentId: string, userId: string) {
  await requireMember(workspaceId, userId);
  const agent = await getAgent(agentId);
  if (!agent || agent.workspaceId !== workspaceId) throw notFound("Agen");

  const existing = await db
    .select({ room: rooms })
    .from(rooms)
    .innerJoin(roomParticipants, eq(roomParticipants.roomId, rooms.id))
    .where(and(eq(rooms.workspaceId, workspaceId), eq(rooms.type, "direct"), eq(rooms.createdBy, userId), eq(roomParticipants.agentId, agentId)))
    .limit(1);
  if (existing[0]) return existing[0].room;

  return db.transaction(async (tx) => {
    const [room] = await tx
      .insert(rooms)
      .values({
        workspaceId,
        type: "direct",
        title: `Chat dengan ${agent.name}`,
        createdBy: userId,
        orchestration: { max_rounds: 1, turn_order: "moderator" },
      })
      .returning();
    await tx.insert(roomParticipants).values([
      { roomId: room!.id, participantType: "user", userId },
      { roomId: room!.id, participantType: "agent", agentId },
    ]);
    return room!;
  });
}

/** Room yang terlihat user: semua rapat di kantor + Direct Chat miliknya sendiri. */
export async function listRooms(workspaceId: string, userId: string) {
  await requireMember(workspaceId, userId);
  return db
    .select()
    .from(rooms)
    .where(and(eq(rooms.workspaceId, workspaceId), or(eq(rooms.type, "meeting"), eq(rooms.createdBy, userId))))
    .orderBy(desc(rooms.createdAt));
}

export async function getRoom(roomId: string, userId: string) {
  const room = await requireRoomAccess(roomId, userId);
  const participants = await db.select().from(roomParticipants).where(eq(roomParticipants.roomId, roomId));
  return { room, participants };
}

export async function listMessages(roomId: string, userId: string, opts: { before?: string; limit: number }) {
  await requireRoomAccess(roomId, userId);
  const where = opts.before
    ? and(eq(messages.roomId, roomId), lt(messages.createdAt, new Date(opts.before)))
    : eq(messages.roomId, roomId);
  const rows = await db.select().from(messages).where(where).orderBy(desc(messages.createdAt)).limit(opts.limit);
  return rows.reverse();
}

/**
 * Kirim pesan. Di Direct Chat, agen langsung membalas (async, hasil lewat WebSocket).
 * Di rapat aktif, pesan menjadi selaan yang dibaca moderator di giliran berikutnya.
 */
export async function sendMessage(roomId: string, userId: string, content: string) {
  const room = await requireRoomAccess(roomId, userId);
  if (room.status !== "active" && room.type === "meeting") throw conflict("Rapat sudah selesai");
  const [msg] = await db.insert(messages).values({ roomId, senderType: "user", senderUserId: userId, content }).returning();
  await publish("message.created", room.workspaceId, messagePayload(msg!), {
    roomId,
    targetUserId: room.type === "direct" ? userId : null,
  });

  if (room.type === "direct") {
    const [agentPart] = await db
      .select({ agentId: roomParticipants.agentId })
      .from(roomParticipants)
      .where(and(eq(roomParticipants.roomId, roomId), eq(roomParticipants.participantType, "agent")));
    if (!agentPart?.agentId) throw badRequest("Room ini tidak punya agen");
    const { runId } = await startDirectChat({ workspaceId: room.workspaceId, roomId, agentId: agentPart.agentId, userId });
    return { message: msg!, run_id: runId };
  }
  return { message: msg!, run_id: null };
}

/** Buat rapat lalu masukkan ke antrean worker. PM selalu ikut sebagai moderator. */
export async function createMeeting(workspaceId: string, userId: string, body: CreateMeetingBody) {
  await requireMember(workspaceId, userId);
  const pm = await findAgentByRole(workspaceId, "pm");
  if (!pm) throw badRequest("Kantor ini belum punya agen Project Manager untuk memimpin rapat");
  const selected = await getAgentsByIds(body.agent_ids);
  if (selected.length !== new Set(body.agent_ids).size || selected.some((a) => a.workspaceId !== workspaceId)) {
    throw badRequest("Ada agen yang tidak ada di kantor ini");
  }
  const agentIds = [...new Set([pm.id, ...selected.map((a) => a.id)])];

  const room = await db.transaction(async (tx) => {
    const [r] = await tx
      .insert(rooms)
      .values({
        workspaceId,
        type: "meeting",
        title: body.title,
        topic: body.topic,
        createdBy: userId,
        orchestration: { max_rounds: body.max_rounds, turn_order: "moderator" },
      })
      .returning();
    await tx.insert(roomParticipants).values([
      { roomId: r!.id, participantType: "user" as const, userId },
      ...agentIds.map((id) => ({ roomId: r!.id, participantType: "agent" as const, agentId: id, isModerator: id === pm.id })),
    ]);
    await tx.insert(messages).values({ roomId: r!.id, senderType: "user", senderUserId: userId, content: body.topic });
    return r!;
  });
  await getMeetingQueue().add("meeting", { roomId: room.id, workspaceId, requestedBy: userId }, { jobId: `meeting-${room.id}` });
  return room;
}

/** Hentikan rapat: worker berhenti di giliran berikutnya. */
export async function stopMeeting(roomId: string, userId: string) {
  const room = await requireRoomAccess(roomId, userId);
  if (room.type !== "meeting") throw badRequest("Bukan room rapat");
  const [r] = await db.update(rooms).set({ status: "archived" }).where(and(eq(rooms.id, roomId), eq(rooms.status, "active"))).returning();
  return r ?? room;
}

export async function listAgentIdsInRooms(roomIds: string[]) {
  if (!roomIds.length) return [];
  return db.select().from(roomParticipants).where(inArray(roomParticipants.roomId, roomIds));
}
