import { and, desc, eq, isNull } from "drizzle-orm";
import type { CreateDocumentBody, UpdateDocumentBody } from "@avo/contracts";
import { db } from "../db/client.js";
import { documents, documentVersions } from "../db/schema/index.js";
import { conflict, HttpError, notFound } from "../plugins/errors.js";
import { publish } from "../realtime/publisher.js";
import { requireDocumentAccess, requireMember } from "./access.js";

export type DocumentRow = typeof documents.$inferSelect;
type Author = { type: "user"; userId: string } | { type: "agent"; agentId: string };

async function publishCanvas(doc: DocumentRow, author: Author, changeSummary: string | null) {
  await publish(
    "canvas.updated",
    doc.workspaceId,
    { document_id: doc.id, title: doc.title, version: doc.currentVersion, author_type: author.type, change_summary: changeSummary },
    { roomId: doc.roomId, agentId: author.type === "agent" ? author.agentId : null },
  );
}

export async function createDocument(input: {
  workspaceId: string;
  author: Author;
  title: string;
  content: string;
  docType?: DocumentRow["docType"];
  language?: string | null;
  taskId?: string | null;
  roomId?: string | null;
  changeSummary?: string | null;
}): Promise<DocumentRow> {
  return db.transaction(async (tx) => {
    const [doc] = await tx
      .insert(documents)
      .values({
        workspaceId: input.workspaceId,
        title: input.title,
        content: input.content,
        docType: input.docType ?? "markdown",
        language: input.language ?? null,
        taskId: input.taskId ?? null,
        roomId: input.roomId ?? null,
        createdByType: input.author.type,
        createdByUserId: input.author.type === "user" ? input.author.userId : null,
        createdByAgentId: input.author.type === "agent" ? input.author.agentId : null,
      })
      .returning();
    await tx.insert(documentVersions).values({
      documentId: doc!.id,
      version: 1,
      content: input.content,
      changeSummary: input.changeSummary ?? "Versi pertama",
      authorType: input.author.type,
      authorUserId: input.author.type === "user" ? input.author.userId : null,
      authorAgentId: input.author.type === "agent" ? input.author.agentId : null,
    });
    return doc!;
  }).then(async (doc) => {
    await publishCanvas(doc, input.author, input.changeSummary ?? "Versi pertama");
    return doc;
  });
}

/**
 * Simpan versi baru. Optimistic locking lewat baseVersion: jika orang lain sudah
 * menyimpan versi lebih baru, permintaan ditolak 409 supaya tidak saling menimpa.
 */
export async function saveVersion(input: {
  documentId: string;
  author: Author;
  content: string;
  title?: string;
  changeSummary?: string | null;
  baseVersion?: number;
}): Promise<DocumentRow> {
  const doc = await db.transaction(async (tx) => {
    const [current] = await tx.select().from(documents).where(eq(documents.id, input.documentId)).for("update");
    if (!current) throw notFound("Dokumen");
    if (input.author.type === "user" && current.lockedByAgentId) {
      throw new HttpError(423, "Dokumen sedang ditulis oleh agen, coba lagi sebentar", "locked");
    }
    if (input.baseVersion !== undefined && input.baseVersion !== current.currentVersion) {
      throw conflict(`Dokumen sudah berubah ke versi ${current.currentVersion}; muat ulang dulu`);
    }
    const version = current.currentVersion + 1;
    const [updated] = await tx
      .update(documents)
      .set({ content: input.content, currentVersion: version, ...(input.title ? { title: input.title } : {}) })
      .where(eq(documents.id, input.documentId))
      .returning();
    await tx.insert(documentVersions).values({
      documentId: input.documentId,
      version,
      content: input.content,
      changeSummary: input.changeSummary ?? null,
      authorType: input.author.type,
      authorUserId: input.author.type === "user" ? input.author.userId : null,
      authorAgentId: input.author.type === "agent" ? input.author.agentId : null,
    });
    return updated!;
  });
  await publishCanvas(doc, input.author, input.changeSummary ?? null);
  return doc;
}

/** Kunci sederhana: satu agen penulis aktif per dokumen (MVP, tanpa co-editing). */
export async function lockForAgent(documentId: string, agentId: string): Promise<boolean> {
  const rows = await db
    .update(documents)
    .set({ lockedByAgentId: agentId })
    .where(and(eq(documents.id, documentId), isNull(documents.lockedByAgentId)))
    .returning({ id: documents.id });
  return rows.length > 0;
}

export async function unlock(documentId: string): Promise<void> {
  await db.update(documents).set({ lockedByAgentId: null }).where(eq(documents.id, documentId));
}

// ---- Dipanggil dari routes ----

export async function listDocuments(workspaceId: string, userId: string) {
  await requireMember(workspaceId, userId);
  return db
    .select({
      id: documents.id,
      title: documents.title,
      docType: documents.docType,
      currentVersion: documents.currentVersion,
      taskId: documents.taskId,
      lockedByAgentId: documents.lockedByAgentId,
      updatedAt: documents.updatedAt,
    })
    .from(documents)
    .where(eq(documents.workspaceId, workspaceId))
    .orderBy(desc(documents.updatedAt));
}

export async function createDocumentByUser(workspaceId: string, userId: string, body: CreateDocumentBody) {
  await requireMember(workspaceId, userId);
  return createDocument({
    workspaceId,
    author: { type: "user", userId },
    title: body.title,
    content: body.content,
    docType: body.doc_type,
    language: body.language ?? null,
    taskId: body.task_id ?? null,
  });
}

export async function updateDocumentByUser(documentId: string, userId: string, body: UpdateDocumentBody) {
  await requireDocumentAccess(documentId, userId);
  return saveVersion({
    documentId,
    author: { type: "user", userId },
    content: body.content,
    title: body.title,
    changeSummary: body.change_summary ?? null,
    baseVersion: body.base_version,
  });
}

export async function listVersions(documentId: string, userId: string) {
  await requireDocumentAccess(documentId, userId);
  return db
    .select()
    .from(documentVersions)
    .where(eq(documentVersions.documentId, documentId))
    .orderBy(desc(documentVersions.version));
}

export async function restoreVersion(documentId: string, version: number, userId: string) {
  const doc = await requireDocumentAccess(documentId, userId);
  const [v] = await db
    .select()
    .from(documentVersions)
    .where(and(eq(documentVersions.documentId, documentId), eq(documentVersions.version, version)));
  if (!v) throw notFound("Versi dokumen");
  return saveVersion({
    documentId,
    author: { type: "user", userId },
    content: v.content,
    changeSummary: `Kembali ke versi ${version}`,
    baseVersion: doc.currentVersion,
  });
}
