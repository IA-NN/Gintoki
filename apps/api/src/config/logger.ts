import { pino } from "pino";
import { env } from "./env.js";

export const loggerOptions =
  env.NODE_ENV === "development"
    ? { level: env.LOG_LEVEL, transport: { target: "pino-pretty", options: { translateTime: "HH:MM:ss" } } }
    : { level: env.LOG_LEVEL };

export const logger = pino(loggerOptions);
