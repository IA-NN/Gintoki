import { env } from "./config/env.js";
import { closeDb } from "./db/client.js";
import { createGateway } from "./realtime/gateway.js";
import { closePublisher } from "./realtime/publisher.js";
import { buildServer } from "./server.js";
import { closeQueues } from "./workers/queues.js";
import { startWorkers } from "./workers/index.js";

const app = await buildServer();
const gateway = await createGateway(app.server);
const workers = env.WORKER_INLINE ? startWorkers() : null;

await app.listen({ host: env.HOST, port: env.PORT });
app.log.info(`API siap di http://localhost:${env.PORT} (LLM: ${env.LLM_PROVIDER}, worker inline: ${env.WORKER_INLINE})`);

async function shutdown() {
  app.log.info("Mematikan server...");
  await workers?.close();
  await gateway.close();
  await app.close();
  await closeQueues();
  await closePublisher();
  await closeDb();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
