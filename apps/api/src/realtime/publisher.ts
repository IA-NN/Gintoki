import type { EventPayloadMap, EventType, TypedEvent } from "@avo/contracts";
import type { Redis } from "ioredis";
import { createRedis } from "./redis.js";

export const CHANNEL_PREFIX = "avo:ws:";

let redis: Redis | null = null;
function conn(): Redis {
  redis ??= createRedis();
  return redis;
}

export type PublishOptions = {
  roomId?: string | null;
  agentId?: string | null;
  runId?: string | null;
  /** Kirim hanya ke satu user (Direct Chat). */
  targetUserId?: string | null;
};

/**
 * Menerbitkan event ke kanal Redis per workspace. Gateway Socket.IO berlangganan
 * kanal ini dan meneruskannya ke browser. Dipanggil dari API maupun worker.
 */
export async function publish<T extends EventType>(
  type: T,
  workspaceId: string,
  payload: EventPayloadMap[T],
  opts: PublishOptions = {},
): Promise<void> {
  const event: TypedEvent<T> = {
    type,
    workspace_id: workspaceId,
    ...(opts.roomId ? { room_id: opts.roomId } : {}),
    ...(opts.agentId ? { agent_id: opts.agentId } : {}),
    ...(opts.runId ? { run_id: opts.runId } : {}),
    ...(opts.targetUserId ? { target_user_id: opts.targetUserId } : {}),
    payload,
    ts: new Date().toISOString(),
  };
  await conn().publish(CHANNEL_PREFIX + workspaceId, JSON.stringify(event));
}

export async function closePublisher(): Promise<void> {
  if (redis) {
    await redis.quit();
    redis = null;
  }
}
