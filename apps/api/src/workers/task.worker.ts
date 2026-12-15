import { Worker } from "bullmq";
import { logger } from "../config/logger.js";
import { runCanvasEdit } from "../agents/graphs/canvasEdit.js";
import { runTask } from "../agents/graphs/taskRun.js";
import { createRedis } from "../realtime/redis.js";
import { QUEUE_TASK, type TaskJob } from "./queues.js";

export function createTaskWorker(): Worker<TaskJob> {
  const worker = new Worker<TaskJob>(
    QUEUE_TASK,
    async (job) => {
      if (job.data.kind === "task_execution") return runTask(job.data);
      return runCanvasEdit(job.data);
    },
    { connection: createRedis(), concurrency: 4, lockDuration: 5 * 60_000 },
  );
  worker.on("failed", (job, err) => logger.error({ jobId: job?.id, err: err.message }, "job tugas gagal"));
  return worker;
}
