/**
 * Conexiones a Redis: sesiones, rate limiting y la cola de facturación.
 */
import { Redis } from "ioredis";
import { env } from "../config/env.js";

// #region Conexiones
/** BullMQ exige maxRetriesPerRequest = null en las conexiones de sus workers. */
export const createRedis = (): Redis => new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

export const redis = createRedis();
// #endregion
