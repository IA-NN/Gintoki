import type { Worker } from "bullmq";
import { createMeetingWorker } from "./meeting.worker.js";
import { createTaskWorker } from "./task.worker.js";

export function startWorkers(): { close: () => Promise<void> } {
  const workers: Worker[] = [createMeetingWorker(), createTaskWorker()];
  return { close: async () => void (await Promise.all(workers.map((w) => w.close()))) };
}
