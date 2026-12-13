import { and, eq } from "drizzle-orm";
import type { WorkspaceRole } from "@avo/contracts";
import { db } from "../db/client.js";
import { documents, rooms, roomParticipants, tasks, workspaceMembers } from "../db/schema/index.js";
import { forbidden, notFound } from "../plugins/errors.js";

/** Pastikan user anggota kantor. Mengembalikan perannya. */
export async function requireMember(workspaceId: string, userId: string): Promise<WorkspaceRole> {
  const [row] = await db
    .select({ role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)));
  if (!row) throw forbidden("Kamu bukan anggota kantor ini");
  return row.role;
}

/** Owner dan admin: boleh mengatur agen dan menyetujui tugas usulan PM (asumsi approver). */
export async function requireApprover(workspaceId: string, userId: string): Promise<WorkspaceRole> {
  const role = await requireMember(workspaceId, userId);
  if (role !== "owner" && role !== "admin") throw forbidden("Hanya owner atau admin yang boleh melakukan ini");
  return role;
}

/** Room yang boleh diakses user. Direct Chat hanya untuk pesertanya. */
export async function requireRoomAccess(roomId: string, userId: string) {
  const [room] = await db.select().from(rooms).where(eq(rooms.id, roomId));
  if (!room) throw notFound("Room");
  await requireMember(room.workspaceId, userId);
  if (room.type === "direct") {
    const [p] = await db
      .select({ id: roomParticipants.id })
      .from(roomParticipants)
      .where(and(eq(roomParticipants.roomId, roomId), eq(roomParticipants.userId, userId)));
    if (!p) throw forbidden("Direct Chat ini milik anggota lain");
  }
  return room;
}

export async function requireTaskAccess(taskId: string, userId: string) {
  const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId));
  if (!task) throw notFound("Tugas");
  const role = await requireMember(task.workspaceId, userId);
  return { task, role };
}

export async function requireDocumentAccess(documentId: string, userId: string) {
  const [doc] = await db.select().from(documents).where(eq(documents.id, documentId));
  if (!doc) throw notFound("Dokumen");
  await requireMember(doc.workspaceId, userId);
  return doc;
}
