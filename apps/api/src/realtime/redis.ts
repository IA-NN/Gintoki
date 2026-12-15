import { Redis } from "ioredis";
import { env } from "../config/env.js";

/** Koneksi Redis baru. BullMQ mewajibkan maxRetriesPerRequest = null. */
export function createRedis(): Redis {
  return new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
}
