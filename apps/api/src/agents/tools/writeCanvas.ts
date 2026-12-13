import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client.js";
import { documents } from "../../db/schema/index.js";
import { createDocument, lockForAgent, saveVersion, unlock } from "../../services/documents.js";
import type { AgentTool } from "./types.js";

const schema = z.object({
  title: z.string().min(1).describe("Judul dokumen"),
  content: z.string().describe("Isi lengkap dokumen dalam Markdown"),
  document_id: z.string().optional().describe("Isi jika memperbarui dokumen yang sudah ada"),
  change_summary: z.string().optional().describe("Ringkasan perubahan, maks 1 kalimat"),
  doc_type: z.enum(["markdown", "code", "report"]).optional(),
});

export const writeCanvasTool: AgentTool<typeof schema> = {
  name: "write_canvas",
  description:
    "Tulis atau perbarui dokumen di Shared Canvas (draf, kode, laporan). Pakai untuk hasil yang panjang supaya tim bisa membaca dan mengedit.",
  schema,
  async run(args, ctx) {
    const author = { type: "agent" as const, agentId: ctx.agent.id };
    if (args.document_id) {
      const [doc] = await db.select().from(documents).where(eq(documents.id, args.document_id));
      if (!doc || doc.workspaceId !== ctx.agent.workspaceId) return "Gagal: dokumen tidak ditemukan.";
      if (!(await lockForAgent(doc.id, ctx.agent.id))) return "Gagal: dokumen sedang ditulis agen lain.";
      try {
        const saved = await saveVersion({ documentId: doc.id, author, content: args.content, title: args.title, changeSummary: args.change_summary ?? null });
        return `Dokumen "${saved.title}" diperbarui ke versi ${saved.currentVersion} (id ${saved.id}).`;
      } finally {
        await unlock(doc.id);
      }
    }
    const doc = await createDocument({
      workspaceId: ctx.agent.workspaceId,
      author,
      title: args.title,
      content: args.content,
      docType: args.doc_type ?? "markdown",
      roomId: ctx.roomId,
      changeSummary: args.change_summary ?? null,
    });
    return `Dokumen "${doc.title}" dibuat di Canvas (id ${doc.id}).`;
  },
};
