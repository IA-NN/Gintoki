import { Worker } from "bullmq";
import { logger } from "../config/logger.js";
import { runMeeting } from "../agents/graphs/meeting.js";
import { createRedis } from "../realtime/redis.js";
import { QUEUE_MEETING, type MeetingJob } from "./queues.js";

export function createMeetingWorker(): Worker<MeetingJob> {
  const worker = new Worker<MeetingJob>(QUEUE_MEETING, async (job) => runMeeting(job.data), {
    connection: createRedis(),
    concurrency: 2,
    // Rapat bisa berlangsung beberapa menit; perpanjang lock supaya tidak dianggap macet.
    lockDuration: 10 * 60_000,
  });
  worker.on("failed", (job, err) => logger.error({ jobId: job?.id, err: err.message }, "job rapat gagal"));
  return worker;
}
