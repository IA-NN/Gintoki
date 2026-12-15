import { Queue } from "bullmq";
import { createRedis } from "../realtime/redis.js";

export const QUEUE_MEETING = "meeting";
export const QUEUE_TASK = "task";

export type MeetingJob = { roomId: string; workspaceId: string; requestedBy: string };
export type TaskJob =
  | { kind: "task_execution"; taskId: string; workspaceId: string; requestedBy: string | null }
  | { kind: "canvas_edit"; documentId: string; agentId: string; workspaceId: string; instruction: string; requestedBy: string };

let meetingQueue: Queue<MeetingJob> | null = null;
let taskQueue: Queue<TaskJob> | null = null;

const defaultJobOptions = {
  attempts: 2,
  backoff: { type: "exponential" as const, delay: 5_000 },
  removeOnComplete: 500,
  removeOnFail: 1_000,
};

export function getMeetingQueue(): Queue<MeetingJob> {
  meetingQueue ??= new Queue<MeetingJob>(QUEUE_MEETING, { connection: createRedis(), defaultJobOptions: { ...defaultJobOptions, attempts: 1 } });
  return meetingQueue;
}

export function getTaskQueue(): Queue<TaskJob> {
  taskQueue ??= new Queue<TaskJob>(QUEUE_TASK, { connection: createRedis(), defaultJobOptions });
  return taskQueue;
}

export async function enqueueTaskExecution(taskId: string, workspaceId: string, requestedBy: string | null) {
  // jobId unik per tugas mencegah dua job berjalan bersamaan untuk kartu yang sama.
  await getTaskQueue().add("task_execution", { kind: "task_execution", taskId, workspaceId, requestedBy }, { jobId: `task-${taskId}-${Date.now()}` });
}

export async function closeQueues(): Promise<void> {
  await Promise.all([meetingQueue?.close(), taskQueue?.close()]);
  meetingQueue = null;
  taskQueue = null;
}
