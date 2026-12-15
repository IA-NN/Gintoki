import cors from "@fastify/cors";
import Fastify, { type FastifyError } from "fastify";
import { hasZodFastifySchemaValidationErrors, serializerCompiler, validatorCompiler, type ZodTypeProvider } from "fastify-type-provider-zod";
import { env } from "./config/env.js";
import { loggerOptions } from "./config/logger.js";
import { sql } from "./db/client.js";
import authPlugin from "./plugins/auth.js";
import { HttpError } from "./plugins/errors.js";
import { canvasRoutes } from "./routes/canvas.js";
import { roomRoutes } from "./routes/rooms.js";
import { taskRoutes } from "./routes/tasks.js";
import { workspaceRoutes } from "./routes/workspaces.js";

export async function buildServer() {
  const app = Fastify({ logger: loggerOptions }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // Default @fastify/cors hanya GET/HEAD/POST; frontend juga memakai PUT, PATCH, DELETE.
  await app.register(cors, { origin: env.CORS_ORIGIN.split(","), credentials: true, methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"] });

  app.setErrorHandler((err: FastifyError, req, reply) => {
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.code(400).send({ error: "validation_error", message: "Input tidak valid", details: err.validation });
    }
    if (err instanceof HttpError) {
      return reply.code(err.statusCode).send({ error: err.code, message: err.message });
    }
    // Pelanggaran CHECK constraint DB (misal tugas usulan dikerjakan sebelum disetujui).
    if ((err as { code?: string }).code === "23514") {
      return reply.code(409).send({ error: "constraint", message: "Perubahan ditolak oleh aturan data" });
    }
    req.log.error(err);
    return reply.code(err.statusCode ?? 500).send({ error: err.statusCode ? (err.code ?? "error") : "internal", message: err.statusCode ? err.message : "Terjadi kesalahan di server" });
  });

  app.get("/api/health", async () => {
    await sql`select 1`;
    return { ok: true, llm_provider: env.LLM_PROVIDER };
  });

  await app.register(
    async (api) => {
      await api.register(authPlugin);
      await api.register(workspaceRoutes);
      await api.register(roomRoutes);
      await api.register(taskRoutes);
      await api.register(canvasRoutes);
    },
    { prefix: "/api" },
  );

  return app;
}
