import { logger } from "./config/logger.js";
import { closeDb } from "./db/client.js";
import { closePublisher } from "./realtime/publisher.js";
import { closeQueues } from "./workers/queues.js";
import { startWorkers } from "./workers/index.js";

const workers = startWorkers();
logger.info("Worker BullMQ berjalan (antrean: meeting, task)");

async function shutdown() {
  logger.info("Mematikan worker...");
  await workers.close();
  await closeQueues();
  await closePublisher();
  await closeDb();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
